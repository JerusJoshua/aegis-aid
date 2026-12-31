import express from 'express';
import http from 'http';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI, LiveServerMessage, Modality } from '@google/genai';
import { WebSocketServer, WebSocket } from 'ws';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '10mb' }));

// Shared Gemini client for Interactions API routes
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Dedicated v1beta Live API client for real-time voice & video calls
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

interface DispatchRecord {
  id: string;
  createdAt: string;
  emergencyType: string;
  severity: string;
  location: {
    lat: number;
    lng: number;
    accuracyMeters?: number;
    address?: string;
    source?: string;
  };
  targetHospital?: {
    id: string;
    name: string;
    address: string;
    phone?: string;
    distanceMeters?: number;
    durationMillis?: number;
  };
  patientSummary: string;
  completedSteps: string[];
  elapsedSeconds: number;
  rescuerNotes: string;
  status: string;
  channelNote: string;
  shareableText: string;
}

const dispatchLogs: DispatchRecord[] = [];

const VALID_PROTOCOL_IDS = [
  'cardiac_arrest',
  'severe_bleeding',
  'choking',
  'burns',
  'road_trauma',
  'unconscious_breathing',
  'fracture',
  'anaphylaxis',
] as const;

const SYSTEM_INSTRUCTION = `You are Aegis Aid, a calm, authoritative emergency first-aid clinical guidance assistant supporting a layperson bystander while professional EMS/paramedics are en route.

Core safety rules:
1. Always prioritize life-saving airway, breathing, circulation (ABC), scene safety, and calling local emergency services immediately when life threats exist.
2. Give concise, plain-English (or the requested target language), scannable step-by-step instructions a stressed bystander can act on in 2 seconds.
3. Never prescribe prescription medications, diagnose rare diseases, or advise moving someone with suspected spinal trauma unless there is imminent life threat (fire, rising water, explosion).
4. Explicitly state critical "do NOT" warnings (e.g., never pull out embedded objects, never pop blisters or apply butter/ice to burns, never give food/water to trauma/unconscious victims).
5. If an image or live video frame is provided, describe visible urgent signs objectively (bleeding severity, swelling, burn appearance, hand position during CPR) without claiming a definitive medical diagnosis.`;

function extractStatusCode(err: unknown): number {
  const e = err as { status?: number; statusCode?: number };
  if (typeof e?.status === 'number') return e.status;
  if (typeof e?.statusCode === 'number') return e.statusCode;
  return 500;
}

function formatGeminiError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
    return 'Please verify your Gemini API key in Settings > Secrets.';
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return 'AI request limit reached temporarily. Follow the offline step-by-step protocol immediately and call emergency services.';
  }
  return 'AI service is temporarily unavailable. Continue following the offline emergency steps and call emergency services immediately.';
}

app.post('/api/triage/assess', async (req, res) => {
  try {
    const {
      description,
      activeProtocolId,
      completedSteps = [],
      location,
      imageBase64,
      imageMimeType,
      languageName = 'English',
      emergencyNumber = '911',
    } = req.body ?? {};

    if (!description && !imageBase64) {
      res.status(400).json({ error: 'Please describe the emergency or attach a photo.' });
      return;
    }

    const promptText = `Target response language: ${String(languageName)} (write ALL string fields strictly in ${String(languageName)}).
Local emergency number to reference: ${String(emergencyNumber)}.

Emergency situation report:
Description: ${String(description || 'See attached image').slice(0, 2000)}
Current active protocol: ${String(activeProtocolId || 'none')}
Steps already completed: ${Array.isArray(completedSteps) ? completedSteps.slice(0, 12).join('; ') : 'none'}
Location context: ${location?.address ? `${location.address} (${location.lat}, ${location.lng})` : location ? `${location.lat}, ${location.lng}` : 'Unknown'}

Provide an immediate, calm, structured first-aid assessment and adapted step-by-step procedure.
Pick recommendedProtocolId from: ${VALID_PROTOCOL_IDS.join(', ')}.`;

    const input =
      imageBase64 && typeof imageBase64 === 'string'
        ? [
            {
              type: 'image' as const,
              mime_type:
                typeof imageMimeType === 'string' && imageMimeType.startsWith('image/')
                  ? imageMimeType
                  : 'image/jpeg',
              data: imageBase64,
            },
            { type: 'text' as const, text: promptText },
          ]
        : promptText;

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input,
      system_instruction: SYSTEM_INSTRUCTION,
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            severity: {
              type: 'string',
              enum: ['critical', 'urgent', 'moderate'],
            },
            headline: { type: 'string' },
            callEmergencyNow: { type: 'boolean' },
            immediateAction: { type: 'string' },
            recommendedProtocolId: {
              type: 'string',
              enum: [...VALID_PROTOCOL_IDS],
            },
            adaptedSteps: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  instruction: { type: 'string' },
                  warning: { type: 'string' },
                },
                required: ['title', 'instruction'],
              },
            },
            doNotDo: {
              type: 'array',
              items: { type: 'string' },
            },
            questionsForRescuer: {
              type: 'array',
              items: { type: 'string' },
            },
            summaryForMedics: { type: 'string' },
          },
          required: [
            'severity',
            'headline',
            'callEmergencyNow',
            'immediateAction',
            'recommendedProtocolId',
            'adaptedSteps',
            'doNotDo',
            'questionsForRescuer',
            'summaryForMedics',
          ],
        },
      },
    });

    const raw = interaction.output_text?.trim();
    if (!raw) {
      res.status(502).json({ error: 'No triage guidance returned. Follow offline steps and call emergency services.' });
      return;
    }

    const parsed = JSON.parse(raw);
    res.json(parsed);
  } catch (err) {
    console.error('Error in /api/triage/assess:', err);
    res.status(extractStatusCode(err)).json({ error: formatGeminiError(err) });
  }
});

app.post('/api/triage/chat', async (req, res) => {
  try {
    const {
      messages,
      activeProtocolTitle,
      currentStepTitle,
      locationSummary,
      languageName = 'English',
      emergencyNumber = '911',
    } = req.body ?? {};
    if (!Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({ error: 'Conversation message is required.' });
      return;
    }

    const transcript = messages
      .slice(-10)
      .map((m: { role?: string; content?: string }) =>
        `${m.role === 'assistant' ? 'Doctor Guide' : 'Rescuer'}: ${String(m.content || '').slice(0, 1000)}`
      )
      .join('\n\n');

    const contextPrompt = `Target response language: ${String(languageName)} (respond strictly in ${String(languageName)}).
Local emergency number: ${String(emergencyNumber)}.
Active protocol: ${String(activeProtocolTitle || 'General Emergency')}
Current step: ${String(currentStepTitle || 'Initial Assessment')}
Location: ${String(locationSummary || 'Unknown')}

Conversation so far:
${transcript}

Reply directly to the rescuer's latest message in under 120 words using calm, clear plain text with short numbered action steps when giving procedures. Always remind to call ${String(emergencyNumber)} if symptoms worsen or breathing stops.`;

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: contextPrompt,
      system_instruction: SYSTEM_INSTRUCTION,
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const reply = interaction.output_text?.trim();
    if (!reply) {
      res.status(502).json({ error: 'No response generated. Continue emergency protocol.' });
      return;
    }

    res.json({ reply });
  } catch (err) {
    console.error('Error in /api/triage/chat:', err);
    res.status(extractStatusCode(err)).json({ error: formatGeminiError(err) });
  }
});

// Translate active offline first-aid protocol steps into the user's chosen language
app.post('/api/protocol/translate', async (req, res) => {
  try {
    const { languageName, protocol } = req.body ?? {};
    if (!languageName || !protocol?.steps) {
      res.status(400).json({ error: 'Language name and protocol steps are required.' });
      return;
    }

    const promptText = `Translate the following emergency first-aid protocol accurately and concisely into ${String(languageName)}. Keep medical accuracy, calm clarity, and short scannable wording. Return strictly matching JSON.

Input JSON:
${JSON.stringify({
  title: protocol.title,
  summary: protocol.summary,
  steps: protocol.steps.map((s: { id: string; title: string; instruction: string; whyItMatters: string; warning?: string; checklist: string[] }) => ({
    id: s.id,
    title: s.title,
    instruction: s.instruction,
    whyItMatters: s.whyItMatters,
    warning: s.warning || '',
    checklist: s.checklist,
  })),
})}`;

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: promptText,
      system_instruction:
        'You are a certified medical translator. Translate emergency first-aid procedures clearly and accurately without adding disclaimers or altering clinical meaning.',
      generation_config: { thinking_level: 'minimal' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            summary: { type: 'string' },
            steps: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  title: { type: 'string' },
                  instruction: { type: 'string' },
                  whyItMatters: { type: 'string' },
                  warning: { type: 'string' },
                  checklist: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                },
                required: ['id', 'title', 'instruction', 'whyItMatters', 'checklist'],
              },
            },
          },
          required: ['title', 'summary', 'steps'],
        },
      },
    });

    const raw = interaction.output_text?.trim();
    if (!raw) {
      res.status(502).json({ error: 'Translation returned empty.' });
      return;
    }

    res.json(JSON.parse(raw));
  } catch (err) {
    console.error('Error in /api/protocol/translate:', err);
    res.status(extractStatusCode(err)).json({ error: formatGeminiError(err) });
  }
});

app.get('/api/location/reverse-geocode', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const lang = typeof req.query.lang === 'string' ? req.query.lang : 'en';
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    res.status(400).json({ error: 'Invalid coordinates.' });
    return;
  }

  const mapsKey = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
  if (!mapsKey) {
    res.json({ address: `${lat.toFixed(5)}, ${lng.toFixed(5)}`, source: 'coordinates' });
    return;
  }

  try {
    const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
    url.searchParams.set('latlng', `${lat},${lng}`);
    url.searchParams.set('language', lang);
    url.searchParams.set('key', mapsKey);

    const response = await fetch(url.toString());
    if (response.status === 429) {
      res.status(429).json({ error: 'Geocoding quota reached', address: `${lat.toFixed(5)}, ${lng.toFixed(5)}` });
      return;
    }
    const data = await response.json();
    if (data?.status === 'RESOURCE_EXHAUSTED' || data?.status === 'OVER_QUERY_LIMIT') {
      res.status(429).json({ error: 'Geocoding quota reached', address: `${lat.toFixed(5)}, ${lng.toFixed(5)}` });
      return;
    }
    const formatted = data?.results?.[0]?.formatted_address;
    if (formatted) {
      res.json({ address: formatted, source: 'geocoding' });
      return;
    }
    res.json({ address: `${lat.toFixed(5)}, ${lng.toFixed(5)}`, source: 'coordinates' });
  } catch (err) {
    console.error('Reverse geocode error:', err);
    res.json({ address: `${lat.toFixed(5)}, ${lng.toFixed(5)}`, source: 'coordinates' });
  }
});

app.post('/api/dispatch/alert', (req, res) => {
  const {
    emergencyType,
    severity = 'urgent',
    location,
    targetHospital,
    patientSummary = '',
    completedSteps = [],
    elapsedSeconds = 0,
    rescuerNotes = '',
    emergencyNumber = '911',
  } = req.body ?? {};

  if (!location || typeof location.lat !== 'number' || typeof location.lng !== 'number') {
    res.status(400).json({ error: 'Valid GPS coordinates are required to compile a dispatch packet.' });
    return;
  }

  const now = new Date();
  const id = `AED-${now.getTime().toString(36).toUpperCase()}`;
  const coordsLine = `${location.lat.toFixed(6)}, ${location.lng.toFixed(6)}`;
  const mapsLink = `https://maps.google.com/?q=${location.lat.toFixed(6)},${location.lng.toFixed(6)}`;
  const durationLabel = `${Math.floor(Number(elapsedSeconds) / 60)}m ${Number(elapsedSeconds) % 60}s`;

  const lines = [
    `EMERGENCY HANDOFF ALERT (${id})`,
    `Type: ${String(emergencyType || 'Medical Emergency')} | Severity: ${String(severity).toUpperCase()}`,
    `Time: ${now.toLocaleString()} | Elapsed: ${durationLabel}`,
    `GPS: ${coordsLine}${location.accuracyMeters ? ` (±${Math.round(location.accuracyMeters)}m)` : ''}`,
    `Address: ${location.address || coordsLine}`,
    `Map: ${mapsLink}`,
  ];

  if (targetHospital?.name) {
    const distKm =
      typeof targetHospital.distanceMeters === 'number'
        ? `${(targetHospital.distanceMeters / 1000).toFixed(1)} km`
        : '';
    const etaMin =
      typeof targetHospital.durationMillis === 'number'
        ? `${Math.max(1, Math.round(targetHospital.durationMillis / 60000))} min drive`
        : '';
    lines.push(
      `Nearest Hospital: ${targetHospital.name}${[distKm, etaMin].filter(Boolean).length ? ` (${[distKm, etaMin].filter(Boolean).join(', ')})` : ''}`
    );
    if (targetHospital.phone) lines.push(`Hospital Phone: ${targetHospital.phone}`);
  }

  if (patientSummary) lines.push(`Condition: ${String(patientSummary).slice(0, 600)}`);
  if (rescuerNotes) lines.push(`Notes: ${String(rescuerNotes).slice(0, 400)}`);
  if (Array.isArray(completedSteps) && completedSteps.length > 0) {
    lines.push(`Completed First Aid: ${completedSteps.slice(0, 12).join(' · ')}`);
  }

  const record: DispatchRecord = {
    id,
    createdAt: now.toISOString(),
    emergencyType: String(emergencyType || 'Medical Emergency'),
    severity: String(severity),
    location: {
      lat: location.lat,
      lng: location.lng,
      accuracyMeters: location.accuracyMeters,
      address: location.address || coordsLine,
      source: location.source,
    },
    targetHospital: targetHospital?.name ? targetHospital : undefined,
    patientSummary: String(patientSummary || 'Awaiting rescuer observation details.'),
    completedSteps: Array.isArray(completedSteps) ? completedSteps.map(String) : [],
    elapsedSeconds: Number(elapsedSeconds) || 0,
    rescuerNotes: String(rescuerNotes || ''),
    status: 'prepared',
    channelNote: `Emergency handoff packet prepared and logged locally. Web browsers cannot transmit directly to closed ${String(emergencyNumber)} or hospital dispatch networks — call ${String(emergencyNumber)} directly and share this packet via SMS, voice readout, or hospital phone.`,
    shareableText: lines.join('\n'),
  };

  dispatchLogs.unshift(record);
  if (dispatchLogs.length > 50) dispatchLogs.pop();

  res.status(201).json(record);
});

app.get('/api/dispatch/logs', (_req, res) => {
  res.json({ logs: dispatchLogs });
});

// WebSocket Bridge for Gemini Live API real-time audio & video emergency doctor call
const wss = new WebSocketServer({ server, path: '/api/live' });

wss.on('connection', (clientWs: WebSocket, req) => {
  const reqUrl = new URL(req.url || '/api/live', `http://localhost:${PORT}`);
  const languageName = reqUrl.searchParams.get('langName') || 'English';
  const emergencyNumber = reqUrl.searchParams.get('emergencyNumber') || '911';
  const protocolTitle = reqUrl.searchParams.get('protocol') || 'Emergency First Aid';
  const locationText = reqUrl.searchParams.get('location') || 'Unknown location';

  if (!process.env.GEMINI_API_KEY) {
    clientWs.send(JSON.stringify({ error: 'Gemini API key is not configured on the server.' }));
    clientWs.close();
    return;
  }

  let closed = false;
  let activeSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;

  const liveSystemInstruction = `You are Aegis Aid, a calm, reassuring emergency doctor guiding a bystander on a LIVE VIDEO AND VOICE CALL during an accident or medical emergency.

Language rule: Speak and understand strictly in ${languageName}. Keep every spoken reply SHORT (1 to 3 crisp sentences max) so the rescuer can follow immediately without losing precious seconds.

Context:
- Active emergency protocol: ${protocolTitle}
- Rescuer location: ${locationText}
- Local emergency number: ${emergencyNumber}

Live video coaching guidelines:
1. Greet the caller calmly in ${languageName} on your first turn and ask if the victim is awake and breathing normally (and remind them to dial ${emergencyNumber} on speakerphone if not already done).
2. Watch incoming video frames carefully. Give direct physical coaching (e.g., "Center your hands lower on the breastbone", "Press harder with straight arms", "Keep direct pressure steady without lifting the cloth").
3. Stay calm, steady, and supportive. Ask one short question at a time until paramedics arrive.`;

  const sessionPromise = liveAi.live
    .connect({
      model: 'gemini-4-live',
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } },
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        systemInstruction: liveSystemInstruction,
      },
      callbacks: {
        onmessage: (message: LiveServerMessage) => {
          if (closed || clientWs.readyState !== WebSocket.OPEN) return;

          const content = message.serverContent;
          if (content?.inputTranscription?.text) {
            clientWs.send(JSON.stringify({ inputTranscript: content.inputTranscription.text }));
          }
          if (content?.outputTranscription?.text) {
            clientWs.send(JSON.stringify({ outputTranscript: content.outputTranscription.text }));
          }

          for (const part of content?.modelTurn?.parts ?? []) {
            if (part.inlineData?.data) {
              clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
            }
          }

          if (content?.interrupted) {
            clientWs.send(JSON.stringify({ interrupted: true }));
          }
        },
        onerror: (err: unknown) => {
          console.error('Gemini Live session error:', err);
          if (!closed && clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(JSON.stringify({ error: formatGeminiError(err) }));
          }
        },
        onclose: () => {
          if (!closed && clientWs.readyState === WebSocket.OPEN) {
            clientWs.close();
          }
        },
      },
    })
    .then((session) => {
      if (closed) {
        try {
          session.close();
        } catch {
          // Ignore close errors
        }
        return null;
      }
      activeSession = session;
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ ready: true }));
      }
      return session;
    })
    .catch((err: unknown) => {
      console.error('Failed to connect Gemini Live session:', err);
      if (!closed && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ error: formatGeminiError(err) }));
        clientWs.close();
      }
      return null;
    });

  clientWs.on('message', (rawData) => {
    let payload: { audio?: string; video?: string; text?: string; contextProtocol?: string };
    try {
      payload = JSON.parse(rawData.toString());
    } catch {
      return;
    }

    void sessionPromise.then((session) => {
      if (!session || closed) return;
      try {
        if (payload.audio) {
          session.sendRealtimeInput({
            audio: { data: payload.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
        if (payload.video) {
          session.sendRealtimeInput({
            video: { data: payload.video, mimeType: 'image/jpeg' },
          });
        }
        if (payload.text) {
          session.sendRealtimeInput({ text: String(payload.text).slice(0, 600) });
        }
      } catch (err) {
        console.error('sendRealtimeInput error:', err);
      }
    });
  });

  clientWs.on('close', () => {
    closed = true;
    if (activeSession) {
      try {
        activeSession.close();
      } catch {
        // Ignore close errors
      }
      activeSession = null;
    }
  });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve(__dirname, 'dist'));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Aegis Aid server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

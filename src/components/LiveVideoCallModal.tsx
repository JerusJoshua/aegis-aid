import { useCallback, useEffect, useRef, useState } from 'react';
import {
  PhoneOff,
  Mic,
  MicOff,
  Video,
  VideoOff,
  SwitchCamera,
  PhoneCall,
  Loader2,
  AlertTriangle,
  Volume2,
} from 'lucide-react';
import type { LanguageOption, UiStrings } from '../data/i18n';
import type { UserLocation } from '../types/emergency';

interface LiveVideoCallModalProps {
  language: LanguageOption;
  strings: UiStrings;
  protocolTitle: string;
  location: UserLocation | null;
  onClose: () => void;
}

interface TranscriptLine {
  id: string;
  role: 'user' | 'doctor';
  text: string;
}

function pcmFloat32ToBase64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64PcmToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 0x8000;
  }
  return float32;
}

export function LiveVideoCallModal({
  language,
  strings,
  protocolTitle,
  location,
  onClose,
}: LiveVideoCallModalProps) {
  const [status, setStatus] = useState<'connecting' | 'connected' | 'error' | 'ended'>('connecting');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [cameraOn, setCameraOn] = useState(true);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [doctorSpeaking, setDoctorSpeaking] = useState(false);
  const [callSeconds, setCallSeconds] = useState(0);
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const [audioOnlyFallback, setAudioOnlyFallback] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const frameIntervalRef = useRef<number | null>(null);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const nextStartTimeRef = useRef<number>(0);

  const mutedRef = useRef(muted);
  const cameraOnRef = useRef(cameraOn);
  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);
  useEffect(() => {
    cameraOnRef.current = cameraOn;
  }, [cameraOn]);

  const stopScheduledAudio = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Already stopped
      }
    }
    activeSourcesRef.current = [];
    if (outputAudioCtxRef.current) {
      nextStartTimeRef.current = outputAudioCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
    setDoctorSpeaking(false);
  }, []);

  const scheduleAudioChunk = useCallback((base64Pcm: string) => {
    const ctx = outputAudioCtxRef.current;
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const float32 = base64PcmToFloat32(base64Pcm);
    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.getChannelData(0).set(float32);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now, nextStartTimeRef.current);
    nextStartTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.push(source);
    setDoctorSpeaking(true);
    source.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== source);
      if (activeSourcesRef.current.length === 0) {
        setDoctorSpeaking(false);
      }
    };
    source.start(startAt);
  }, []);

  const appendTranscript = useCallback((role: 'user' | 'doctor', chunk: string) => {
    const clean = chunk.trim();
    if (!clean) return;
    setTranscript((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.role === role) {
        const updated = [...prev];
        updated[updated.length - 1] = {
          ...last,
          text: `${last.text} ${clean}`.replace(/\s+/g, ' ').trim(),
        };
        return updated.slice(-6);
      }
      return [...prev, { id: `${role}-${Date.now()}`, role, text: clean }].slice(-6);
    });
  }, []);

  const cleanupMediaAndSocket = useCallback(() => {
    if (frameIntervalRef.current !== null) {
      window.clearInterval(frameIntervalRef.current);
      frameIntervalRef.current = null;
    }
    stopScheduledAudio();

    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (sourceNodeRef.current) {
      sourceNodeRef.current.disconnect();
      sourceNodeRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // Ignore close error
      }
      wsRef.current = null;
    }
    if (inputAudioCtxRef.current) {
      void inputAudioCtxRef.current.close().catch(() => {});
      inputAudioCtxRef.current = null;
    }
    if (outputAudioCtxRef.current) {
      void outputAudioCtxRef.current.close().catch(() => {});
      outputAudioCtxRef.current = null;
    }
  }, [stopScheduledAudio]);

  // Call duration timer
  useEffect(() => {
    if (status !== 'connected') return;
    const id = window.setInterval(() => setCallSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [status]);

  // Main live session lifecycle
  useEffect(() => {
    let cancelled = false;

    async function startCall() {
      setStatus('connecting');
      setErrorMsg(null);

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true },
            video: { facingMode, width: { ideal: 640 }, height: { ideal: 480 } },
          });
          setAudioOnlyFallback(false);
        } catch {
          // Graceful fallback to audio-only if camera denied or unavailable
          stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true },
            video: false,
          });
          setAudioOnlyFallback(true);
          setCameraOn(false);
        }

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current && stream.getVideoTracks().length > 0) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }

        // Separate 16kHz input and 24kHz output audio contexts per Live API spec
        const inputCtx = new AudioContext({ sampleRate: 16000 });
        const outputCtx = new AudioContext({ sampleRate: 24000 });
        inputAudioCtxRef.current = inputCtx;
        outputAudioCtxRef.current = outputCtx;
        nextStartTimeRef.current = outputCtx.currentTime;

        const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const locationSummary = location?.address
          ? `${location.address} (${location.lat.toFixed(4)}, ${location.lng.toFixed(4)})`
          : location
          ? `${location.lat.toFixed(4)}, ${location.lng.toFixed(4)}`
          : 'Unknown';

        const qs = new URLSearchParams({
          langName: language.englishName,
          emergencyNumber: language.emergencyNumber,
          protocol: protocolTitle,
          location: locationSummary,
        });

        const ws = new WebSocket(`${wsProto}//${window.location.host}/api/live?${qs.toString()}`);
        wsRef.current = ws;

        ws.onmessage = (event) => {
          if (cancelled) return;
          try {
            const msg = JSON.parse(event.data);
            if (msg.ready) {
              setStatus('connected');
              // Prompt doctor to greet caller immediately on connection
              ws.send(
                JSON.stringify({
                  text: `The caller has just connected to the live emergency video call for "${protocolTitle}". Greet them calmly in ${language.englishName} in 1-2 short sentences and ask the single most important check right now.`,
                })
              );
            }
            if (msg.audio) {
              scheduleAudioChunk(msg.audio);
            }
            if (msg.interrupted) {
              stopScheduledAudio();
            }
            if (msg.inputTranscript) {
              appendTranscript('user', msg.inputTranscript);
            }
            if (msg.outputTranscript) {
              appendTranscript('doctor', msg.outputTranscript);
            }
            if (msg.error) {
              setErrorMsg(String(msg.error));
              setStatus('error');
            }
          } catch {
            // Ignore malformed messages
          }
        };

        ws.onerror = () => {
          if (cancelled) return;
          setErrorMsg('Unable to maintain live call connection. Call emergency services directly.');
          setStatus('error');
        };

        ws.onclose = () => {
          if (cancelled) return;
          setStatus((prev) => (prev === 'error' ? 'error' : 'ended'));
        };

        // Stream 16kHz PCM microphone audio
        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        sourceNodeRef.current = source;
        processorRef.current = processor;
        source.connect(processor);
        processor.connect(inputCtx.destination);

        processor.onaudioprocess = (e) => {
          if (mutedRef.current || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
            return;
          }
          const base64 = pcmFloat32ToBase64(e.inputBuffer.getChannelData(0));
          wsRef.current.send(JSON.stringify({ audio: base64 }));
        };

        // Stream JPEG video frames at max 1 FPS per Live API rule
        frameIntervalRef.current = window.setInterval(() => {
          if (
            !cameraOnRef.current ||
            !videoRef.current ||
            !canvasRef.current ||
            !wsRef.current ||
            wsRef.current.readyState !== WebSocket.OPEN
          ) {
            return;
          }
          const video = videoRef.current;
          if (video.readyState < 2 || video.videoWidth === 0) return;

          const canvas = canvasRef.current;
          const maxW = 640;
          const scale = Math.min(1, maxW / video.videoWidth);
          canvas.width = Math.round(video.videoWidth * scale);
          canvas.height = Math.round(video.videoHeight * scale);
          const ctx = canvas.getContext('2d');
          if (!ctx) return;
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
          const base64 = dataUrl.split(',')[1];
          if (base64) {
            wsRef.current.send(JSON.stringify({ video: base64 }));
          }
        }, 1000);
      } catch (err) {
        if (cancelled) return;
        setErrorMsg(
          err instanceof Error
            ? `Microphone/camera access error: ${err.message}`
            : 'Please allow microphone access to start the live emergency doctor call.'
        );
        setStatus('error');
      }
    }

    void startCall();
    return () => {
      cancelled = true;
      cleanupMediaAndSocket();
    };
  }, [facingMode, language.englishName, language.emergencyNumber, protocolTitle, location, scheduleAudioChunk, stopScheduledAudio, appendTranscript, cleanupMediaAndSocket]);

  const handleToggleCamera = () => {
    const next = !cameraOn;
    setCameraOn(next);
    if (streamRef.current) {
      streamRef.current.getVideoTracks().forEach((t) => {
        t.enabled = next;
      });
    }
  };

  const handleSendQuickPrompt = (promptText: string) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    appendTranscript('user', promptText);
    wsRef.current.send(JSON.stringify({ text: promptText }));
  };

  const handleEndCall = () => {
    cleanupMediaAndSocket();
    onClose();
  };

  const formattedTime = `${String(Math.floor(callSeconds / 60)).padStart(2, '0')}:${String(
    callSeconds % 60
  ).padStart(2, '0')}`;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-slate-950 text-white"
      role="dialog"
      aria-modal="true"
      aria-label={strings.callModalTitle}
    >
      {/* Top call bar */}
      <div className="flex items-center justify-between gap-4 border-b border-white/10 px-4 py-3 sm:px-6">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-white sm:text-base">
            {strings.callModalTitle}
          </p>
          <p className="flex items-center gap-2 text-xs text-slate-300 tabular-nums">
            <span>
              {status === 'connecting'
                ? strings.callConnecting
                : status === 'connected'
                ? `${strings.callConnected} · ${formattedTime}`
                : status === 'error'
                ? 'Connection interrupted'
                : strings.callEnded}
            </span>
            <span aria-hidden="true">·</span>
            <span>{language.nativeName}</span>
          </p>
        </div>

        <a
          href={`tel:${language.emergencyNumber}`}
          className="inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-red-700 sm:text-sm"
        >
          <PhoneCall className="h-4 w-4" />
          <span>
            {strings.callEmergency} {language.emergencyNumber}
          </span>
        </a>
      </div>

      {/* Main video stage */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-slate-900">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`h-full w-full object-cover ${cameraOn && !audioOnlyFallback ? 'opacity-100' : 'opacity-0'}`}
        />
        <canvas ref={canvasRef} className="hidden" />

        {(!cameraOn || audioOnlyFallback) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
            <div className="flex h-20 w-20 items-center justify-center rounded-full border border-white/20 bg-white/10">
              {doctorSpeaking ? (
                <Volume2 className="h-9 w-9 text-emerald-400" />
              ) : (
                <VideoOff className="h-9 w-9 text-slate-300" />
              )}
            </div>
            <p className="text-sm font-semibold text-white">
              {audioOnlyFallback
                ? 'Voice-only mode active (camera unavailable)'
                : strings.cameraOff}
            </p>
            <p className="max-w-sm text-xs text-slate-300">{strings.videoPermissionHint}</p>
          </div>
        )}

        {/* Loading overlay */}
        {status === 'connecting' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/60 backdrop-blur-sm">
            <Loader2 className="h-10 w-10 animate-spin text-white" />
            <p className="text-sm font-semibold text-white">{strings.callConnecting}</p>
          </div>
        )}

        {/* Error banner */}
        {errorMsg && (
          <div className="absolute left-4 right-4 top-4 mx-auto flex max-w-lg items-start gap-2.5 rounded-xl border border-amber-400/40 bg-amber-950/90 p-3.5 text-xs text-amber-100 backdrop-blur-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* AI doctor speaking badge */}
        {status === 'connected' && (
          <div className="absolute left-4 top-4 rounded-lg bg-black/65 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-sm">
            {doctorSpeaking ? 'AI Doctor speaking…' : 'Listening…'}
          </div>
        )}

        {/* Live captions overlay */}
        {transcript.length > 0 && (
          <div className="absolute bottom-4 left-4 right-4 mx-auto max-w-2xl space-y-1.5 rounded-xl bg-black/75 p-3.5 backdrop-blur-sm">
            {transcript.slice(-3).map((line) => (
              <p key={line.id} className="text-xs leading-relaxed sm:text-sm">
                <span
                  className={`font-bold ${
                    line.role === 'doctor' ? 'text-emerald-300' : 'text-sky-300'
                  }`}
                >
                  {line.role === 'doctor' ? 'Doctor: ' : 'You: '}
                </span>
                <span className="text-white">{line.text}</span>
              </p>
            ))}
          </div>
        )}
      </div>

      {/* Quick voice prompt chips + big tactile call controls */}
      <div className="space-y-3 border-t border-white/10 bg-slate-950 px-4 py-4 sm:px-6">
        <div className="mx-auto flex max-w-2xl items-center gap-2 overflow-x-auto pb-1">
          {[
            'Look at the camera — how severe is this?',
            'Check breathing and guide my hands.',
            'What should I do next while waiting?',
          ].map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={status !== 'connected'}
              onClick={() => handleSendQuickPrompt(prompt)}
              className="min-h-[38px] shrink-0 whitespace-nowrap rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/20 disabled:opacity-40"
            >
              {prompt}
            </button>
          ))}
        </div>

        <div className="mx-auto flex max-w-xl items-center justify-center gap-3 sm:gap-4">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className={`flex min-h-[56px] flex-1 flex-col items-center justify-center gap-1 rounded-2xl border text-[11px] font-semibold transition-colors ${
              muted
                ? 'border-amber-400 bg-amber-500 text-slate-950'
                : 'border-white/20 bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            {muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            <span>{muted ? strings.unmuteMic : strings.muteMic}</span>
          </button>

          {!audioOnlyFallback && (
            <>
              <button
                type="button"
                onClick={handleToggleCamera}
                className={`flex min-h-[56px] flex-1 flex-col items-center justify-center gap-1 rounded-2xl border text-[11px] font-semibold transition-colors ${
                  !cameraOn
                    ? 'border-amber-400 bg-amber-500 text-slate-950'
                    : 'border-white/20 bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                {cameraOn ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
                <span>{cameraOn ? strings.cameraOff : strings.cameraOn}</span>
              </button>

              <button
                type="button"
                onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
                className="flex min-h-[56px] flex-1 flex-col items-center justify-center gap-1 rounded-2xl border border-white/20 bg-white/10 text-[11px] font-semibold text-white transition-colors hover:bg-white/20"
              >
                <SwitchCamera className="h-5 w-5" />
                <span>{strings.flipCamera}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleEndCall}
            className="flex min-h-[56px] flex-1 flex-col items-center justify-center gap-1 rounded-2xl bg-red-600 text-[11px] font-bold text-white transition-colors hover:bg-red-700"
          >
            <PhoneOff className="h-5 w-5" />
            <span>{strings.endCall}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

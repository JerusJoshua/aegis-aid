import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PhoneCall,
  Volume2,
  VolumeX,
  ChevronLeft,
  ChevronRight,
  Check,
  AlertTriangle,
  Clock,
  Radio,
  RotateCcw,
  Video,
  Globe,
  Loader2,
  HeartPulse,
  Droplets,
  Wind,
  Flame,
  CarFront,
  Bed,
  Bone,
  Syringe,
  Users,
  IdCard,
} from 'lucide-react';
import { EMERGENCY_PROTOCOLS, getProtocolById } from './data/protocols';
import {
  SUPPORTED_LANGUAGES,
  UI_STRINGS,
  getLanguageOption,
  type LanguageCode,
} from './data/i18n';
import type {
  ChatMessage,
  DispatchPacket,
  EmergencyCategoryId,
  EmergencyProtocol,
  HospitalResult,
  MedicalIdProfile,
  PinnedAed,
  PostIncidentChecklistItem,
  TimelineEvent,
  TimelineEventCategory,
  TriageStepAssessment,
  UserLocation,
} from './types/emergency';
import { ProtocolDiagram } from './components/ProtocolDiagram';
import { CprMetronome } from './components/CprMetronome';
import { BurnTimer } from './components/BurnTimer';
import { TriageAssistant } from './components/TriageAssistant';
import { HospitalMapPanel } from './components/HospitalMapPanel';
import { DispatchModal } from './components/DispatchModal';
import { ProceduresView } from './components/ProceduresView';
import { IncidentLogView } from './components/IncidentLogView';
import { LiveVideoCallModal } from './components/LiveVideoCallModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { MedicalIdView } from './components/MedicalIdView';
import { BystanderDelegateModal } from './components/BystanderDelegateModal';
import { useOnlineStatus } from './hooks/useOnlineStatus';

type AppTab = 'triage' | 'procedures' | 'hospitals' | 'medical_id' | 'logs';

const STORAGE_KEY_LOGS = 'aegis_aid_incident_logs_v1';
const STORAGE_KEY_LANG = 'aegis_aid_lang_v1';
const STORAGE_KEY_MEDICAL_IDS = 'aegis_aid_medical_ids_v1';
const STORAGE_KEY_ACTIVE_MED_ID = 'aegis_aid_active_medical_id_v1';
const STORAGE_KEY_PINNED_AEDS = 'aegis_aid_pinned_aeds_v1';
const STORAGE_KEY_TIMELINE = 'aegis_aid_timeline_v1';
const STORAGE_KEY_POST_CHECKLIST = 'aegis_aid_post_checklist_v1';

const QUICK_LOG_CHIPS = [
  'EpiPen given',
  'Tourniquet applied',
  'AED pads on',
  'Patient breathing',
  'Recovery position',
];

const PROTOCOL_ICON: Record<EmergencyCategoryId, typeof HeartPulse> = {
  cardiac_arrest: HeartPulse,
  severe_bleeding: Droplets,
  choking: Wind,
  burns: Flame,
  road_trauma: CarFront,
  unconscious_breathing: Bed,
  fracture: Bone,
  anaphylaxis: Syringe,
};

function loadSavedLogs(): DispatchPacket[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_LOGS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadSavedLanguage(): LanguageCode {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_LANG) as LanguageCode | null;
    if (raw && SUPPORTED_LANGUAGES.some((l) => l.code === raw)) return raw;
  } catch {
    // Ignore storage issues
  }
  return 'en';
}

function loadJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const isOnline = useOnlineStatus();
  const [activeTab, setActiveTab] = useState<AppTab>('triage');
  const [languageCode, setLanguageCode] = useState<LanguageCode>(loadSavedLanguage);
  const [simpleMode, setSimpleMode] = useState(false);
  const [videoCallOpen, setVideoCallOpen] = useState(false);
  const [delegateOpen, setDelegateOpen] = useState(false);
  const [mapFinderMode, setMapFinderMode] = useState<'hospitals' | 'aed'>('hospitals');
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  // Device-only Medical ID, Pinned AEDs, EMS Timeline & Post-Incident Checklist
  const [medicalProfiles, setMedicalProfiles] = useState<MedicalIdProfile[]>(() =>
    loadJsonStorage<MedicalIdProfile[]>(STORAGE_KEY_MEDICAL_IDS, [])
  );
  const [activeMedicalId, setActiveMedicalId] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(STORAGE_KEY_ACTIVE_MED_ID);
    } catch {
      return null;
    }
  });
  const [pinnedAeds, setPinnedAeds] = useState<PinnedAed[]>(() =>
    loadJsonStorage<PinnedAed[]>(STORAGE_KEY_PINNED_AEDS, [])
  );
  const [timeline, setTimeline] = useState<TimelineEvent[]>(() =>
    loadJsonStorage<TimelineEvent[]>(STORAGE_KEY_TIMELINE, [])
  );
  const [postChecklist, setPostChecklist] = useState<Record<string, PostIncidentChecklistItem>>(() =>
    loadJsonStorage<Record<string, PostIncidentChecklistItem>>(STORAGE_KEY_POST_CHECKLIST, {})
  );

  // Active protocol & step-by-step progress
  const [activeProtocolId, setActiveProtocolId] = useState<EmergencyCategoryId>('cardiac_arrest');
  const [currentStepIdx, setCurrentStepIdx] = useState(0);
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [timerStarted, setTimerStarted] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);

  // Translated protocol cache keyed by `${lang}:${protocolId}`
  const [translatedCache, setTranslatedCache] = useState<Record<string, Partial<EmergencyProtocol>>>({});
  const [translatingProtocol, setTranslatingProtocol] = useState(false);

  // AI triage state
  const [assessment, setAssessment] = useState<TriageStepAssessment | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  // Location & hospitals
  const [location, setLocation] = useState<UserLocation | null>(null);
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [hospitals, setHospitals] = useState<HospitalResult[]>([]);
  const [selectedHospital, setSelectedHospital] = useState<HospitalResult | null>(null);

  // Dispatch state
  const [autoSignalEnabled, setAutoSignalEnabled] = useState(false);
  const [dispatchSending, setDispatchSending] = useState(false);
  const [dispatchError, setDispatchError] = useState<string | null>(null);
  const [activeDispatchPacket, setActiveDispatchPacket] = useState<DispatchPacket | null>(null);
  const [logs, setLogs] = useState<DispatchPacket[]>(loadSavedLogs);

  const language = useMemo(() => getLanguageOption(languageCode), [languageCode]);
  const strings = UI_STRINGS[languageCode];

  const baseProtocol = useMemo(() => getProtocolById(activeProtocolId), [activeProtocolId]);
  const cacheKey = `${languageCode}:${activeProtocolId}`;

  const protocol: EmergencyProtocol = useMemo(() => {
    const translated = languageCode === 'en' ? undefined : translatedCache[cacheKey];
    if (!translated) return baseProtocol;
    return {
      ...baseProtocol,
      title: translated.title || baseProtocol.title,
      summary: translated.summary || baseProtocol.summary,
      steps: baseProtocol.steps.map((orig, idx) => {
        const tStep = translated.steps?.[idx];
        if (!tStep) return orig;
        return {
          ...orig,
          title: tStep.title || orig.title,
          instruction: tStep.instruction || orig.instruction,
          whyItMatters: tStep.whyItMatters || orig.whyItMatters,
          warning: tStep.warning || orig.warning,
          checklist:
            Array.isArray(tStep.checklist) && tStep.checklist.length > 0
              ? tStep.checklist
              : orig.checklist,
        };
      }),
    };
  }, [baseProtocol, languageCode, translatedCache, cacheKey]);

  const currentStep = protocol.steps[Math.min(currentStepIdx, protocol.steps.length - 1)];

  // Persist language & apply RTL direction for Arabic
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_LANG, languageCode);
    } catch {
      // Ignore storage errors
    }
    document.documentElement.dir = language.dir;
    document.documentElement.lang = language.code;
  }, [languageCode, language.dir, language.code]);

  // Translate active offline protocol steps automatically when a non-English language is chosen
  const translatingKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (languageCode === 'en' || translatedCache[cacheKey]) return;
    if (translatingKeyRef.current === cacheKey) return;

    let cancelled = false;
    translatingKeyRef.current = cacheKey;
    setTranslatingProtocol(true);

    fetch('/api/protocol/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        languageName: language.englishName,
        protocol: baseProtocol,
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.steps) return;
        setTranslatedCache((prev) => ({ ...prev, [cacheKey]: data }));
      })
      .catch(() => {
        // Offline / error safely falls back to original text
      })
      .finally(() => {
        if (!cancelled) setTranslatingProtocol(false);
        if (translatingKeyRef.current === cacheKey) translatingKeyRef.current = null;
      });

    return () => {
      cancelled = true;
    };
  }, [languageCode, language.englishName, cacheKey, baseProtocol, translatedCache]);

  // Listen for Google Maps Demo Key quota exhaustion events
  useEffect(() => {
    const handler = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  // Persist logs & offline family readiness data locally
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_LOGS, JSON.stringify(logs.slice(0, 30)));
    } catch {
      // Ignore storage quota errors
    }
  }, [logs]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_MEDICAL_IDS, JSON.stringify(medicalProfiles));
    } catch {
      // Ignore storage errors
    }
  }, [medicalProfiles]);

  useEffect(() => {
    try {
      if (activeMedicalId) {
        window.localStorage.setItem(STORAGE_KEY_ACTIVE_MED_ID, activeMedicalId);
      }
    } catch {
      // Ignore storage errors
    }
  }, [activeMedicalId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_PINNED_AEDS, JSON.stringify(pinnedAeds));
    } catch {
      // Ignore storage errors
    }
  }, [pinnedAeds]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_TIMELINE, JSON.stringify(timeline.slice(0, 120)));
    } catch {
      // Ignore storage errors
    }
  }, [timeline]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_POST_CHECKLIST, JSON.stringify(postChecklist));
    } catch {
      // Ignore storage errors
    }
  }, [postChecklist]);

  const appendTimelineEvent = useCallback(
    (category: TimelineEventCategory, message: string) => {
      const ev: TimelineEvent = {
        id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: new Date().toISOString(),
        elapsedSeconds,
        category,
        message,
      };
      setTimeline((prev) => [...prev, ev].slice(-120));
    },
    [elapsedSeconds]
  );

  const activeMedicalProfile = useMemo(
    () => medicalProfiles.find((p) => p.id === activeMedicalId) || medicalProfiles[0] || null,
    [medicalProfiles, activeMedicalId]
  );

  // Incident elapsed timer
  useEffect(() => {
    if (!timerStarted) return;
    const id = window.setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [timerStarted]);

  useEffect(() => {
    return () => {
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, []);

  const speakText = useCallback(
    (text: string) => {
      if (!('speechSynthesis' in window)) return;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = language.bcp47;
      utterance.rate = 0.94;
      utterance.onend = () => setVoiceActive(false);
      utterance.onerror = () => setVoiceActive(false);
      setVoiceActive(true);
      window.speechSynthesis.speak(utterance);
    },
    [language.bcp47]
  );

  const handleToggleVoice = () => {
    if (!('speechSynthesis' in window)) return;
    if (voiceActive) {
      window.speechSynthesis.cancel();
      setVoiceActive(false);
      return;
    }
    const text = `${strings.step} ${currentStepIdx + 1} ${strings.of} ${protocol.steps.length}. ${currentStep.title}. ${currentStep.instruction}${
      currentStep.warning ? `. ${strings.importantCaution}: ${currentStep.warning}` : ''
    }`;
    speakText(text);
  };

  const resolveAddress = useCallback(
    async (lat: number, lng: number) => {
      try {
        const res = await fetch(
          `/api/location/reverse-geocode?lat=${lat}&lng=${lng}&lang=${languageCode}`
        );
        if (res.status === 429) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          return;
        }
        if (!res.ok) return;
        const data = await res.json();
        if (data?.address) {
          setLocation((prev) =>
            prev && Math.abs(prev.lat - lat) < 0.0005 && Math.abs(prev.lng - lng) < 0.0005
              ? { ...prev, address: data.address }
              : prev
          );
        }
      } catch {
        // Coordinate fallback stays active
      }
    },
    [languageCode]
  );

  const requestGpsLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setLocationError('GPS is not supported by this browser.');
      return;
    }
    setLocationLoading(true);
    setLocationError(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next: UserLocation = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyMeters: pos.coords.accuracy,
          source: 'gps',
          updatedAt: new Date().toISOString(),
        };
        setLocation(next);
        setLocationLoading(false);
        void resolveAddress(next.lat, next.lng);
      },
      (err) => {
        setLocationLoading(false);
        if (err.code === err.PERMISSION_DENIED) {
          setLocationError('Location permission denied. Tap Set Address to choose your location.');
        } else {
          setLocationError('Unable to read GPS signal right now. Retry or tap Set Address.');
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
    );
  }, [resolveAddress]);

  const gpsRequestedRef = useRef(false);
  useEffect(() => {
    if (gpsRequestedRef.current) return;
    gpsRequestedRef.current = true;
    requestGpsLocation();
  }, [requestGpsLocation]);

  const completedStepTitles = useMemo(() => {
    return protocol.steps
      .filter((step) => step.checklist.every((_, idx) => checkedItems[`${step.id}-${idx}`]))
      .map((step) => step.title);
  }, [protocol, checkedItems]);

  const handleSignalHospital = useCallback(
    async (
      overrideProtocolTitle?: string,
      overrideSeverity?: 'critical' | 'urgent' | 'moderate',
      overrideSummary?: string
    ) => {
      if (!location) {
        setActiveTab('hospitals');
        setLocationError('Allow GPS or enter an address before preparing the hospital signal.');
        return;
      }

      setDispatchSending(true);
      setDispatchError(null);

      try {
        const res = await fetch('/api/dispatch/alert', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            emergencyType: overrideProtocolTitle || protocol.title,
            severity: overrideSeverity || assessment?.severity || protocol.severity,
            location,
            targetHospital: selectedHospital
              ? {
                  id: selectedHospital.id,
                  name: selectedHospital.name,
                  address: selectedHospital.address,
                  phone: selectedHospital.phone,
                  distanceMeters: selectedHospital.distanceMeters,
                  durationMillis: selectedHospital.durationMillis,
                }
              : undefined,
            patientSummary:
              overrideSummary ||
              assessment?.summaryForMedics ||
              `${protocol.title} — ${strings.step} ${currentStepIdx + 1}/${protocol.steps.length}`,
            completedSteps: completedStepTitles,
            elapsedSeconds,
            rescuerNotes: messages
              .filter((m) => m.role === 'user')
              .slice(-2)
              .map((m) => m.content)
              .join(' | '),
            emergencyNumber: language.emergencyNumber,
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'Could not prepare hospital dispatch packet.');
        }

        const packet = data as DispatchPacket;
        setActiveDispatchPacket(packet);
        setLogs((prev) => [packet, ...prev].slice(0, 30));
      } catch (err) {
        setDispatchError(err instanceof Error ? err.message : 'Unable to prepare dispatch packet.');
      } finally {
        setDispatchSending(false);
      }
    },
    [
      location,
      protocol,
      assessment,
      selectedHospital,
      strings.step,
      currentStepIdx,
      completedStepTitles,
      elapsedSeconds,
      messages,
      language.emergencyNumber,
    ]
  );

  const handleSelectEmergency = (id: EmergencyCategoryId) => {
    setActiveProtocolId(id);
    setCurrentStepIdx(0);
    setTimerStarted(true);
    setActiveTab('triage');
    const nextProtocol = getProtocolById(id);
    appendTimelineEvent('protocol', `Started protocol: ${nextProtocol.title}`);
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      setVoiceActive(false);
    }

    if (autoSignalEnabled && location) {
      void handleSignalHospital(nextProtocol.title, nextProtocol.severity);
    }
  };

  const handleAssessmentComplete = (result: TriageStepAssessment) => {
    setAssessment(result);
    setTimerStarted(true);
    if (result.recommendedProtocolId && result.recommendedProtocolId !== activeProtocolId) {
      setActiveProtocolId(result.recommendedProtocolId);
      setCurrentStepIdx(0);
    }
    if (autoSignalEnabled && location) {
      const nextProtocol = getProtocolById(result.recommendedProtocolId);
      void handleSignalHospital(nextProtocol.title, result.severity, result.summaryForMedics);
    }
  };

  const handleUpdateHospitalDetails = useCallback(
    (id: string, details: Partial<HospitalResult>) => {
      setHospitals((prev) => prev.map((h) => (h.id === id ? { ...h, ...details } : h)));
      setSelectedHospital((prev) => (prev && prev.id === id ? { ...prev, ...details } : prev));
    },
    []
  );

  const handleResetIncident = () => {
    setCurrentStepIdx(0);
    setCheckedItems({});
    setElapsedSeconds(0);
    setTimerStarted(false);
    setAssessment(null);
    setMessages([]);
    setTimeline([]);
    setPostChecklist({});
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      setVoiceActive(false);
    }
  };

  const elapsedFormatted = `${String(Math.floor(elapsedSeconds / 60)).padStart(2, '0')}:${String(
    elapsedSeconds % 60
  ).padStart(2, '0')}`;

  const mapLabels = {
    hospitalsTitle: strings.hospitalsTitle,
    signalHospital: strings.signalHospital,
    preparingSignal: strings.preparingSignal,
    autoCompileLabel: strings.autoCompileLabel,
    setAddress: strings.setAddress,
    nearestHospital: strings.nearestHospital,
    directions: strings.directions,
    nearbyHospitals: strings.nearbyHospitals,
    addressPlaceholder: strings.addressPlaceholder,
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Case A: Google Maps Platform Demo Key Quota Banner */}
      {quotaExceeded && (
        <div className="sticky top-0 z-50 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-center text-xs text-amber-900 shadow-sm md:text-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-amber-950 underline hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => setActiveTab('triage')}
            className="whitespace-nowrap shrink-0 font-display text-lg font-extrabold tracking-tight text-slate-900"
          >
            Aegis Aid
          </button>

          <nav className="hidden items-center gap-5 text-sm font-medium text-slate-600 md:flex">
            {(
              [
                ['triage', strings.navTriage],
                ['procedures', strings.navProcedures],
                ['hospitals', strings.navHospitals],
                ['medical_id', strings.navMedicalId],
                ['logs', strings.navLogs],
              ] as const
            ).map(([tab, label]) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`whitespace-nowrap shrink-0 border-b-2 py-5 transition-colors ${
                  activeTab === tab
                    ? 'border-red-600 font-semibold text-slate-900'
                    : 'border-transparent hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <div className="hidden sm:flex">
              <PWAInstallButton label={strings.installOffline} iosLabel={strings.installOffline} />
            </div>
            <button
              type="button"
              onClick={() => {
                appendTimelineEvent('ems', 'Prepared hospital alert packet');
                void handleSignalHospital();
              }}
              disabled={dispatchSending}
              className="inline-flex min-h-[42px] items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-red-700 disabled:opacity-60"
            >
              <Radio className="h-3.5 w-3.5" />
              <span>{strings.sendAlert}</span>
            </button>
          </div>
        </div>
      </header>

      <OfflineIndicator message={strings.offlineBanner} />

      <main className="mx-auto max-w-7xl px-4 pb-24 pt-5 sm:px-6 md:pb-12 lg:px-8">
        {dispatchError && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
            <span>{dispatchError}</span>
          </div>
        )}

        {/* Calm, Always-Accessible Emergency Toolbar: Call + Live Video + Delegate Tasks + Language + Simple Mode */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href={`tel:${language.emergencyNumber}`}
              onClick={() => {
                setTimerStarted(true);
                appendTimelineEvent('ems', `Tapped dial ${language.emergencyNumber}`);
              }}
              className="inline-flex min-h-[48px] items-center gap-2 whitespace-nowrap rounded-xl bg-red-600 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-red-700 sm:text-base"
            >
              <PhoneCall className="h-4 w-4" />
              <span>
                {strings.callEmergency} {language.emergencyNumber}
              </span>
            </a>

            <button
              type="button"
              onClick={() => {
                setTimerStarted(true);
                appendTimelineEvent('action', 'Opened bystander delegation cards');
                setDelegateOpen(true);
              }}
              className="inline-flex min-h-[48px] items-center gap-2 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-900 transition-colors hover:bg-slate-50"
            >
              <Users className="h-4 w-4 text-slate-700" />
              <span>{strings.delegateTasks}</span>
            </button>

            <button
              type="button"
              disabled={!isOnline}
              title={!isOnline ? 'Live video call requires internet connection' : undefined}
              onClick={() => {
                setTimerStarted(true);
                appendTimelineEvent('action', 'Started live AI doctor video call');
                setVideoCallOpen(true);
              }}
              className="inline-flex min-h-[48px] items-center gap-2 whitespace-nowrap rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45 sm:text-base"
            >
              <Video className="h-4 w-4 text-emerald-400" />
              <span>{strings.liveVideoCall}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Language Switcher */}
            <label className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800">
              <Globe className="h-4 w-4 shrink-0 text-slate-500" />
              <select
                value={languageCode}
                onChange={(e) => setLanguageCode(e.target.value as LanguageCode)}
                aria-label="Select language"
                className="bg-transparent text-xs font-semibold text-slate-900 focus:outline-none"
              >
                {SUPPORTED_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeName} ({l.emergencyNumber})
                  </option>
                ))}
              </select>
            </label>

            {activeTab === 'triage' && (
              <button
                type="button"
                onClick={() => setSimpleMode((s) => !s)}
                className={`min-h-[44px] whitespace-nowrap rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
                  simpleMode
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {simpleMode ? strings.fullMode : strings.simpleMode}
              </button>
            )}

            {timerStarted && (
              <button
                type="button"
                onClick={handleResetIncident}
                className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{strings.reset}</span>
              </button>
            )}
          </div>
        </div>

        {activeTab === 'triage' && (
          <div className="space-y-6">
            {/* Large, easy-to-tap Emergency Quick Picker Grid */}
            <div className="space-y-2.5">
              <div>
                <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                  {strings.heroTitle}
                </h1>
                <p className="text-xs text-slate-600 sm:text-sm">{strings.heroSubtitle}</p>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8">
                {EMERGENCY_PROTOCOLS.map((p) => {
                  const active = p.id === activeProtocolId;
                  const Icon = PROTOCOL_ICON[p.id];
                  const localizedShort = strings.protocols[p.id] || p.shortTitle;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectEmergency(p.id)}
                      className={`flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-2xl border px-2.5 py-2.5 text-center transition-colors ${
                        active
                          ? p.severity === 'critical'
                            ? 'border-red-600 bg-red-600 text-white shadow-sm'
                            : 'border-slate-900 bg-slate-900 text-white shadow-sm'
                          : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className={`h-5 w-5 ${active ? 'text-white' : p.severity === 'critical' ? 'text-red-600' : 'text-slate-700'}`} />
                      <span className="text-xs font-bold leading-tight">{localizedShort}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Main Emergency Workspace — Simple Mode centers step card for max clarity */}
            <div
              className={
                simpleMode
                  ? 'mx-auto max-w-3xl space-y-6'
                  : 'grid grid-cols-1 items-start gap-6 lg:grid-cols-12'
              }
            >
              <div className={simpleMode ? 'space-y-6' : 'space-y-6 lg:col-span-7'}>
                <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span
                          className={`font-bold ${
                            protocol.severity === 'critical' ? 'text-red-700' : 'text-amber-700'
                          }`}
                        >
                          {protocol.severity === 'critical'
                            ? strings.criticalProtocol
                            : strings.urgentProtocol}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-slate-700 tabular-nums">
                          {strings.step} {currentStepIdx + 1} {strings.of} {protocol.steps.length}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <Clock className="h-3 w-3" />
                          {elapsedFormatted}
                        </span>
                        {translatingProtocol && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 text-slate-500">
                              <Loader2 className="h-3 w-3 animate-spin" />
                              {strings.translatingSteps}
                            </span>
                          </>
                        )}
                      </div>
                      <h2 className="mt-1 text-lg font-bold text-slate-900 sm:text-xl">
                        {protocol.title}
                      </h2>
                    </div>

                    <button
                      type="button"
                      onClick={handleToggleVoice}
                      className={`inline-flex min-h-[46px] items-center gap-2 whitespace-nowrap rounded-xl border px-4 py-2 text-xs font-bold transition-colors ${
                        voiceActive
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      {voiceActive ? (
                        <VolumeX className="h-4 w-4" />
                      ) : (
                        <Volume2 className="h-4 w-4" />
                      )}
                      <span>{voiceActive ? strings.stopVoice : strings.readAloud}</span>
                    </button>
                  </div>

                  {/* Step progress bar */}
                  <div className="h-1.5 w-full bg-slate-100">
                    <div
                      className={`h-full transition-all duration-200 ${
                        protocol.severity === 'critical' ? 'bg-red-600' : 'bg-slate-900'
                      }`}
                      style={{
                        width: `${Math.round(((currentStepIdx + 1) / protocol.steps.length) * 100)}%`,
                      }}
                    />
                  </div>

                  <div className={`space-y-6 p-5 sm:p-7 ${simpleMode ? 'text-center sm:text-start' : ''}`}>
                    <div className="grid grid-cols-1 gap-5 sm:grid-cols-12 sm:items-start">
                      <div className="space-y-3 sm:col-span-8">
                        <p className="font-mono text-sm font-bold text-red-700 tabular-nums">
                          {strings.step} {currentStepIdx + 1} / {protocol.steps.length}
                        </p>
                        <h3 className={`font-bold leading-snug text-slate-900 ${simpleMode ? 'text-2xl sm:text-3xl' : 'text-xl sm:text-2xl'}`}>
                          {currentStep.title}
                        </h3>
                        <p className={`leading-relaxed text-slate-700 ${simpleMode ? 'text-lg sm:text-xl' : 'text-base'}`}>
                          {currentStep.instruction}
                        </p>
                      </div>

                      <ProtocolDiagram
                        protocol={protocol}
                        className="aspect-[4/3] w-full rounded-xl border border-slate-200 sm:col-span-4"
                      />
                    </div>

                    {currentStep.warning && (
                      <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
                        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                        <span>
                          <strong className="font-bold">{strings.importantCaution}:</strong>{' '}
                          {currentStep.warning}
                        </span>
                      </div>
                    )}

                    {currentStep.hasMetronome && (
                      <CprMetronome
                        bcp47={language.bcp47}
                        onLogEvent={(msg) => {
                          setTimerStarted(true);
                          appendTimelineEvent('cpr', msg);
                        }}
                      />
                    )}
                    {currentStep.durationSeconds && (
                      <BurnTimer initialSeconds={currentStep.durationSeconds} />
                    )}

                    {/* One-tap Quick-Log Intervention Chips for EMS Timeline */}
                    <div className="space-y-1.5 border-t border-slate-100 pt-4">
                      <p className="text-[11px] font-bold text-slate-500">{strings.quickLogTitle}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {QUICK_LOG_CHIPS.map((label) => (
                          <button
                            key={label}
                            type="button"
                            onClick={() => {
                              setTimerStarted(true);
                              appendTimelineEvent('intervention', label);
                            }}
                            className="min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-800 transition-colors hover:border-slate-400 hover:bg-white"
                          >
                            + {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {!simpleMode && (
                      <div className="space-y-2 border-t border-slate-100 pt-4">
                        <p className="text-xs font-bold text-slate-500">{strings.confirmActions}</p>
                        <div className="space-y-2">
                          {currentStep.checklist.map((item, idx) => {
                            const key = `${currentStep.id}-${idx}`;
                            const checked = Boolean(checkedItems[key]);
                            return (
                              <button
                                key={key}
                                type="button"
                                onClick={() => {
                                  setTimerStarted(true);
                                  setCheckedItems((prev) => ({ ...prev, [key]: !prev[key] }));
                                }}
                                className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl border px-4 py-2.5 text-start text-sm transition-colors ${
                                  checked
                                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                                    : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                                }`}
                              >
                                <span
                                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                                    checked
                                      ? 'border-emerald-600 bg-emerald-600 text-white'
                                      : 'border-slate-300 bg-white'
                                  }`}
                                >
                                  {checked && <Check className="h-3.5 w-3.5" />}
                                </span>
                                <span className={checked ? 'line-through opacity-80' : ''}>
                                  {item}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {!simpleMode && (
                      <p className="text-xs leading-relaxed text-slate-500">
                        <strong className="text-slate-700">{strings.whyThisMatters}:</strong>{' '}
                        {currentStep.whyItMatters}
                      </p>
                    )}

                    {/* Extra-large stress-proof step controls */}
                    <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-5">
                      <button
                        type="button"
                        onClick={() => setCurrentStepIdx((i) => Math.max(0, i - 1))}
                        disabled={currentStepIdx === 0}
                        className="inline-flex min-h-[54px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <ChevronLeft className="h-5 w-5" />
                        <span>{strings.previous}</span>
                      </button>

                      {currentStepIdx < protocol.steps.length - 1 ? (
                        <button
                          type="button"
                          onClick={() => {
                            setTimerStarted(true);
                            setCurrentStepIdx((i) => Math.min(protocol.steps.length - 1, i + 1));
                          }}
                          className="inline-flex min-h-[54px] flex-1 items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 py-3 text-base font-bold text-white transition-colors hover:bg-slate-800 sm:flex-initial"
                        >
                          <span>{strings.nextStep}</span>
                          <ChevronRight className="h-5 w-5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleSignalHospital()}
                          className="inline-flex min-h-[54px] flex-1 items-center justify-center gap-2 rounded-xl bg-red-600 px-6 py-3 text-base font-bold text-white transition-colors hover:bg-red-700 sm:flex-initial"
                        >
                          <Radio className="h-5 w-5" />
                          <span>{strings.shareHandoff}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </section>

                {!simpleMode && (
                  <TriageAssistant
                    language={language}
                    strings={strings}
                    activeProtocolId={activeProtocolId}
                    activeProtocolTitle={protocol.title}
                    currentStepTitle={currentStep.title}
                    completedStepTitles={completedStepTitles}
                    location={location}
                    assessment={assessment}
                    onAssessmentComplete={handleAssessmentComplete}
                    messages={messages}
                    onAddMessage={(msg) => setMessages((prev) => [...prev, msg])}
                    onOpenVideoCall={() => setVideoCallOpen(true)}
                  />
                )}
              </div>

              {!simpleMode && (
                <div className="lg:col-span-5 lg:sticky lg:top-20">
                  <HospitalMapPanel
                    languageCode={languageCode}
                    labels={mapLabels}
                    location={location}
                    locationLoading={locationLoading}
                    locationError={locationError}
                    onRequestGps={requestGpsLocation}
                    onManualLocationSelect={(loc) => setLocation(loc)}
                    hospitals={hospitals}
                    onHospitalsLoaded={setHospitals}
                    selectedHospital={selectedHospital}
                    onSelectHospital={setSelectedHospital}
                    onUpdateHospitalDetails={handleUpdateHospitalDetails}
                    onSignalHospital={() => void handleSignalHospital()}
                    dispatchSending={dispatchSending}
                    autoSignalEnabled={autoSignalEnabled}
                    onToggleAutoSignal={setAutoSignalEnabled}
                    pinnedAeds={pinnedAeds}
                    onAddPinnedAed={(aed) => {
                      setPinnedAeds((prev) => [aed, ...prev]);
                      appendTimelineEvent('note', `Saved local AED pin: ${aed.label}`);
                    }}
                    onDeletePinnedAed={(id) =>
                      setPinnedAeds((prev) => prev.filter((item) => item.id !== id))
                    }
                    initialFinderMode={mapFinderMode}
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'procedures' && (
          <ProceduresView
            activeProtocolId={activeProtocolId}
            onSelectProtocol={(id) => handleSelectEmergency(id)}
          />
        )}

        {activeTab === 'hospitals' && (
          <div className="space-y-6">
            <div className="border-b border-slate-200 pb-5">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                {strings.hospitalsTitle}
              </h1>
            </div>
            <HospitalMapPanel
              languageCode={languageCode}
              labels={mapLabels}
              location={location}
              locationLoading={locationLoading}
              locationError={locationError}
              onRequestGps={requestGpsLocation}
              onManualLocationSelect={(loc) => setLocation(loc)}
              hospitals={hospitals}
              onHospitalsLoaded={setHospitals}
              selectedHospital={selectedHospital}
              onSelectHospital={setSelectedHospital}
              onUpdateHospitalDetails={handleUpdateHospitalDetails}
              onSignalHospital={() => void handleSignalHospital()}
              dispatchSending={dispatchSending}
              autoSignalEnabled={autoSignalEnabled}
              onToggleAutoSignal={setAutoSignalEnabled}
              pinnedAeds={pinnedAeds}
              onAddPinnedAed={(aed) => {
                setPinnedAeds((prev) => [aed, ...prev]);
                appendTimelineEvent('note', `Saved local AED pin: ${aed.label}`);
              }}
              onDeletePinnedAed={(id) =>
                setPinnedAeds((prev) => prev.filter((item) => item.id !== id))
              }
              initialFinderMode={mapFinderMode}
              expanded
            />
          </div>
        )}

        {activeTab === 'medical_id' && (
          <MedicalIdView
            profiles={medicalProfiles}
            activeProfileId={activeMedicalId}
            onSaveProfile={(profile) => {
              setMedicalProfiles((prev) => {
                const exists = prev.some((p) => p.id === profile.id);
                return exists
                  ? prev.map((p) => (p.id === profile.id ? profile : p))
                  : [profile, ...prev];
              });
            }}
            onDeleteProfile={(id) => {
              setMedicalProfiles((prev) => prev.filter((p) => p.id !== id));
              if (activeMedicalId === id) setActiveMedicalId(null);
            }}
            onSetActiveProfile={(id) => setActiveMedicalId(id)}
          />
        )}

        {activeTab === 'logs' && (
          <IncidentLogView
            logs={logs}
            activeTimeline={timeline}
            activeProtocolTitle={protocol.title}
            location={location}
            activeMedicalProfile={activeMedicalProfile}
            postChecklist={postChecklist}
            onToggleChecklist={(itemId) => {
              setPostChecklist((prev) => {
                const nextChecked = !prev[itemId]?.checked;
                return {
                  ...prev,
                  [itemId]: {
                    id: itemId,
                    checked: nextChecked,
                    checkedAt: nextChecked ? new Date().toISOString() : undefined,
                  },
                };
              });
            }}
            onAddManualNote={(note) => {
              setTimerStarted(true);
              appendTimelineEvent('note', note);
            }}
            onClearLogs={() => setLogs([])}
            onStartNewIncident={() => setActiveTab('triage')}
          />
        )}
      </main>

      <footer className="hidden border-t border-slate-200 bg-white py-6 md:block">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 text-xs text-slate-500 lg:px-8">
          <p className="max-w-3xl leading-relaxed">{strings.disclaimer}</p>
          <p className="whitespace-nowrap">
            Maps data subject to{' '}
            <a
              href="https://cloud.google.com/maps-platform/terms?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
              target="_blank"
              rel="noopener noreferrer"
              className="underline hover:text-slate-700"
            >
              Google Maps Platform Terms
            </a>
          </p>
        </div>
      </footer>

      <nav
        className="fixed bottom-0 left-0 right-0 z-40 grid h-14 grid-cols-5 border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden"
        aria-label="Mobile navigation"
      >
        {(
          [
            ['triage', strings.navTriage],
            ['procedures', strings.navProcedures],
            ['hospitals', strings.navHospitals],
            ['medical_id', strings.navMedicalId],
            ['logs', strings.navLogs],
          ] as const
        ).map(([tab, label]) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            className={`flex min-h-[44px] items-center justify-center px-1 text-[11px] font-semibold leading-tight transition-colors ${
              activeTab === tab ? 'text-red-600' : 'text-slate-600'
            }`}
          >
            {tab === 'medical_id' ? (
              <span className="inline-flex flex-col items-center gap-0.5">
                <IdCard className="h-3.5 w-3.5" />
                <span className="truncate">{label}</span>
              </span>
            ) : (
              label
            )}
          </button>
        ))}
      </nav>

      {activeDispatchPacket && (
        <DispatchModal
          packet={activeDispatchPacket}
          onClose={() => setActiveDispatchPacket(null)}
        />
      )}

      {delegateOpen && (
        <BystanderDelegateModal
          emergencyNumber={language.emergencyNumber}
          protocolTitle={protocol.title}
          location={location}
          pinnedAeds={pinnedAeds}
          bcp47={language.bcp47}
          onClose={() => setDelegateOpen(false)}
          onOpenAedFinder={() => {
            setMapFinderMode('aed');
            setActiveTab('hospitals');
          }}
          onLogDelegation={(roleLabel) => {
            setTimerStarted(true);
            appendTimelineEvent('action', `Delegated: ${roleLabel}`);
          }}
        />
      )}

      {videoCallOpen && (
        <LiveVideoCallModal
          language={language}
          strings={strings}
          protocolTitle={protocol.title}
          location={location}
          onClose={() => setVideoCallOpen(false)}
        />
      )}
    </div>
  );
}

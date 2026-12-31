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
} from 'lucide-react';
import { EMERGENCY_PROTOCOLS, getProtocolById } from './data/protocols';
import type {
  ChatMessage,
  DispatchPacket,
  EmergencyCategoryId,
  HospitalResult,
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

type AppTab = 'triage' | 'procedures' | 'hospitals' | 'logs';

const STORAGE_KEY_LOGS = 'aegis_aid_incident_logs_v1';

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

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('triage');
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  // Active protocol & step-by-step progress
  const [activeProtocolId, setActiveProtocolId] = useState<EmergencyCategoryId>('cardiac_arrest');
  const [currentStepIdx, setCurrentStepIdx] = useState(0);
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [timerStarted, setTimerStarted] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);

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

  const protocol = useMemo(() => getProtocolById(activeProtocolId), [activeProtocolId]);
  const currentStep = protocol.steps[Math.min(currentStepIdx, protocol.steps.length - 1)];

  // Listen for Case A Google Maps demo key quota exhaustion events
  useEffect(() => {
    const handler = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  // Persist logs locally
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_LOGS, JSON.stringify(logs.slice(0, 30)));
    } catch {
      // Ignore storage quota errors
    }
  }, [logs]);

  // Incident elapsed timer
  useEffect(() => {
    if (!timerStarted) return;
    const id = window.setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [timerStarted]);

  // Stop speech synthesis on unmount
  useEffect(() => {
    return () => {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const speakText = useCallback((text: string) => {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.96;
    utterance.onend = () => setVoiceActive(false);
    utterance.onerror = () => setVoiceActive(false);
    setVoiceActive(true);
    window.speechSynthesis.speak(utterance);
  }, []);

  const handleToggleVoice = () => {
    if (!('speechSynthesis' in window)) return;
    if (voiceActive) {
      window.speechSynthesis.cancel();
      setVoiceActive(false);
      return;
    }
    const text = `Step ${currentStepIdx + 1} of ${protocol.steps.length}. ${currentStep.title}. ${currentStep.instruction}${
      currentStep.warning ? ` Warning: ${currentStep.warning}` : ''
    }`;
    speakText(text);
  };

  // Reverse geocode coordinates via server proxy
  const resolveAddress = useCallback(async (lat: number, lng: number) => {
    try {
      const res = await fetch(`/api/location/reverse-geocode?lat=${lat}&lng=${lng}`);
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
      // Coordinate fallback remains active
    }
  }, []);

  const requestGpsLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setLocationError('GPS is not supported by this browser. Use "Set Address" to find nearby hospitals.');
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
          setLocationError('Location permission denied. Click "Set Address" to enter your location manually.');
        } else {
          setLocationError('Unable to read GPS signal right now. You can retry or click "Set Address".');
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
    );
  }, [resolveAddress]);

  // Attempt automatic GPS lock on load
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
    async (overrideProtocolTitle?: string, overrideSeverity?: 'critical' | 'urgent' | 'moderate', overrideSummary?: string) => {
      if (!location) {
        setActiveTab('hospitals');
        setLocationError('Please allow GPS or enter an address before compiling the hospital signal.');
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
              `${protocol.title} — rescuer following step ${currentStepIdx + 1} of ${protocol.steps.length}.`,
            completedSteps: completedStepTitles,
            elapsedSeconds,
            rescuerNotes: messages
              .filter((m) => m.role === 'user')
              .slice(-2)
              .map((m) => m.content)
              .join(' | '),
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
    [location, protocol, assessment, selectedHospital, currentStepIdx, completedStepTitles, elapsedSeconds, messages]
  );

  const handleSelectEmergency = (id: EmergencyCategoryId) => {
    setActiveProtocolId(id);
    setCurrentStepIdx(0);
    setTimerStarted(true);
    setActiveTab('triage');
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      setVoiceActive(false);
    }

    if (autoSignalEnabled && location) {
      const nextProtocol = getProtocolById(id);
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
      setHospitals((prev) =>
        prev.map((h) => (h.id === id ? { ...h, ...details } : h))
      );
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
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      setVoiceActive(false);
    }
  };

  const elapsedFormatted = `${String(Math.floor(elapsedSeconds / 60)).padStart(2, '0')}:${String(
    elapsedSeconds % 60
  ).padStart(2, '0')}`;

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
          {/* Zone 1: Single-element brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('triage')}
            className="whitespace-nowrap shrink-0 font-display text-lg font-extrabold tracking-tight text-slate-900"
          >
            Aegis Aid
          </button>

          {/* Zone 2: Concise single-line navigation links */}
          <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex">
            {(
              [
                ['triage', 'Triage'],
                ['procedures', 'Procedures'],
                ['hospitals', 'Hospitals'],
                ['logs', 'Incident Log'],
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

          {/* Zone 3: Single primary action */}
          <div className="flex shrink-0 items-center gap-3">
            <button
              type="button"
              onClick={() => void handleSignalHospital()}
              disabled={dispatchSending}
              className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-60"
            >
              <Radio className="h-3.5 w-3.5" />
              <span>Send Alert</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto max-w-7xl px-4 pb-24 pt-6 sm:px-6 md:pb-12 lg:px-8">
        {dispatchError && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
            <span>{dispatchError}</span>
          </div>
        )}

        {activeTab === 'triage' && (
          <div className="space-y-6">
            {/* Compact Safety Notice & Quick Emergency Protocol Switcher */}
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                    Emergency First-Aid Guide
                  </h1>
                  <p className="text-xs text-slate-600 sm:text-sm">
                    Select the emergency below for step-by-step procedures. Always call 911 or your local emergency number immediately.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <a
                    href="tel:911"
                    className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700"
                  >
                    <PhoneCall className="h-4 w-4" />
                    <span>Call 911</span>
                  </a>
                  {timerStarted && (
                    <button
                      type="button"
                      onClick={handleResetIncident}
                      className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      title="Reset current incident session"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Reset</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Emergency quick-select bar (interactive segmented controls) */}
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {EMERGENCY_PROTOCOLS.map((p) => {
                  const active = p.id === activeProtocolId;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectEmergency(p.id)}
                      className={`min-h-[42px] whitespace-nowrap shrink-0 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
                        active
                          ? p.severity === 'critical'
                            ? 'border-red-600 bg-red-600 text-white'
                            : 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {p.shortTitle}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Primary Two-Column Balanced Workspace */}
            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
              {/* Left Column: Active Step-by-Step Procedure + AI Doctor */}
              <div className="space-y-6 lg:col-span-7">
                <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                  {/* Protocol header */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span
                          className={`font-semibold ${
                            protocol.severity === 'critical' ? 'text-red-700' : 'text-amber-700'
                          }`}
                        >
                          {protocol.severity === 'critical' ? 'Critical Protocol' : 'Urgent Protocol'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          Step {currentStepIdx + 1} of {protocol.steps.length}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <Clock className="h-3 w-3" />
                          {elapsedFormatted}
                        </span>
                      </div>
                      <h2 className="mt-1 text-lg font-bold text-slate-900 sm:text-xl">
                        {protocol.title}
                      </h2>
                    </div>

                    <button
                      type="button"
                      onClick={handleToggleVoice}
                      className={`inline-flex min-h-[42px] items-center gap-1.5 whitespace-nowrap rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
                        voiceActive
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {voiceActive ? (
                        <VolumeX className="h-4 w-4" />
                      ) : (
                        <Volume2 className="h-4 w-4" />
                      )}
                      <span>{voiceActive ? 'Stop Voice' : 'Read Aloud'}</span>
                    </button>
                  </div>

                  {/* Visual progress bar */}
                  <div className="h-1 w-full bg-slate-100">
                    <div
                      className={`h-full transition-all duration-200 ${
                        protocol.severity === 'critical' ? 'bg-red-600' : 'bg-slate-900'
                      }`}
                      style={{
                        width: `${Math.round(((currentStepIdx + 1) / protocol.steps.length) * 100)}%`,
                      }}
                    />
                  </div>

                  {/* Active Step Content */}
                  <div className="space-y-5 p-5 sm:p-6">
                    <div className="grid grid-cols-1 gap-5 sm:grid-cols-12 sm:items-start">
                      <div className="space-y-3 sm:col-span-8">
                        <p className="font-mono text-xs font-semibold text-slate-500 tabular-nums">
                          Step 0{currentStepIdx + 1}
                        </p>
                        <h3 className="text-xl font-bold leading-snug text-slate-900 sm:text-2xl">
                          {currentStep.title}
                        </h3>
                        <p className="text-base leading-relaxed text-slate-700">
                          {currentStep.instruction}
                        </p>
                      </div>

                      <ProtocolDiagram
                        protocol={protocol}
                        className="aspect-[4/3] w-full rounded-xl border border-slate-200 sm:col-span-4"
                      />
                    </div>

                    {currentStep.warning && (
                      <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-950">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                        <span>
                          <strong className="font-semibold">Important caution:</strong>{' '}
                          {currentStep.warning}
                        </span>
                      </div>
                    )}

                    {/* Interactive life-safety tools for CPR & Burns */}
                    {currentStep.hasMetronome && <CprMetronome />}
                    {currentStep.durationSeconds && (
                      <BurnTimer initialSeconds={currentStep.durationSeconds} />
                    )}

                    {/* Step checklist */}
                    <div className="space-y-2 border-t border-slate-100 pt-4">
                      <p className="text-xs font-semibold text-slate-500">Confirm Actions</p>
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
                              className={`flex min-h-[46px] w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm transition-colors ${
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

                    <p className="text-xs leading-relaxed text-slate-500">
                      <strong className="text-slate-700">Why this matters:</strong>{' '}
                      {currentStep.whyItMatters}
                    </p>

                    {/* Large ergonomic Next / Previous navigation */}
                    <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
                      <button
                        type="button"
                        onClick={() => setCurrentStepIdx((i) => Math.max(0, i - 1))}
                        disabled={currentStepIdx === 0}
                        className="inline-flex min-h-[48px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <ChevronLeft className="h-4 w-4" />
                        <span>Previous</span>
                      </button>

                      {currentStepIdx < protocol.steps.length - 1 ? (
                        <button
                          type="button"
                          onClick={() => {
                            setTimerStarted(true);
                            setCurrentStepIdx((i) => Math.min(protocol.steps.length - 1, i + 1));
                          }}
                          className="inline-flex min-h-[48px] items-center gap-1.5 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800"
                        >
                          <span>Done — Next Step</span>
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleSignalHospital()}
                          className="inline-flex min-h-[48px] items-center gap-1.5 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-red-700"
                        >
                          <Radio className="h-4 w-4" />
                          <span>Share Handoff with EMS</span>
                        </button>
                      )}
                    </div>

                    {/* Quick step index overview */}
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {protocol.steps.map((s, idx) => {
                        const isActive = idx === currentStepIdx;
                        const isDone = s.checklist.every((_, cIdx) => checkedItems[`${s.id}-${cIdx}`]);
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => setCurrentStepIdx(idx)}
                            className={`min-h-[34px] rounded-lg px-2.5 py-1 font-mono text-xs font-medium tabular-nums transition-colors ${
                              isActive
                                ? 'bg-slate-900 text-white'
                                : isDone
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                            }`}
                          >
                            {idx + 1}. {s.title.split(' ').slice(0, 2).join(' ')}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </section>

                {/* Real Server-Side AI Triage & Follow-up Chat */}
                <TriageAssistant
                  activeProtocolId={activeProtocolId}
                  activeProtocolTitle={protocol.title}
                  currentStepTitle={currentStep.title}
                  completedStepTitles={completedStepTitles}
                  location={location}
                  assessment={assessment}
                  onAssessmentComplete={handleAssessmentComplete}
                  messages={messages}
                  onAddMessage={(msg) => setMessages((prev) => [...prev, msg])}
                />
              </div>

              {/* Right Column: Live GPS Hospital Discovery & Dispatch */}
              <div className="lg:col-span-5 lg:sticky lg:top-20">
                <HospitalMapPanel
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
                />
              </div>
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
                Nearest Emergency Hospitals
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Live distance, driving routes, and prepared emergency location handoff packets powered by Google Maps Platform.
              </p>
            </div>
            <HospitalMapPanel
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
              expanded
            />
          </div>
        )}

        {activeTab === 'logs' && (
          <IncidentLogView
            logs={logs}
            onClearLogs={() => setLogs([])}
            onStartNewIncident={() => setActiveTab('triage')}
          />
        )}
      </main>

      {/* Quiet Medical Disclaimer Footer */}
      <footer className="hidden border-t border-slate-200 bg-white py-6 md:block">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 text-xs text-slate-500 lg:px-8">
          <p className="max-w-3xl leading-relaxed">
            Aegis Aid provides informational first-aid guidance and prepares shareable location packets for arriving professionals. It is not a substitute for professional medical care or direct emergency dispatch — always call 911 / your local emergency services first.
          </p>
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

      {/* Mobile bottom tab navigation (<= 15% mobile height combined with compact header) */}
      <nav
        className="fixed bottom-0 left-0 right-0 z-40 grid h-14 grid-cols-4 border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden"
        aria-label="Mobile navigation"
      >
        {(
          [
            ['triage', 'Triage'],
            ['procedures', 'Guides'],
            ['hospitals', 'Hospitals'],
            ['logs', 'Log'],
          ] as const
        ).map(([tab, label]) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            className={`flex min-h-[44px] items-center justify-center text-xs font-semibold transition-colors ${
              activeTab === tab ? 'text-red-600' : 'text-slate-600'
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {/* Dispatch Confirmation Modal */}
      {activeDispatchPacket && (
        <DispatchModal
          packet={activeDispatchPacket}
          onClose={() => setActiveDispatchPacket(null)}
        />
      )}
    </div>
  );
}

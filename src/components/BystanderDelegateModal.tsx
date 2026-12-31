import { useEffect, useState } from 'react';
import {
  PhoneCall,
  HeartPulse,
  Compass,
  Volume2,
  VolumeX,
  Maximize2,
  X,
  MapPin,
} from 'lucide-react';
import type { PinnedAed, UserLocation } from '../types/emergency';

type RoleId = 'call' | 'aed' | 'guide';

interface BystanderDelegateModalProps {
  emergencyNumber: string;
  protocolTitle: string;
  location: UserLocation | null;
  pinnedAeds: PinnedAed[];
  bcp47: string;
  onClose: () => void;
  onOpenAedFinder: () => void;
  onLogDelegation: (roleLabel: string) => void;
}

export function BystanderDelegateModal({
  emergencyNumber,
  protocolTitle,
  location,
  pinnedAeds,
  bcp47,
  onClose,
  onOpenAedFinder,
  onLogDelegation,
}: BystanderDelegateModalProps) {
  const [expandedRole, setExpandedRole] = useState<RoleId | null>(null);
  const [speakingRole, setSpeakingRole] = useState<RoleId | null>(null);

  useEffect(() => {
    return () => {
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, []);

  const locationText = location?.address
    ? `${location.address} (${location.lat.toFixed(5)}, ${location.lng.toFixed(5)})`
    : location
    ? `GPS ${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}`
    : 'Ask the dispatcher to trace this phone location';

  const aedHint =
    pinnedAeds.length > 0
      ? `Nearest saved AED: ${pinnedAeds[0].label}${
          pinnedAeds[0].accessNote ? ` — ${pinnedAeds[0].accessNote}` : ''
        }.`
      : 'Ask staff/security or look near lobby elevators, reception, or gym entrances.';

  const roles: Array<{
    id: RoleId;
    badge: string;
    title: string;
    summary: string;
    script: string;
    accentBg: string;
    accentText: string;
    Icon: typeof PhoneCall;
  }> = [
    {
      id: 'call',
      badge: 'PERSON 1',
      title: `Call ${emergencyNumber} on Speaker`,
      summary: `Dial ${emergencyNumber} immediately and put the phone on speaker next to the rescuer.`,
      script: `Emergency at ${locationText}. Possible ${protocolTitle}. Please send an ambulance right away. Stay on speakerphone with us.`,
      accentBg: 'bg-red-600',
      accentText: 'text-red-700',
      Icon: PhoneCall,
    },
    {
      id: 'aed',
      badge: 'PERSON 2',
      title: 'Fetch Nearest AED',
      summary: 'Run and bring back an Automated External Defibrillator (AED) and open the case.',
      script: `Please get an AED defibrillator immediately and bring it back here. ${aedHint}`,
      accentBg: 'bg-slate-900',
      accentText: 'text-slate-900',
      Icon: HeartPulse,
    },
    {
      id: 'guide',
      badge: 'PERSON 3',
      title: 'Meet & Guide Ambulance',
      summary: 'Unlock doors, turn on lights, clear hallways, and wave responders in from the entrance.',
      script: `Go to the main entrance now. Unlock all doors, turn on outside lights, hold the elevator if needed, and wave down the ambulance.`,
      accentBg: 'bg-emerald-700',
      accentText: 'text-emerald-800',
      Icon: Compass,
    },
  ];

  const handleToggleSpeak = (roleId: RoleId, script: string, title: string) => {
    if (!('speechSynthesis' in window)) return;
    if (speakingRole === roleId) {
      window.speechSynthesis.cancel();
      setSpeakingRole(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(script);
    utterance.lang = bcp47;
    utterance.rate = 0.94;
    utterance.onend = () => setSpeakingRole(null);
    utterance.onerror = () => setSpeakingRole(null);
    setSpeakingRole(roleId);
    onLogDelegation(title);
    window.speechSynthesis.speak(utterance);
  };

  const fullScreenRole = expandedRole ? roles.find((r) => r.id === expandedRole) : null;

  if (fullScreenRole) {
    const Icon = fullScreenRole.Icon;
    return (
      <div className="fixed inset-0 z-50 flex flex-col justify-between bg-slate-950 p-6 text-white sm:p-10">
        <div className="flex items-center justify-between gap-4">
          <span className="font-mono text-sm font-bold tracking-widest text-amber-400">
            {fullScreenRole.badge}
          </span>
          <button
            type="button"
            onClick={() => setExpandedRole(null)}
            className="inline-flex min-h-[46px] items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-2 text-sm font-semibold text-white hover:bg-white/20"
          >
            <X className="h-4 w-4" />
            <span>Back to All Roles</span>
          </button>
        </div>

        <div className="mx-auto my-auto max-w-2xl space-y-6 text-center">
          <div
            className={`mx-auto flex h-16 w-16 items-center justify-center rounded-2xl ${fullScreenRole.accentBg}`}
          >
            <Icon className="h-8 w-8 text-white" />
          </div>
          <h2 className="font-display text-3xl font-extrabold leading-tight sm:text-5xl">
            {fullScreenRole.title}
          </h2>
          <p className="text-xl leading-relaxed text-slate-200 sm:text-2xl">
            &ldquo;{fullScreenRole.script}&rdquo;
          </p>
          {fullScreenRole.id === 'call' && location && (
            <p className="font-mono text-base text-amber-300 tabular-nums">
              {location.lat.toFixed(5)}, {location.lng.toFixed(5)}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() =>
              handleToggleSpeak(fullScreenRole.id, fullScreenRole.script, fullScreenRole.title)
            }
            className="inline-flex min-h-[54px] items-center gap-2 rounded-xl bg-white px-6 py-3 text-base font-bold text-slate-950 hover:bg-slate-100"
          >
            {speakingRole === fullScreenRole.id ? (
              <VolumeX className="h-5 w-5" />
            ) : (
              <Volume2 className="h-5 w-5" />
            )}
            <span>
              {speakingRole === fullScreenRole.id ? 'Stop Reading' : 'Read Aloud'}
            </span>
          </button>

          {fullScreenRole.id === 'call' && (
            <a
              href={`tel:${emergencyNumber}`}
              className="inline-flex min-h-[54px] items-center gap-2 rounded-xl bg-red-600 px-6 py-3 text-base font-bold text-white hover:bg-red-700"
            >
              <PhoneCall className="h-5 w-5" />
              <span>Dial {emergencyNumber}</span>
            </a>
          )}

          {fullScreenRole.id === 'aed' && (
            <button
              type="button"
              onClick={() => {
                onLogDelegation('Opened AED Finder');
                onClose();
                onOpenAedFinder();
              }}
              className="inline-flex min-h-[54px] items-center gap-2 rounded-xl bg-emerald-600 px-6 py-3 text-base font-bold text-white hover:bg-emerald-700"
            >
              <MapPin className="h-5 w-5" />
              <span>Open AED Map</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Delegate Bystander Tasks</h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Point at someone nearby, hand them one job, or tap Read Aloud so you can stay focused on the patient.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 p-6 sm:grid-cols-3">
          {roles.map((role) => {
            const Icon = role.Icon;
            const isSpeaking = speakingRole === role.id;
            return (
              <div
                key={role.id}
                className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`font-mono text-[11px] font-bold ${role.accentText}`}>
                      {role.badge}
                    </span>
                    <Icon className={`h-4 w-4 ${role.accentText}`} />
                  </div>
                  <h3 className="text-base font-bold leading-snug text-slate-900">
                    {role.title}
                  </h3>
                  <p className="text-xs leading-relaxed text-slate-600">{role.summary}</p>
                  <p className="rounded-lg border border-slate-200 bg-white p-2.5 text-[11px] leading-relaxed text-slate-800">
                    &ldquo;{role.script}&rdquo;
                  </p>
                </div>

                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => handleToggleSpeak(role.id, role.script, role.title)}
                    className={`flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-colors ${
                      isSpeaking
                        ? 'bg-slate-900 text-white'
                        : 'border border-slate-200 bg-white text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    {isSpeaking ? (
                      <VolumeX className="h-3.5 w-3.5" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" />
                    )}
                    <span>{isSpeaking ? 'Stop Voice' : 'Read Aloud'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onLogDelegation(`Shown card: ${role.title}`);
                      setExpandedRole(role.id);
                    }}
                    className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                    <span>Show Full-Screen</span>
                  </button>

                  {role.id === 'aed' && (
                    <button
                      type="button"
                      onClick={() => {
                        onLogDelegation('Opened AED Finder');
                        onClose();
                        onOpenAedFinder();
                      }}
                      className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
                    >
                      <MapPin className="h-3.5 w-3.5" />
                      <span>Find AED on Map</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

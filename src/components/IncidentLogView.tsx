import { useMemo, useState } from 'react';
import {
  Trash2,
  Copy,
  Check,
  Download,
  FileText,
  Printer,
  MessageSquare,
  Plus,
  Clock,
  FileJson,
} from 'lucide-react';
import type {
  DispatchPacket,
  MedicalIdProfile,
  PostIncidentChecklistItem,
  TimelineEvent,
  UserLocation,
} from '../types/emergency';

const POST_INCIDENT_ITEMS: Array<{ id: string; title: string; detail: string }> = [
  {
    id: 'warmth',
    title: 'Keep patient warm and calm',
    detail: 'Cover with a blanket or jacket unless there is active heatstroke or major burn care in progress.',
  },
  {
    id: 'recheck',
    title: 'Recheck breathing & alertness every 2 minutes',
    detail: 'Watch chest rise continuously and be ready to resume CPR if breathing stops or becomes gasping.',
  },
  {
    id: 'meds_packaging',
    title: 'Gather medications & used packaging',
    detail: 'Bring prescription bottles, inhalers, or used EpiPen auto-injectors so paramedics know exact doses.',
  },
  {
    id: 'medical_id',
    title: 'Have Medical ID & allergies ready for EMS',
    detail: 'Show blood type, allergies, and chronic conditions from the Medical ID tab to arriving responders.',
  },
  {
    id: 'access',
    title: 'Ensure clear entry for paramedics',
    detail: 'Unlock front door, secure pets in another room, turn on exterior lights, and hold elevators.',
  },
  {
    id: 'notify_ice',
    title: 'Notify family / emergency contacts',
    detail: 'Call or message the primary ICE contact with the destination hospital name and current status.',
  },
  {
    id: 'self_check',
    title: 'Rescuer self-check & debrief',
    detail: 'After handoff, wash hands thoroughly, drink water, and sit down—helping in an emergency is intense.',
  },
];

interface IncidentLogViewProps {
  logs: DispatchPacket[];
  activeTimeline: TimelineEvent[];
  activeProtocolTitle: string;
  location: UserLocation | null;
  activeMedicalProfile: MedicalIdProfile | null;
  postChecklist: Record<string, PostIncidentChecklistItem>;
  onToggleChecklist: (itemId: string) => void;
  onAddManualNote: (note: string) => void;
  onClearLogs: () => void;
  onStartNewIncident: () => void;
}

function formatElapsed(sec: number): string {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `+${m}:${s}`;
}

export function IncidentLogView({
  logs,
  activeTimeline,
  activeProtocolTitle,
  location,
  activeMedicalProfile,
  postChecklist,
  onToggleChecklist,
  onAddManualNote,
  onClearLogs,
  onStartNewIncident,
}: IncidentLogViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedReport, setCopiedReport] = useState(false);
  const [noteInput, setNoteInput] = useState('');

  const completedCount = useMemo(
    () => POST_INCIDENT_ITEMS.filter((i) => postChecklist[i.id]?.checked).length,
    [postChecklist]
  );

  const emsReportText = useMemo(() => {
    const lines = [
      'AEGIS AID — EMS HANDOFF & TIMELINE REPORT',
      `Generated: ${new Date().toLocaleString()}`,
      `Active Protocol: ${activeProtocolTitle}`,
    ];
    if (location) {
      lines.push(
        `Location: ${location.address || 'Coordinates'} (${location.lat.toFixed(5)}, ${location.lng.toFixed(5)})`
      );
    }
    if (activeMedicalProfile?.fullName) {
      lines.push(
        `Medical ID: ${activeMedicalProfile.fullName} · Blood: ${activeMedicalProfile.bloodType}${
          activeMedicalProfile.allergies ? ` · ALLERGIES: ${activeMedicalProfile.allergies}` : ''
        }`
      );
    }
    lines.push('', 'CHRONOLOGICAL TIMELINE:');
    if (activeTimeline.length === 0) {
      lines.push('- No events recorded in current session.');
    } else {
      activeTimeline.forEach((ev) => {
        lines.push(
          `[${new Date(ev.timestamp).toLocaleTimeString()} | ${formatElapsed(ev.elapsedSeconds)}] ${ev.message}`
        );
      });
    }
    lines.push('', `POST-INCIDENT CHECKLIST (${completedCount}/${POST_INCIDENT_ITEMS.length}):`);
    POST_INCIDENT_ITEMS.forEach((item) => {
      const done = postChecklist[item.id]?.checked;
      lines.push(`[${done ? 'x' : ' '}] ${item.title}`);
    });
    return lines.join('\n');
  }, [activeProtocolTitle, location, activeMedicalProfile, activeTimeline, postChecklist, completedCount]);

  const handleCopyReport = async () => {
    try {
      await navigator.clipboard.writeText(emsReportText);
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDownloadText = (filename: string, text: string, mime = 'text/plain;charset=utf-8') => {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleDownloadJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      protocol: activeProtocolTitle,
      location,
      medicalProfile: activeMedicalProfile
        ? {
            fullName: activeMedicalProfile.fullName,
            bloodType: activeMedicalProfile.bloodType,
            allergies: activeMedicalProfile.allergies,
            conditions: activeMedicalProfile.conditions,
            medications: activeMedicalProfile.medications,
          }
        : null,
      timeline: activeTimeline,
      postIncidentChecklist: POST_INCIDENT_ITEMS.map((item) => ({
        id: item.id,
        title: item.title,
        checked: Boolean(postChecklist[item.id]?.checked),
        checkedAt: postChecklist[item.id]?.checkedAt,
      })),
    };
    handleDownloadText(
      `aegis-aid-ems-report-${Date.now()}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8'
    );
  };

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = noteInput.trim();
    if (!trimmed) return;
    onAddManualNote(trimmed);
    setNoteInput('');
  };

  const handleCopyPacket = async (packet: DispatchPacket) => {
    try {
      await navigator.clipboard.writeText(packet.shareableText);
      setCopiedId(packet.id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Post-Incident Checklist &amp; EMS Timeline
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Stored privately on this device with exact timestamps for arriving paramedics.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print / PDF</span>
          </button>
          <button
            type="button"
            onClick={() =>
              handleDownloadText(`aegis-aid-ems-timeline-${Date.now()}.txt`, emsReportText)
            }
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>.TXT</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadJson}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <FileJson className="h-3.5 w-3.5" />
            <span>.JSON</span>
          </button>
          <button
            type="button"
            onClick={() => void handleCopyReport()}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
          >
            {copiedReport ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copiedReport ? 'Copied' : 'Copy EMS Report'}</span>
          </button>
          <a
            href={`sms:?body=${encodeURIComponent(emsReportText.slice(0, 1200))}`}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>SMS</span>
          </a>
        </div>
      </div>

      {/* Live Timeline + Guided Post-Incident Checklist */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">EMS Event Timeline</h2>
              <p className="text-xs text-slate-500">
                Auto-captures calls, steps, interventions, CPR switch alerts, and hospital selection.
              </p>
            </div>
            <span className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
              {activeTimeline.length} events
            </span>
          </div>

          <form onSubmit={handleAddNote} className="flex gap-2 print:hidden">
            <input
              type="text"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="Add note (e.g., Fall from stairs, peanut allergy exposure)..."
              className="min-h-[42px] flex-1 rounded-xl border border-slate-300 px-3 text-xs text-slate-900 focus:border-slate-600 focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Log</span>
            </button>
          </form>

          {activeTimeline.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center text-xs text-slate-600">
              Timeline entries appear automatically as you tap emergency actions, steps, or quick-log buttons.
            </div>
          ) : (
            <ol className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {activeTimeline.map((ev) => (
                <li key={ev.id} className="flex items-start gap-3 px-4 py-3 text-xs">
                  <div className="shrink-0 font-mono text-[11px] text-slate-500 tabular-nums">
                    <p className="font-semibold text-slate-800">
                      {new Date(ev.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </p>
                    <p className="inline-flex items-center gap-0.5 text-slate-400">
                      <Clock className="h-2.5 w-2.5" />
                      {formatElapsed(ev.elapsedSeconds)}
                    </p>
                  </div>
                  <div className="min-w-0">
                    <span className="font-semibold uppercase tracking-wide text-[10px] text-slate-500">
                      {ev.category}
                    </span>
                    <p className="mt-0.5 text-sm leading-snug text-slate-900">{ev.message}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">Post-Incident Checklist</h2>
              <p className="text-xs text-slate-500">Aftercare &amp; responder handoff readiness</p>
            </div>
            <span className="font-mono text-xs font-bold text-emerald-700 tabular-nums">
              {completedCount}/{POST_INCIDENT_ITEMS.length}
            </span>
          </div>

          <div className="space-y-2">
            {POST_INCIDENT_ITEMS.map((item) => {
              const entry = postChecklist[item.id];
              const checked = Boolean(entry?.checked);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onToggleChecklist(item.id)}
                  className={`flex w-full items-start gap-3 rounded-xl border p-3 text-start transition-colors ${
                    checked
                      ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                      : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                      checked
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {checked && <Check className="h-3.5 w-3.5" />}
                  </span>
                  <div className="min-w-0">
                    <p className={`text-xs font-bold ${checked ? 'line-through opacity-80' : ''}`}>
                      {item.title}
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">
                      {item.detail}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Saved Dispatch Packets History */}
      <div className="space-y-4 border-t border-slate-200 pt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-slate-900">Saved Dispatch Packets ({logs.length})</h2>
          {logs.length > 0 && (
            <button
              type="button"
              onClick={onClearLogs}
              className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-red-700 print:hidden"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear Device Log</span>
            </button>
          )}
        </div>

        {logs.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
              <FileText className="h-5 w-5" />
            </div>
            <h3 className="mt-3 text-base font-semibold text-slate-900">No dispatch packets yet</h3>
            <p className="mt-1 max-w-md text-xs text-slate-600">
              When you signal the nearest hospital or prepare a handoff packet, a full snapshot is saved locally here.
            </p>
            <button
              type="button"
              onClick={onStartNewIncident}
              className="mt-5 min-h-[42px] rounded-xl bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 print:hidden"
            >
              Open Triage Workspace
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {logs.map((packet) => (
              <article
                key={packet.id}
                className="rounded-2xl border border-slate-200 bg-white p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-slate-800">{packet.id}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-semibold capitalize ${
                          packet.severity === 'critical'
                            ? 'text-red-700'
                            : packet.severity === 'urgent'
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {packet.severity}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {new Date(packet.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <h3 className="mt-1 text-base font-bold text-slate-900">
                      {packet.emergencyType}
                    </h3>
                  </div>

                  <div className="flex items-center gap-2 print:hidden">
                    <button
                      type="button"
                      onClick={() => void handleCopyPacket(packet)}
                      className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {copiedId === packet.id ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{copiedId === packet.id ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleDownloadText(
                          `aegis-aid-incident-${packet.id}.txt`,
                          packet.shareableText
                        )
                      }
                      className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Export</span>
                    </button>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-4 text-sm md:grid-cols-3">
                  <div>
                    <p className="text-xs font-semibold text-slate-500">Coordinates &amp; Address</p>
                    <p className="mt-1 text-slate-800">{packet.location.address}</p>
                    <p className="font-mono text-xs text-slate-500 tabular-nums">
                      {packet.location.lat.toFixed(5)}, {packet.location.lng.toFixed(5)}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-slate-500">Nearest Hospital</p>
                    <p className="mt-1 text-slate-800">
                      {packet.targetHospital?.name || 'Not selected'}
                    </p>
                    {packet.targetHospital?.address && (
                      <p className="text-xs text-slate-500">{packet.targetHospital.address}</p>
                    )}
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-slate-500">Patient Summary</p>
                    <p className="mt-1 text-slate-800 leading-relaxed">{packet.patientSummary}</p>
                  </div>
                </div>

                {packet.completedSteps.length > 0 && (
                  <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-600">
                    <span className="font-semibold text-slate-800">Completed steps: </span>
                    {packet.completedSteps.join(' · ')}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

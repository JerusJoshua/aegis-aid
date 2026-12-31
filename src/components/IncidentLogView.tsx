import { useState } from 'react';
import { Trash2, Copy, Check, Download, FileText } from 'lucide-react';
import type { DispatchPacket } from '../types/emergency';

interface IncidentLogViewProps {
  logs: DispatchPacket[];
  onClearLogs: () => void;
  onStartNewIncident: () => void;
}

export function IncidentLogView({ logs, onClearLogs, onStartNewIncident }: IncidentLogViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = async (packet: DispatchPacket) => {
    try {
      await navigator.clipboard.writeText(packet.shareableText);
      setCopiedId(packet.id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDownload = (packet: DispatchPacket) => {
    const blob = new Blob([packet.shareableText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aegis-aid-incident-${packet.id}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Incident &amp; Dispatch Log
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Stored locally on this device so arriving paramedics have exact timelines and actions taken.
          </p>
        </div>

        {logs.length > 0 && (
          <button
            type="button"
            onClick={onClearLogs}
            className="flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-red-700"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear Device Log</span>
          </button>
        )}
      </div>

      {logs.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
            <FileText className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-slate-900">No alerts recorded yet</h2>
          <p className="mt-1 max-w-md text-sm text-slate-600">
            When you signal the nearest hospital or generate a paramedic handoff packet, a timestamped copy is saved here for quick reference.
          </p>
          <button
            type="button"
            onClick={onStartNewIncident}
            className="mt-6 min-h-[44px] rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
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
                  <h2 className="mt-1 text-lg font-bold text-slate-900">{packet.emergencyType}</h2>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopy(packet)}
                    className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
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
                    onClick={() => handleDownload(packet)}
                    className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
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
  );
}

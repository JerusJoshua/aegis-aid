import { useState } from 'react';
import {
  X,
  PhoneCall,
  Copy,
  Check,
  MessageSquare,
  Download,
  AlertCircle,
  MapPin,
  Building2,
} from 'lucide-react';
import type { DispatchPacket } from '../types/emergency';

interface DispatchModalProps {
  packet: DispatchPacket;
  onClose: () => void;
}

export function DispatchModal({ packet, onClose }: DispatchModalProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(packet.shareableText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback ignored in restricted clipboard contexts
    }
  };

  const handleDownload = () => {
    const blob = new Blob([packet.shareableText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aegis-aid-handoff-${packet.id}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const smsHref = `sms:?body=${encodeURIComponent(packet.shareableText)}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dispatch-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 p-5">
          <div>
            <p className="font-mono text-xs font-medium text-emerald-700">
              Packet ready · {packet.id}
            </p>
            <h2 id="dispatch-modal-title" className="mt-0.5 text-xl font-bold text-slate-900">
              Emergency Hospital Signal Prepared
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Close dispatch panel"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-950">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <span>{packet.channelNote}</span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <a
              href="tel:911"
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-red-700"
            >
              <PhoneCall className="h-4 w-4" />
              <span>Call 911 / EMS Now</span>
            </a>

            {packet.targetHospital?.phone ? (
              <a
                href={`tel:${packet.targetHospital.phone.replace(/[^\d+]/g, '')}`}
                className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800"
              >
                <Building2 className="h-4 w-4" />
                <span className="truncate">Call {packet.targetHospital.phone}</span>
              </a>
            ) : (
              <a
                href={smsHref}
                className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800"
              >
                <MessageSquare className="h-4 w-4" />
                <span>Send via SMS</span>
              </a>
            )}
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
            <div className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
              <div>
                <span className="font-semibold text-slate-900">Location:</span>{' '}
                <span>{packet.location.address}</span>
                <span className="block font-mono text-[11px] text-slate-500 tabular-nums">
                  {packet.location.lat.toFixed(6)}, {packet.location.lng.toFixed(6)}
                  {packet.location.accuracyMeters ? ` (±${Math.round(packet.location.accuracyMeters)}m)` : ''}
                </span>
              </div>
            </div>
            {packet.targetHospital && (
              <div className="flex items-start gap-2 border-t border-slate-200 pt-2">
                <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                <div>
                  <span className="font-semibold text-slate-900">Nearest Hospital:</span>{' '}
                  <span>{packet.targetHospital.name}</span>
                  <span className="block text-[11px] text-slate-500">
                    {packet.targetHospital.address}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div>
            <p className="mb-1.5 text-xs font-semibold text-slate-700">Paramedic Handoff Summary</p>
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-900 p-3.5 font-mono text-[11px] leading-relaxed text-slate-100">
              {packet.shareableText}
            </pre>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copied Summary' : 'Copy Text'}</span>
              </button>
              <a
                href={smsHref}
                className="flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Share SMS</span>
              </a>
              <button
                type="button"
                onClick={handleDownload}
                className="flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download Report</span>
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] rounded-lg px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              Return to Steps
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

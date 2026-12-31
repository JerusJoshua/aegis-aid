import { useState } from 'react';
import { HeartPulse, ShieldAlert, Bone, Syringe } from 'lucide-react';
import type { EmergencyProtocol } from '../types/emergency';

interface ProtocolDiagramProps {
  protocol: EmergencyProtocol;
  className?: string;
}

export function ProtocolDiagram({ protocol, className = '' }: ProtocolDiagramProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (protocol.illustrationUrl && !imgFailed) {
    return (
      <div className={`relative overflow-hidden bg-slate-100 ${className}`}>
        <img
          src={protocol.illustrationUrl}
          alt={`Clinical illustration for ${protocol.title}`}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover object-center"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative flex items-center justify-center overflow-hidden bg-slate-100 ${className}`}
      aria-label={`Diagram for ${protocol.title}`}
    >
      {protocol.diagramType === 'recovery' && <RecoveryPositionSvg />}
      {protocol.diagramType === 'trauma' && <RoadTraumaSvg />}
      {protocol.diagramType === 'fracture' && <FractureSvg />}
      {protocol.diagramType === 'anaphylaxis' && <AnaphylaxisSvg />}
      {!protocol.diagramType && (
        <div className="flex flex-col items-center gap-2 p-6 text-center text-slate-600">
          {protocol.severity === 'critical' ? (
            <HeartPulse className="h-10 w-10 text-red-600" />
          ) : (
            <ShieldAlert className="h-10 w-10 text-amber-600" />
          )}
          <span className="text-sm font-semibold text-slate-800">{protocol.shortTitle}</span>
        </div>
      )}
    </div>
  );
}

function RecoveryPositionSvg() {
  return (
    <svg viewBox="0 0 400 260" className="h-full w-full p-4" role="img" aria-label="Lateral recovery position diagram">
      <rect width="400" height="260" fill="#F1F5F9" rx="12" />
      <line x1="28" y1="204" x2="372" y2="204" stroke="#CBD5E1" strokeWidth="3" strokeLinecap="round" />
      {/* Person lying on their side, stable bent top knee, tilted airway */}
      <g fill="none" stroke="#1E293B" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
        {/* Lower leg extended */}
        <path d="M210 165 L288 186 L338 192" stroke="#475569" strokeWidth="14" />
        {/* Torso side view */}
        <path d="M126 146 Q172 132 216 156 Q216 184 198 188 Q154 194 122 178 Z" fill="#CBD5E1" stroke="#334155" strokeWidth="3" />
        {/* Head tilted slightly back */}
        <circle cx="96" cy="150" r="24" fill="#E2E8F0" stroke="#334155" strokeWidth="3" />
        {/* Lower arm supporting */}
        <path d="M122 180 L88 192 L64 176" stroke="#475569" strokeWidth="10" />
        {/* Upper arm across with hand under cheek */}
        <path d="M142 146 L116 172 L96 170" stroke="#0F172A" strokeWidth="10" />
        {/* Bent top knee stabilizing forward */}
        <path d="M204 162 L236 122 L286 190" stroke="#059669" strokeWidth="14" />
        {/* Airway arrow indicator */}
        <path d="M72 138 Q56 138 48 148" stroke="#059669" strokeWidth="3" strokeDasharray="4 4" />
        <polygon points="46,151 48,141 55,146" fill="#059669" stroke="none" />
      </g>
      {/* Clean clinical callout labels */}
      <text x="58" y="106" fill="#059669" fontSize="11" fontWeight="600" fontFamily="DM Sans, sans-serif">Airway open</text>
      <text x="206" y="96" fill="#0F172A" fontSize="11" fontWeight="600" fontFamily="DM Sans, sans-serif">Top knee bent forward</text>
      <text x="206" y="110" fill="#64748B" fontSize="10" fontFamily="DM Sans, sans-serif">Prevents rolling forward</text>
      <text x="28" y="232" fill="#475569" fontSize="11" fontWeight="500" fontFamily="DM Sans, sans-serif">Use only when breathing normally &amp; no spinal injury suspected</text>
    </svg>
  );
}

function RoadTraumaSvg() {
  return (
    <svg viewBox="0 0 400 260" className="h-full w-full p-4" role="img" aria-label="Road accident scene safety and spine protection diagram">
      <rect width="400" height="260" fill="#F1F5F9" rx="12" />
      {/* Hazard perimeter ring */}
      <circle cx="200" cy="130" r="88" fill="#FEE2E2" fillOpacity="0.6" stroke="#DC2626" strokeWidth="2" strokeDasharray="8 6" />
      <circle cx="200" cy="130" r="52" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="2" />
      {/* Car silhouette */}
      <rect x="166" y="108" width="68" height="36" rx="8" fill="#334155" />
      <rect x="178" y="114" width="44" height="16" rx="4" fill="#94A3B8" />
      <circle cx="180" cy="146" r="7" fill="#0F172A" />
      <circle cx="220" cy="146" r="7" fill="#0F172A" />
      {/* Hazard triangle */}
      <polygon points="86,120 68,154 104,154" fill="#F59E0B" stroke="#B45309" strokeWidth="2.5" strokeLinejoin="round" />
      <line x1="86" y1="132" x2="86" y2="144" stroke="#78350F" strokeWidth="3" strokeLinecap="round" />
      <circle cx="86" cy="149" r="1.8" fill="#78350F" />
      {/* Spine alignment symbol */}
      <g transform="translate(300, 96)">
        <circle cx="16" cy="8" r="7" fill="#059669" />
        <line x1="16" y1="18" x2="16" y2="62" stroke="#059669" strokeWidth="5" strokeLinecap="round" />
        <line x1="6" y1="28" x2="26" y2="28" stroke="#059669" strokeWidth="3" strokeLinecap="round" />
        <line x1="8" y1="42" x2="24" y2="42" stroke="#059669" strokeWidth="3" strokeLinecap="round" />
      </g>
      <text x="50" y="176" fill="#92400E" fontSize="11" fontWeight="600" fontFamily="DM Sans, sans-serif">Hazard perimeter</text>
      <text x="278" y="178" fill="#065F46" fontSize="11" fontWeight="600" fontFamily="DM Sans, sans-serif">Stabilize spine</text>
      <text x="116" y="232" fill="#475569" fontSize="11" fontWeight="500" fontFamily="DM Sans, sans-serif">1. Secure road · 2. Share GPS · 3. Don&apos;t move unless danger</text>
    </svg>
  );
}

function FractureSvg() {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-4 bg-slate-100 p-6 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-50 border border-amber-200">
        <Bone className="h-8 w-8 text-amber-700" />
      </div>
      <div className="max-w-xs space-y-1">
        <p className="text-sm font-semibold text-slate-900">Immobilize in the exact position found</p>
        <p className="text-xs text-slate-600 leading-relaxed">
          Pad above and below the fracture using soft jackets or splints. Never straighten a bent limb.
        </p>
      </div>
    </div>
  );
}

function AnaphylaxisSvg() {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-4 bg-slate-100 p-6 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-red-50 border border-red-200">
        <Syringe className="h-8 w-8 text-red-600" />
      </div>
      <div className="max-w-xs space-y-1">
        <p className="text-sm font-semibold text-slate-900">Outer mid-thigh epinephrine injection</p>
        <p className="text-xs text-slate-600 leading-relaxed">
          Press firmly until click, hold 3–10 seconds per device instructions, and call 911 immediately.
        </p>
      </div>
    </div>
  );
}

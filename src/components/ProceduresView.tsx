import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { EMERGENCY_PROTOCOLS } from '../data/protocols';
import type { EmergencyCategoryId } from '../types/emergency';
import { ProtocolDiagram } from './ProtocolDiagram';

interface ProceduresViewProps {
  activeProtocolId: EmergencyCategoryId;
  onSelectProtocol: (id: EmergencyCategoryId) => void;
}

export function ProceduresView({ activeProtocolId, onSelectProtocol }: ProceduresViewProps) {
  const [filter, setFilter] = useState<'all' | 'critical' | 'urgent'>('all');

  const visible = EMERGENCY_PROTOCOLS.filter((p) =>
    filter === 'all' ? true : p.severity === filter
  );

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="max-w-2xl space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Emergency First-Aid Procedures
          </h1>
          <p className="text-sm leading-relaxed text-slate-600">
            Offline-ready step-by-step clinical guides designed for immediate action while waiting for paramedics.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          {(['all', 'critical', 'urgent'] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`min-h-[38px] whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-semibold capitalize transition-colors ${
                filter === key
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {key === 'all' ? 'All Guides' : key}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
        {visible.map((protocol) => {
          const isCurrent = protocol.id === activeProtocolId;
          return (
            <article
              key={protocol.id}
              className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white transition-colors hover:border-slate-300"
            >
              <ProtocolDiagram protocol={protocol} className="aspect-[4/3] w-full border-b border-slate-100" />
              <div className="flex flex-1 flex-col p-5">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span
                    className={`font-semibold ${
                      protocol.severity === 'critical' ? 'text-red-700' : 'text-amber-700'
                    }`}
                  >
                    {protocol.severity === 'critical' ? 'Critical' : 'Urgent'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{protocol.estimatedPrepLabel}</span>
                </div>

                <h2 className="mt-2 text-lg font-bold text-slate-900">{protocol.title}</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{protocol.summary}</p>

                <div className="mt-auto pt-5">
                  <button
                    type="button"
                    onClick={() => onSelectProtocol(protocol.id)}
                    className={`flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors ${
                      isCurrent
                        ? 'bg-slate-900 text-white hover:bg-slate-800'
                        : 'border border-slate-200 bg-slate-50 text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    <span>{isCurrent ? 'Resume Active Guide' : 'Start Guided Steps'}</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

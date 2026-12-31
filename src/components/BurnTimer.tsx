import { useEffect, useState } from 'react';
import { Timer, Play, Pause, RotateCcw } from 'lucide-react';

interface BurnTimerProps {
  initialSeconds?: number;
}

export function BurnTimer({ initialSeconds = 1200 }: BurnTimerProps) {
  const [secondsLeft, setSecondsLeft] = useState(initialSeconds);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running || secondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, secondsLeft]);

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const pct = Math.min(100, Math.round(((initialSeconds - secondsLeft) / initialSeconds) * 100));

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white border border-slate-200 text-slate-800">
            <Timer className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900">Cool Running Water Timer</p>
            <p className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
              {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
              <span className="ml-2 font-sans text-xs font-normal text-slate-500">
                {secondsLeft === 0 ? '20 min complete' : `${pct}% elapsed`}
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setRunning(false);
              setSecondsLeft(initialSeconds);
            }}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
            aria-label="Reset cooling timer"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setRunning((r) => !r)}
            className="flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            {running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            <span>{running ? 'Pause' : 'Start 20m Timer'}</span>
          </button>
        </div>
      </div>

      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
        <div
          className="h-full bg-slate-900 transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, Play, Square, RotateCcw } from 'lucide-react';
import { CprCameraCoach } from './CprCameraCoach';

interface CprMetronomeProps {
  bcp47?: string;
  onLogEvent?: (message: string) => void;
}

export function CprMetronome({ bcp47 = 'en-US', onLogEvent }: CprMetronomeProps) {
  const [running, setRunning] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [beats, setBeats] = useState(0);
  const [pulseActive, setPulseActive] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const soundRef = useRef(soundEnabled);
  const onLogRef = useRef(onLogEvent);

  useEffect(() => {
    soundRef.current = soundEnabled;
    onLogRef.current = onLogEvent;
  }, [soundEnabled, onLogEvent]);

  useEffect(() => {
    if (!running) {
      setPulseActive(false);
      return;
    }

    const BPM = 110;
    const intervalMs = Math.round(60000 / BPM);

    const playTick = () => {
      setBeats((b) => b + 1);
      setPulseActive(true);
      window.setTimeout(() => setPulseActive(false), 140);

      if (!soundRef.current) return;
      try {
        if (!audioCtxRef.current) {
          const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          if (!AudioCtx) return;
          audioCtxRef.current = new AudioCtx();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === 'suspended') {
          void ctx.resume();
        }
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.18, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.09);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.1);
      } catch {
        // Audio playback unavailable in restricted environment
      }
    };

    playTick();
    const timer = window.setInterval(playTick, intervalMs);
    return () => window.clearInterval(timer);
  }, [running]);

  useEffect(() => {
    return () => {
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, []);

  const cycleCount = beats % 30;

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-red-200 bg-red-50/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-12 w-12 items-center justify-center rounded-full border-2 transition-transform duration-150 ${
                pulseActive
                  ? 'scale-110 border-red-700 bg-red-600 text-white'
                  : 'scale-100 border-red-300 bg-white text-red-700'
              }`}
              aria-hidden="true"
            >
              <span className="font-mono text-sm font-semibold tabular-nums">110</span>
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900">CPR Compression Metronome</p>
              <p className="text-xs text-slate-600 tabular-nums">
                110 BPM target · {beats} compressions ({cycleCount}/30 cycle)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSoundEnabled((s) => !s)}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50"
              aria-label={soundEnabled ? 'Mute metronome sound' : 'Unmute metronome sound'}
            >
              {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => {
                setRunning(false);
                setBeats(0);
              }}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50"
              aria-label="Reset compression counter"
            >
              <RotateCcw className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setRunning((r) => {
                  const next = !r;
                  onLogRef.current?.(next ? 'Started 110 BPM CPR metronome' : 'Paused CPR metronome');
                  return next;
                });
              }}
              className={`flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                running
                  ? 'bg-slate-900 text-white hover:bg-slate-800'
                  : 'bg-red-600 text-white hover:bg-red-700'
              }`}
            >
              {running ? <Square className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              <span>{running ? 'Stop Rhythm' : 'Start 110 BPM'}</span>
            </button>
          </div>
        </div>
      </div>

      <CprCameraCoach
        bcp47={bcp47}
        onTwoMinuteSwitch={(cycle) =>
          onLogRef.current?.(`CPR 2-minute switch alert (cycle ${cycle})`)
        }
      />
    </div>
  );
}


import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, AlertTriangle, RotateCcw, RefreshCw } from 'lucide-react';

interface CprCameraCoachProps {
  bcp47: string;
  onCompressionDetected?: (totalCount: number) => void;
  onTwoMinuteSwitch?: (cycleNumber: number) => void;
}

type FeedbackState = 'idle' | 'calibrating' | 'good' | 'too_slow' | 'too_fast' | 'low_light';

export function CprCameraCoach({
  bcp47,
  onCompressionDetected,
  onTwoMinuteSwitch,
}: CprCameraCoachProps) {
  const [active, setActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [estimatedBpm, setEstimatedBpm] = useState<number>(0);
  const [amplitudePct, setAmplitudePct] = useState<number>(0);
  const [compressionCount, setCompressionCount] = useState<number>(0);
  const [sessionSeconds, setSessionSeconds] = useState<number>(0);
  const [feedback, setFeedback] = useState<FeedbackState>('idle');
  const [switchBanner, setSwitchBanner] = useState<number | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  // Motion-tracking refs (100% on-device, zero upload)
  const prevFrameRef = useRef<Uint8ClampedArray | null>(null);
  const smoothedDeltaRef = useRef<number>(0);
  const peakTimesRef = useRef<number[]>([]);
  const lastPeakAtRef = useRef<number>(0);
  const risingRef = useRef<boolean>(false);
  const prevSmoothedRef = useRef<number>(0);
  const countRef = useRef<number>(0);
  const lastSwitchCycleRef = useRef<number>(0);
  const onCompressionRef = useRef(onCompressionDetected);
  const onSwitchRef = useRef(onTwoMinuteSwitch);

  useEffect(() => {
    onCompressionRef.current = onCompressionDetected;
    onSwitchRef.current = onTwoMinuteSwitch;
  });

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    prevFrameRef.current = null;
    setActive(false);
    setFeedback('idle');
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  // 2-minute rescuer switch timer
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => {
      setSessionSeconds((prev) => {
        const next = prev + 1;
        if (next > 0 && next % 120 === 0) {
          const cycle = Math.floor(next / 120);
          if (cycle > lastSwitchCycleRef.current) {
            lastSwitchCycleRef.current = cycle;
            setSwitchBanner(cycle);
            onSwitchRef.current?.(cycle);
            if ('speechSynthesis' in window) {
              const u = new SpeechSynthesisUtterance(
                'Two minutes complete. Switch rescuers now if someone else is available.'
              );
              u.lang = bcp47;
              u.rate = 0.96;
              window.speechSynthesis.speak(u);
            }
          }
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [active, bcp47]);

  const startAnalysisLoop = useCallback(() => {
    const analyze = () => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.readyState < 2) {
        rafRef.current = requestAnimationFrame(analyze);
        return;
      }

      const w = 64;
      const h = 48;
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, w, h);
      // Sample center 60% compression target region
      const img = ctx.getImageData(12, 10, 40, 28);
      const data = img.data;

      let lumaSum = 0;
      let pixelCount = 0;
      let motionSum = 0;
      const prev = prevFrameRef.current;

      for (let i = 0; i < data.length; i += 4) {
        const luma = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
        lumaSum += luma;
        if (prev) {
          motionSum += Math.abs(luma - prev[pixelCount]);
        }
        pixelCount += 1;
      }

      const currLuma = new Uint8ClampedArray(pixelCount);
      let idx = 0;
      for (let i = 0; i < data.length; i += 4) {
        currLuma[idx++] = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
      }
      prevFrameRef.current = currLuma;

      const avgBrightness = lumaSum / pixelCount;
      if (avgBrightness < 26) {
        setFeedback('low_light');
        setAmplitudePct(0);
        rafRef.current = requestAnimationFrame(analyze);
        return;
      }

      const rawMotion = prev ? motionSum / pixelCount : 0;
      const smoothed = smoothedDeltaRef.current * 0.55 + rawMotion * 0.45;
      smoothedDeltaRef.current = smoothed;

      const scaledAmp = Math.min(100, Math.round((smoothed / 18) * 100));
      setAmplitudePct(scaledAmp);

      // Peak detection for rhythmic chest/shoulder bounce (350ms–1100ms debounce)
      const now = performance.now();
      const threshold = 4.2;
      const isRising = smoothed > prevSmoothedRef.current;
      if (
        risingRef.current &&
        !isRising &&
        prevSmoothedRef.current >= threshold &&
        now - lastPeakAtRef.current > 360
      ) {
        lastPeakAtRef.current = now;
        countRef.current += 1;
        setCompressionCount(countRef.current);
        onCompressionRef.current?.(countRef.current);

        peakTimesRef.current.push(now);
        // Keep last 6 seconds of peaks
        peakTimesRef.current = peakTimesRef.current.filter((t) => now - t <= 6000);
        if (peakTimesRef.current.length >= 3) {
          const spanMs =
            peakTimesRef.current[peakTimesRef.current.length - 1] - peakTimesRef.current[0];
          const intervals = peakTimesRef.current.length - 1;
          if (spanMs > 0) {
            const bpm = Math.round((intervals / spanMs) * 60000);
            setEstimatedBpm(bpm);
            if (bpm < 96) setFeedback('too_slow');
            else if (bpm > 124) setFeedback('too_fast');
            else setFeedback('good');
          }
        } else {
          setFeedback('calibrating');
        }
      } else if (now - lastPeakAtRef.current > 2400 && peakTimesRef.current.length > 0) {
        peakTimesRef.current = [];
        setEstimatedBpm(0);
        setFeedback('calibrating');
      }

      risingRef.current = isRising;
      prevSmoothedRef.current = smoothed;

      rafRef.current = requestAnimationFrame(analyze);
    };

    rafRef.current = requestAnimationFrame(analyze);
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user' = facingMode) => {
      stopCamera();
      setError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Camera is not supported in this browser. Use the 110 BPM audio metronome above.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: mode }, width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        streamRef.current = stream;
        setActive(true);
        setFeedback('calibrating');
        // Wait briefly for video element to mount
        window.setTimeout(() => {
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            void videoRef.current.play().catch(() => {});
            startAnalysisLoop();
          }
        }, 60);
      } catch {
        setError(
          'Camera permission denied or unavailable. Keep using the 110 BPM audio metronome above—it works without the camera.'
        );
      }
    },
    [facingMode, stopCamera, startAnalysisLoop]
  );

  const handleFlip = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    if (active) {
      void startCamera(next);
    }
  };

  const handleReset = () => {
    countRef.current = 0;
    lastSwitchCycleRef.current = 0;
    peakTimesRef.current = [];
    setCompressionCount(0);
    setEstimatedBpm(0);
    setSessionSeconds(0);
    setSwitchBanner(null);
    setAmplitudePct(0);
  };

  const feedbackMeta: Record<FeedbackState, { label: string; color: string; bg: string }> = {
    idle: { label: 'Ready', color: 'text-slate-600', bg: 'bg-slate-100' },
    calibrating: {
      label: 'Detecting rhythm — push steady',
      color: 'text-slate-700',
      bg: 'bg-slate-100',
    },
    good: {
      label: 'Good rhythm (100–120 BPM)',
      color: 'text-emerald-800',
      bg: 'bg-emerald-100',
    },
    too_slow: {
      label: 'Push faster (aim 100–120 BPM)',
      color: 'text-amber-900',
      bg: 'bg-amber-100',
    },
    too_fast: {
      label: 'Ease slightly (too fast)',
      color: 'text-amber-900',
      bg: 'bg-amber-100',
    },
    low_light: {
      label: 'Low light — brighten room or use audio metronome',
      color: 'text-amber-900',
      bg: 'bg-amber-100',
    },
  };

  const meta = feedbackMeta[feedback];
  const mins = String(Math.floor(sessionSeconds / 60)).padStart(2, '0');
  const secs = String(sessionSeconds % 60).padStart(2, '0');

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-900">Camera CPR Rhythm Coach</p>
          <p className="text-xs text-slate-600">
            Runs 100% locally on your device — works offline with zero video uploaded.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {active && (
            <>
              <button
                type="button"
                onClick={handleFlip}
                aria-label="Switch camera"
                className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleReset}
                aria-label="Reset camera coach counter"
                className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => (active ? stopCamera() : void startCamera())}
            className={`inline-flex min-h-[42px] items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors ${
              active
                ? 'bg-slate-900 text-white hover:bg-slate-800'
                : 'border border-slate-200 bg-slate-50 text-slate-900 hover:bg-slate-100'
            }`}
          >
            {active ? <CameraOff className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
            <span>{active ? 'Stop Camera Coach' : 'Enable Camera Coach'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <span>{error}</span>
        </div>
      )}

      {active && (
        <div className="space-y-3">
          {switchBanner !== null && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-900">
              <span>2-minute mark reached (cycle {switchBanner}) — switch rescuers if possible.</span>
              <button
                type="button"
                onClick={() => setSwitchBanner(null)}
                className="underline"
              >
                Dismiss
              </button>
            </div>
          )}

          <div className="relative overflow-hidden rounded-xl bg-slate-950 aspect-[16/10] sm:aspect-[16/9]">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="h-full w-full object-cover opacity-85"
            />
            <canvas ref={canvasRef} className="hidden" />

            {/* Alignment reticle */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="flex h-36 w-52 flex-col items-center justify-center rounded-2xl border-2 border-dashed border-white/75 bg-white/5">
                <span className="rounded-md bg-slate-950/70 px-2 py-0.5 text-[11px] font-semibold text-white">
                  Frame hands &amp; shoulders
                </span>
              </div>
            </div>

            <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 rounded-lg bg-slate-950/75 px-3 py-1.5 text-xs text-white backdrop-blur-xs">
              <span className="font-semibold">{meta.label}</span>
              <span className="font-mono tabular-nums">
                {mins}:{secs}
              </span>
            </div>
          </div>

          {/* Metrics & Relative Depth Indicator */}
          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
              <p className="text-[11px] text-slate-500">Cadence</p>
              <p className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                {estimatedBpm || '—'}
              </p>
              <p className="text-[10px] text-slate-500">target 100–120</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
              <p className="text-[11px] text-slate-500">Detected</p>
              <p className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                {compressionCount}
              </p>
              <p className="text-[10px] text-slate-500">{compressionCount % 30}/30 cycle</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
              <p className="text-[11px] text-slate-500">Motion Cue</p>
              <div className="mx-auto mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className={`h-full transition-all duration-100 ${
                    feedback === 'good'
                      ? 'bg-emerald-600'
                      : feedback === 'too_slow' || feedback === 'too_fast'
                      ? 'bg-amber-500'
                      : 'bg-slate-600'
                  }`}
                  style={{ width: `${Math.max(6, amplitudePct)}%` }}
                />
              </div>
              <p className="mt-1 text-[10px] text-slate-500">relative bounce</p>
            </div>
          </div>

          <p className="text-[11px] leading-relaxed text-slate-500">
            Note: Standard phone cameras measure compression rhythm and bounce consistency reliably; exact depth (5–6 cm / 2–2.4 in for adults) is an estimate—press hard and let the chest fully recoil between beats.
          </p>
        </div>
      )}
    </div>
  );
}

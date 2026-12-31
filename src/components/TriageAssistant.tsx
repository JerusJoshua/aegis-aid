import { useRef, useState } from 'react';
import {
  Camera,
  Send,
  AlertTriangle,
  PhoneCall,
  Loader2,
  X,
  Stethoscope,
  CheckCircle2,
} from 'lucide-react';
import type {
  ChatMessage,
  EmergencyCategoryId,
  TriageStepAssessment,
  UserLocation,
} from '../types/emergency';

interface TriageAssistantProps {
  activeProtocolId: EmergencyCategoryId;
  activeProtocolTitle: string;
  currentStepTitle: string;
  completedStepTitles: string[];
  location: UserLocation | null;
  assessment: TriageStepAssessment | null;
  onAssessmentComplete: (assessment: TriageStepAssessment) => void;
  messages: ChatMessage[];
  onAddMessage: (msg: ChatMessage) => void;
}

export function TriageAssistant({
  activeProtocolId,
  activeProtocolTitle,
  currentStepTitle,
  completedStepTitles,
  location,
  assessment,
  onAssessmentComplete,
  messages,
  onAddMessage,
}: TriageAssistantProps) {
  const [input, setInput] = useState('');
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoBase64, setPhotoBase64] = useState<string | null>(null);
  const [photoMime, setPhotoMime] = useState<string>('image/jpeg');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file (JPG, PNG, or WebP).');
      return;
    }
    setPhotoMime(file.type);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      setPhotoPreview(dataUrl);
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      setPhotoBase64(base64);
      setError(null);
    };
    reader.readAsDataURL(file);
  };

  const clearPhoto = () => {
    setPhotoPreview(null);
    setPhotoBase64(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const runAssessment = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed && !photoBase64) return;

    setLoading(true);
    setError(null);

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed || 'Attached photo for immediate injury assessment.',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      imagePreview: photoPreview ?? undefined,
    };
    onAddMessage(userMsg);

    const currentBase64 = photoBase64;
    const currentMime = photoMime;
    setInput('');
    clearPhoto();

    try {
      // First message or photo triggers full structured triage assessment; follow-ups use quick chat
      if (!assessment || currentBase64) {
        const res = await fetch('/api/triage/assess', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            description: trimmed,
            activeProtocolId,
            completedSteps: completedStepTitles,
            location: location
              ? { lat: location.lat, lng: location.lng, address: location.address }
              : undefined,
            imageBase64: currentBase64 ?? undefined,
            imageMimeType: currentBase64 ? currentMime : undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'Unable to run AI triage.');
        }

        const result = data as TriageStepAssessment;
        onAssessmentComplete(result);
        onAddMessage({
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: `${result.headline} — ${result.immediateAction}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        });
      } else {
        const nextHistory = [
          ...messages.map((m) => ({ role: m.role, content: m.content })),
          { role: 'user', content: trimmed },
        ];
        const res = await fetch('/api/triage/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: nextHistory,
            activeProtocolTitle,
            currentStepTitle,
            locationSummary: location?.address || (location ? `${location.lat.toFixed(4)}, ${location.lng.toFixed(4)}` : 'Unknown'),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'Unable to reach AI doctor assistant.');
        }
        onAddMessage({
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: data.reply,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        });
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to reach AI triage. Continue the offline procedure and call 911 immediately.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runAssessment(input);
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white">
            <Stethoscope className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900">AI Emergency Doctor Guide</h3>
            <p className="text-xs text-slate-500">
              Describe symptoms or attach a photo for real-time adapted steps
            </p>
          </div>
        </div>
        {assessment && (
          <span
            className={`text-xs font-semibold ${
              assessment.severity === 'critical'
                ? 'text-red-700'
                : assessment.severity === 'urgent'
                ? 'text-amber-700'
                : 'text-emerald-700'
            }`}
          >
            {assessment.severity === 'critical'
              ? 'Critical Priority'
              : assessment.severity === 'urgent'
              ? 'Urgent Priority'
              : 'Moderate Priority'}
          </span>
        )}
      </div>

      <div className="space-y-4 p-5">
        {assessment && (
          <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-900">{assessment.headline}</p>
                <p className="text-sm text-slate-700 leading-relaxed">{assessment.immediateAction}</p>
              </div>
              {assessment.callEmergencyNow && (
                <a
                  href="tel:911"
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-700"
                >
                  <PhoneCall className="h-3.5 w-3.5" />
                  <span>Call 911 Now</span>
                </a>
              )}
            </div>

            {assessment.adaptedSteps.length > 0 && (
              <div className="space-y-2 border-t border-slate-200 pt-3">
                <p className="text-xs font-semibold text-slate-700">Adapted Steps for This Scene</p>
                <ol className="space-y-2">
                  {assessment.adaptedSteps.map((step, idx) => (
                    <li key={idx} className="text-sm text-slate-800">
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {idx + 1}. {step.title}:
                      </span>{' '}
                      <span className="text-slate-700">{step.instruction}</span>
                      {step.warning && (
                        <span className="mt-0.5 block text-xs font-medium text-amber-800">
                          Caution: {step.warning}
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {assessment.doNotDo.length > 0 && (
              <div className="border-t border-slate-200 pt-3">
                <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-red-700">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>Do Not Do</span>
                </p>
                <ul className="list-disc space-y-1 pl-5 text-xs text-slate-700">
                  {assessment.doNotDo.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {assessment.questionsForRescuer.length > 0 && (
              <div className="border-t border-slate-200 pt-3">
                <p className="mb-2 text-xs font-semibold text-slate-700">Quick Status Updates</p>
                <div className="flex flex-wrap gap-2">
                  {assessment.questionsForRescuer.map((q, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setInput(q)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-start gap-2 border-t border-slate-200 pt-3 text-xs text-slate-600">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>
                <strong className="text-slate-800">Added to hospital handoff:</strong>{' '}
                {assessment.summaryForMedics}
              </span>
            </div>
          </div>
        )}

        {messages.length > 0 && (
          <div className="max-h-60 space-y-3 overflow-y-auto pr-1">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                    msg.role === 'user'
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-800'
                  }`}
                >
                  {msg.imagePreview && (
                    <img
                      src={msg.imagePreview}
                      alt="Uploaded injury photo"
                      className="mb-2 max-h-36 rounded-lg object-cover"
                    />
                  )}
                  {msg.content}
                </div>
                <span className="mt-1 text-[11px] text-slate-400 tabular-nums">{msg.timestamp}</span>
              </div>
            ))}
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <span>{error}</span>
          </div>
        )}

        {photoPreview && (
          <div className="relative inline-flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-2">
            <img
              src={photoPreview}
              alt="Injury attachment preview"
              className="h-14 w-14 rounded-md object-cover"
            />
            <span className="pr-6 text-xs text-slate-600">Photo ready for AI triage</span>
            <button
              type="button"
              onClick={clearPhoto}
              className="absolute right-1.5 top-1.5 rounded-full bg-white p-1 text-slate-500 shadow-sm hover:text-slate-900"
              aria-label="Remove attached photo"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-2.5">
          <div className="flex items-end gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileChange}
              className="sr-only"
              id="triage-photo-upload"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-[46px] min-w-[46px] shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50"
              aria-label="Attach injury photo"
              title="Attach photo of injury or scene"
            >
              <Camera className="h-4 w-4" />
            </button>
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              rows={2}
              placeholder="e.g., Cyclist hit a curb, bleeding from forehead, conscious but dizzy and complaining of neck pain..."
              className="min-h-[46px] w-full resize-none rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || (!input.trim() && !photoBase64)}
              className="flex min-h-[46px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              <span className="hidden sm:inline">{assessment ? 'Ask' : 'Assess'}</span>
            </button>
          </div>
          {!assessment && (
            <div className="flex flex-wrap gap-2 text-xs">
              {[
                'Unconscious, not breathing normally',
                'Heavy bleeding from deep arm cut',
                'Hot boiling water burn on hand',
                'Car crash, person awake with neck pain',
              ].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => void runAssessment(sample)}
                  className="text-left text-slate-500 underline-offset-2 transition-colors hover:text-slate-900 hover:underline"
                >
                  {sample}
                </button>
              ))}
            </div>
          )}
        </form>
      </div>
    </section>
  );
}

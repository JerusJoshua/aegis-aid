import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  UserPlus,
  Trash2,
  Download,
  Copy,
  Check,
  ShieldAlert,
  PhoneCall,
  QrCode as QrCodeIcon,
  Star,
  Plus,
} from 'lucide-react';
import type { EmergencyContact, MedicalIdProfile } from '../types/emergency';

const BLOOD_TYPES = ['Unknown', 'O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'];
const RELATIONS = ['Self', 'Child', 'Parent', 'Spouse / Partner', 'Sibling', 'Dependent', 'Other'];

interface MedicalIdViewProps {
  profiles: MedicalIdProfile[];
  activeProfileId: string | null;
  onSaveProfile: (profile: MedicalIdProfile) => void;
  onDeleteProfile: (id: string) => void;
  onSetActiveProfile: (id: string) => void;
  title?: string;
  subtitle?: string;
}

function createEmptyProfile(): MedicalIdProfile {
  return {
    id: `med-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    fullName: '',
    relationLabel: 'Self',
    birthYear: '',
    bloodType: 'Unknown',
    allergies: '',
    conditions: '',
    medications: '',
    organDonor: false,
    preferredHospital: '',
    notes: '',
    contacts: [{ name: '', relation: '', phone: '' }],
    updatedAt: new Date().toISOString(),
  };
}

function buildQrPlainText(p: MedicalIdProfile): string {
  const lines = [
    'EMERGENCY MEDICAL ID (OFFLINE)',
    `Name: ${p.fullName || 'Not set'}`,
    p.relationLabel ? `Profile: ${p.relationLabel}` : '',
    p.birthYear ? `Birth Year: ${p.birthYear}` : '',
    `Blood Type: ${p.bloodType || 'Unknown'}`,
    p.allergies ? `ALLERGIES: ${p.allergies}` : 'Allergies: None listed',
    p.conditions ? `Conditions: ${p.conditions}` : '',
    p.medications ? `Meds: ${p.medications}` : '',
    p.organDonor ? 'Organ Donor: Yes' : '',
    p.preferredHospital ? `Hospital: ${p.preferredHospital}` : '',
    p.notes ? `Notes: ${p.notes}` : '',
  ];
  const validContacts = p.contacts.filter((c) => c.phone.trim() || c.name.trim());
  if (validContacts.length > 0) {
    lines.push('ICE CONTACTS:');
    validContacts.forEach((c, idx) => {
      lines.push(
        `${idx + 1}. ${c.name || 'Contact'}${c.relation ? ` (${c.relation})` : ''}: ${c.phone || 'N/A'}`
      );
    });
  }
  return lines.filter(Boolean).join('\n');
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number
): number {
  const words = text.split(/\s+/);
  let line = '';
  let linesDrawn = 0;
  let currentY = y;

  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, currentY);
      linesDrawn += 1;
      currentY += lineHeight;
      if (linesDrawn >= maxLines) return currentY;
      line = words[i];
    } else {
      line = test;
    }
  }
  if (line && linesDrawn < maxLines) {
    ctx.fillText(line, x, currentY);
    currentY += lineHeight;
  }
  return currentY;
}

export function MedicalIdView({
  profiles,
  activeProfileId,
  onSaveProfile,
  onDeleteProfile,
  onSetActiveProfile,
  title = 'Emergency Medical ID & Lock-Screen QR',
  subtitle = 'Stored privately on this device only. First responders can scan the QR code with any phone camera—even without internet.',
}: MedicalIdViewProps) {
  const selectedFromProps = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) || profiles[0] || null,
    [profiles, activeProfileId]
  );

  const [draft, setDraft] = useState<MedicalIdProfile>(() =>
    selectedFromProps ? { ...selectedFromProps, contacts: [...selectedFromProps.contacts] } : createEmptyProfile()
  );
  const [savedToast, setSavedToast] = useState(false);
  const [copied, setCopied] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [wallpaperBusy, setWallpaperBusy] = useState(false);

  // Sync draft when switching active profile in sidebar
  useEffect(() => {
    if (selectedFromProps && selectedFromProps.id !== draft.id) {
      setDraft({
        ...selectedFromProps,
        contacts:
          selectedFromProps.contacts.length > 0
            ? selectedFromProps.contacts.map((c) => ({ ...c }))
            : [{ name: '', relation: '', phone: '' }],
      });
      setValidationError(null);
    }
  }, [selectedFromProps, draft.id]);

  const qrPayload = useMemo(() => buildQrPlainText(draft), [draft]);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(qrPayload, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 360,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [qrPayload]);

  const handleNewProfile = () => {
    const fresh = createEmptyProfile();
    setDraft(fresh);
    setValidationError(null);
  };

  const handleSave = () => {
    if (!draft.fullName.trim()) {
      setValidationError('Enter a name so paramedics can identify this profile.');
      return;
    }
    setValidationError(null);
    const cleaned: MedicalIdProfile = {
      ...draft,
      fullName: draft.fullName.trim(),
      contacts: draft.contacts.filter((c) => c.name.trim() || c.phone.trim()),
      updatedAt: new Date().toISOString(),
    };
    if (cleaned.contacts.length === 0) {
      cleaned.contacts = [{ name: '', relation: '', phone: '' }];
    }
    onSaveProfile(cleaned);
    onSetActiveProfile(cleaned.id);
    setSavedToast(true);
    window.setTimeout(() => setSavedToast(false), 2200);
  };

  const handleUpdateContact = (idx: number, field: keyof EmergencyContact, value: string) => {
    setDraft((prev) => {
      const next = prev.contacts.map((c, i) => (i === idx ? { ...c, [field]: value } : c));
      return { ...prev, contacts: next };
    });
  };

  const handleAddContact = () => {
    if (draft.contacts.length >= 4) return;
    setDraft((prev) => ({
      ...prev,
      contacts: [...prev.contacts, { name: '', relation: '', phone: '' }],
    }));
  };

  const handleRemoveContact = (idx: number) => {
    setDraft((prev) => {
      const next = prev.contacts.filter((_, i) => i !== idx);
      return { ...prev, contacts: next.length > 0 ? next : [{ name: '', relation: '', phone: '' }] };
    });
  };

  const handleCopySummary = async () => {
    try {
      await navigator.clipboard.writeText(qrPayload);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDownloadWallpaper = async () => {
    if (!draft.fullName.trim()) {
      setValidationError('Enter a name before downloading a lock-screen card.');
      return;
    }
    setValidationError(null);
    setWallpaperBusy(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1920;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // High-contrast light/dark clinical lock screen leaving top 440px free for OS clock
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Subtle top instruction strip below OS clock zone
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(72, 470, 936, 92);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 38px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('EMERGENCY MEDICAL ID', 540, 529);

      // Main card surface
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(72, 562, 936, 1210);

      // Name & Blood Type row
      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 56px sans-serif';
      wrapCanvasText(ctx, draft.fullName.trim(), 120, 650, 640, 66, 2);

      ctx.fillStyle = '#64748b';
      ctx.font = '600 28px sans-serif';
      ctx.fillText(
        `${draft.relationLabel}${draft.birthYear ? ` · Born ${draft.birthYear}` : ''}`,
        120,
        742
      );

      // Blood type badge box
      ctx.fillStyle = '#fef2f2';
      ctx.fillRect(776, 598, 184, 150);
      ctx.strokeStyle = '#fecaca';
      ctx.lineWidth = 4;
      ctx.strokeRect(776, 598, 184, 150);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#991b1b';
      ctx.font = 'bold 22px sans-serif';
      ctx.fillText('BLOOD', 868, 638);
      ctx.font = 'bold 62px monospace';
      ctx.fillText(draft.bloodType || '—', 868, 712);

      // Divider
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(120, 782, 840, 3);

      // Allergies / Conditions / Meds
      ctx.textAlign = 'left';
      let y = 836;
      const drawField = (label: string, val: string, accent = '#0f172a') => {
        ctx.fillStyle = '#64748b';
        ctx.font = 'bold 24px sans-serif';
        ctx.fillText(label, 120, y);
        y += 40;
        ctx.fillStyle = accent;
        ctx.font = '600 32px sans-serif';
        y = wrapCanvasText(ctx, val || 'None listed', 120, y, 840, 42, 2);
        y += 18;
      };

      drawField('CRITICAL ALLERGIES', draft.allergies.trim(), draft.allergies.trim() ? '#b91c1c' : '#334155');
      drawField('CONDITIONS', draft.conditions.trim());
      drawField('MEDICATIONS', draft.medications.trim());

      const validContacts = draft.contacts.filter((c) => c.phone.trim());
      if (validContacts.length > 0) {
        ctx.fillStyle = '#64748b';
        ctx.font = 'bold 24px sans-serif';
        ctx.fillText('EMERGENCY CONTACTS (ICE)', 120, y);
        y += 42;
        validContacts.slice(0, 2).forEach((c) => {
          ctx.fillStyle = '#0f172a';
          ctx.font = 'bold 34px monospace';
          ctx.fillText(`${c.phone}  `, 120, y);
          ctx.fillStyle = '#475569';
          ctx.font = '600 28px sans-serif';
          ctx.fillText(`${c.name}${c.relation ? ` (${c.relation})` : ''}`, 420, y);
          y += 46;
        });
      }

      // High-contrast offline QR code
      const qrCanvasData = await QRCode.toDataURL(qrPayload, {
        errorCorrectionLevel: 'M',
        margin: 2,
        width: 420,
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      const qrImg = new Image();
      await new Promise<void>((resolve, reject) => {
        qrImg.onload = () => resolve();
        qrImg.onerror = () => reject(new Error('QR image load failed'));
        qrImg.src = qrCanvasData;
      });

      const qrY = 1300;
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(120, qrY - 22, 840, 444);
      ctx.drawImage(qrImg, 340, qrY, 400, 400);

      ctx.textAlign = 'center';
      ctx.fillStyle = '#475569';
      ctx.font = '600 24px sans-serif';
      ctx.fillText('Scan with any phone camera — works offline', 540, 1742);

      // Footer note
      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 24px sans-serif';
      ctx.fillText('Generated locally by Aegis Aid · Zero cloud upload', 540, 1840);

      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `medical-id-lockscreen-${draft.fullName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } finally {
      setWallpaperBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            {title}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">{subtitle}</p>
        </div>

        <button
          type="button"
          onClick={handleNewProfile}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
        >
          <UserPlus className="h-4 w-4" />
          <span>New Family Profile</span>
        </button>
      </div>

      {/* Saved household profile selector */}
      {profiles.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {profiles.map((p) => {
            const isActive = p.id === activeProfileId;
            const isSelected = p.id === draft.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setDraft({
                    ...p,
                    contacts:
                      p.contacts.length > 0
                        ? p.contacts.map((c) => ({ ...c }))
                        : [{ name: '', relation: '', phone: '' }],
                  });
                  onSetActiveProfile(p.id);
                }}
                className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
                  isSelected
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                {isActive && <Star className="h-3.5 w-3.5 text-amber-400" />}
                <span>{p.fullName}</span>
                <span className="opacity-65">· {p.relationLabel}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Form editor */}
        <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-7">
          {validationError && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>{validationError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="space-y-1.5 sm:col-span-2">
              <span className="text-xs font-bold text-slate-700">Full Name *</span>
              <input
                type="text"
                value={draft.fullName}
                onChange={(e) => setDraft({ ...draft, fullName: e.target.value })}
                placeholder="e.g., Maya Patel"
                className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-slate-600 focus:outline-none"
              />
            </label>

            <label className="space-y-1.5">
              <span className="text-xs font-bold text-slate-700">Family Member</span>
              <select
                value={draft.relationLabel}
                onChange={(e) => setDraft({ ...draft, relationLabel: e.target.value })}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-600 focus:outline-none"
              >
                {RELATIONS.map((rel) => (
                  <option key={rel} value={rel}>
                    {rel}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1.5">
                <span className="text-xs font-bold text-slate-700">Blood Type</span>
                <select
                  value={draft.bloodType}
                  onChange={(e) => setDraft({ ...draft, bloodType: e.target.value })}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-600 focus:outline-none"
                >
                  {BLOOD_TYPES.map((bt) => (
                    <option key={bt} value={bt}>
                      {bt}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="text-xs font-bold text-slate-700">Birth Year</span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={draft.birthYear || ''}
                  onChange={(e) =>
                    setDraft({ ...draft, birthYear: e.target.value.replace(/[^\d]/g, '') })
                  }
                  placeholder="1990"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-slate-600 focus:outline-none"
                />
              </label>
            </div>

            <label className="space-y-1.5 sm:col-span-2">
              <span className="text-xs font-bold text-red-700">Critical Allergies</span>
              <input
                type="text"
                value={draft.allergies}
                onChange={(e) => setDraft({ ...draft, allergies: e.target.value })}
                placeholder="e.g., Penicillin, peanuts, bee stings (carries EpiPen)"
                className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-slate-600 focus:outline-none"
              />
            </label>

            <label className="space-y-1.5 sm:col-span-2">
              <span className="text-xs font-bold text-slate-700">Medical Conditions</span>
              <input
                type="text"
                value={draft.conditions}
                onChange={(e) => setDraft({ ...draft, conditions: e.target.value })}
                placeholder="e.g., Type 1 diabetes, asthma, epilepsy, pacemaker"
                className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-slate-600 focus:outline-none"
              />
            </label>

            <label className="space-y-1.5 sm:col-span-2">
              <span className="text-xs font-bold text-slate-700">Current Medications</span>
              <input
                type="text"
                value={draft.medications}
                onChange={(e) => setDraft({ ...draft, medications: e.target.value })}
                placeholder="e.g., Albuterol inhaler, insulin pump, aspirin"
                className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-slate-600 focus:outline-none"
              />
            </label>

            <label className="space-y-1.5">
              <span className="text-xs font-bold text-slate-700">Preferred Hospital</span>
              <input
                type="text"
                value={draft.preferredHospital}
                onChange={(e) => setDraft({ ...draft, preferredHospital: e.target.value })}
                placeholder="Optional hospital name"
                className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-slate-600 focus:outline-none"
              />
            </label>

            <label className="flex min-h-[44px] items-center gap-3 self-end rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-800">
              <input
                type="checkbox"
                checked={draft.organDonor}
                onChange={(e) => setDraft({ ...draft, organDonor: e.target.checked })}
                className="h-4 w-4 accent-slate-900"
              />
              <span>Organ donor</span>
            </label>

            <label className="space-y-1.5 sm:col-span-2">
              <span className="text-xs font-bold text-slate-700">First-Responder Notes</span>
              <textarea
                rows={2}
                value={draft.notes}
                onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                placeholder="e.g., Speaks Spanish, wears contact lenses, hard of hearing in left ear"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-slate-600 focus:outline-none"
              />
            </label>
          </div>

          {/* Emergency Contacts */}
          <div className="space-y-3 border-t border-slate-100 pt-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-700">Emergency Contacts (ICE)</p>
              {draft.contacts.length < 4 && (
                <button
                  type="button"
                  onClick={handleAddContact}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Contact</span>
                </button>
              )}
            </div>

            <div className="space-y-2.5">
              {draft.contacts.map((contact, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-12"
                >
                  <input
                    type="text"
                    value={contact.name}
                    onChange={(e) => handleUpdateContact(idx, 'name', e.target.value)}
                    placeholder="Contact name"
                    className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 sm:col-span-4"
                  />
                  <input
                    type="text"
                    value={contact.relation}
                    onChange={(e) => handleUpdateContact(idx, 'relation', e.target.value)}
                    placeholder="Relation"
                    className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 sm:col-span-3"
                  />
                  <input
                    type="tel"
                    value={contact.phone}
                    onChange={(e) => handleUpdateContact(idx, 'phone', e.target.value)}
                    placeholder="+1 555 0100"
                    className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 sm:col-span-4"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveContact(idx)}
                    aria-label="Remove contact"
                    className="flex min-h-[40px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-red-50 hover:text-red-700 sm:col-span-1"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={handleSave}
              className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
            >
              {savedToast ? <Check className="h-4 w-4 text-emerald-400" /> : null}
              <span>{savedToast ? 'Saved on This Device' : 'Save Medical ID'}</span>
            </button>

            {profiles.some((p) => p.id === draft.id) && (
              <button
                type="button"
                onClick={() => onDeleteProfile(draft.id)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete Profile</span>
              </button>
            )}
          </div>
        </section>

        {/* Live Offline QR Card + Lock-Screen Wallpaper Export */}
        <aside className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5 lg:sticky lg:top-20">
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <div className="flex items-center justify-between bg-red-600 px-4 py-3 text-white">
              <div className="flex items-center gap-2">
                <QrCodeIcon className="h-4 w-4" />
                <span className="text-xs font-bold tracking-wide">EMERGENCY MEDICAL ID</span>
              </div>
              <span className="font-mono text-xs font-bold tabular-nums">{draft.bloodType}</span>
            </div>

            <div className="space-y-4 bg-white p-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {draft.fullName.trim() || 'Family Member Name'}
                </h2>
                <p className="text-xs text-slate-500">
                  {draft.relationLabel}
                  {draft.birthYear ? ` · Born ${draft.birthYear}` : ''}
                  {draft.organDonor ? ' · Organ Donor' : ''}
                </p>
              </div>

              {draft.allergies.trim() && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
                  <span className="font-bold">Allergies: </span>
                  {draft.allergies}
                </div>
              )}

              {(draft.conditions.trim() || draft.medications.trim()) && (
                <div className="space-y-1 text-xs text-slate-700">
                  {draft.conditions.trim() && (
                    <p>
                      <span className="font-semibold text-slate-900">Conditions: </span>
                      {draft.conditions}
                    </p>
                  )}
                  {draft.medications.trim() && (
                    <p>
                      <span className="font-semibold text-slate-900">Medications: </span>
                      {draft.medications}
                    </p>
                  )}
                </div>
              )}

              {draft.contacts.some((c) => c.phone.trim()) && (
                <div className="space-y-1.5 border-t border-slate-100 pt-3">
                  <p className="text-[11px] font-bold text-slate-500">Quick-Dial ICE Contacts</p>
                  {draft.contacts
                    .filter((c) => c.phone.trim())
                    .map((c, idx) => (
                      <a
                        key={idx}
                        href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}
                        className="flex min-h-[40px] items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-900 hover:bg-slate-100"
                      >
                        <span className="truncate">
                          {c.name || 'Emergency Contact'}
                          {c.relation ? ` · ${c.relation}` : ''}
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1 font-mono text-red-700 tabular-nums">
                          <PhoneCall className="h-3 w-3" />
                          {c.phone}
                        </span>
                      </a>
                    ))}
                </div>
              )}

              <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50 p-4">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt="Offline Emergency Medical ID QR code"
                    className="h-44 w-44 rounded-lg bg-white p-1"
                  />
                ) : (
                  <div className="flex h-44 w-44 items-center justify-center rounded-lg bg-white text-xs text-slate-400">
                    Generating QR...
                  </div>
                )}
                <p className="mt-2.5 text-center text-[11px] leading-relaxed text-slate-600">
                  Encodes plain-text medical summary directly in the QR. Readable by any phone camera with zero internet.
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleDownloadWallpaper()}
            disabled={wallpaperBusy}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-red-700 disabled:opacity-60"
          >
            <Download className="h-4 w-4" />
            <span>{wallpaperBusy ? 'Rendering Card...' : 'Download Lock-Screen Wallpaper'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopySummary()}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copied ? 'Copied Plain-Text Summary' : 'Copy Emergency Summary'}</span>
          </button>
        </aside>
      </div>
    </div>
  );
}

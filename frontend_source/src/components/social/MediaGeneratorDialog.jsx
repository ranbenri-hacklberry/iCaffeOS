import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles, Image as ImageIcon, Video, X, Loader2, Languages, CheckCircle2, AlertTriangle, StopCircle, Cpu,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useConnections } from '@/lib/integrations/useConnections';
import {
  estimateMedia,
  generateMedia,
  pollMediaJob,
  cancelMediaJob,
  translateMediaPrompt,
  listMediaAssets,
} from '@/lib/social/mediaHubClient';
import { tr, uiDir } from '@/lib/i18n/tr';

const PRESETS = [
  { id: 'menu_photo', label: 'צילום מנה / תפריט' },
  { id: 'story', label: 'סטורי' },
  { id: 'promo', label: 'פרומו / מבצע' },
];

const ASPECTS = ['1:1', '4:5', '9:16', '16:9'];

const CONNECTOR_TO_MEDIA = {
  media_xai: 'xai',
  media_openai: 'openai',
  media_google: 'google',
  media_local_flux: 'local_flux',
};

export default function MediaGeneratorDialog({
  open,
  initialKind = 'image',
  businessId: businessIdProp = null,
  onClose,
  onSelectAsset,
}) {
  const { currentUser } = useAuth();
  const businessId = businessIdProp || currentUser?.business_id || '';
  const hub = useConnections(businessId);

  const mediaConnectors = useMemo(
    () => (hub.connections || []).filter((c) => c.group === 'media'),
    [hub.connections],
  );
  const defaultMediaProvider = useMemo(
    () => CONNECTOR_TO_MEDIA[hub.defaults?.media] || 'xai',
    [hub.defaults?.media],
  );

  const [provider, setProvider] = useState(defaultMediaProvider);
  const [kind, setKind] = useState(initialKind);
  const [style, setStyle] = useState('menu_photo');
  const [aspectRatio, setAspectRatio] = useState('1:1');
  const [durationSec, setDurationSec] = useState(5);
  const [prompt, setPrompt] = useState('');
  const [referenceImageUrl, setReferenceImageUrl] = useState('');
  const [menuAssets, setMenuAssets] = useState([]);

  const [estimate, setEstimate] = useState(null);
  const [job, setJob] = useState(null);
  const [asset, setAsset] = useState(null);
  const [error, setError] = useState(null);
  const [fallbackOffer, setFallbackOffer] = useState(null);
  const [busy, setBusy] = useState(false);
  const pollTimer = useRef(null);

  useEffect(() => {
    setProvider(defaultMediaProvider);
  }, [defaultMediaProvider]);

  useEffect(() => {
    if (!open) return;
    setKind(initialKind);
    setJob(null);
    setAsset(null);
    setError(null);
    setFallbackOffer(null);
    if (businessId) {
      listMediaAssets(businessId).then((r) => {
        if (r.ok) setMenuAssets((r.data.assets || []).filter((a) => a.kind === 'image'));
      });
    }
  }, [open, initialKind, businessId]);

  useEffect(() => {
    if (!open || !businessId) return;
    let active = true;
    estimateMedia(businessId, { provider, kind, durationSec }).then((r) => {
      if (active && r.ok) setEstimate(r.data);
    });
    return () => { active = false; };
  }, [open, businessId, provider, kind, durationSec]);

  useEffect(() => () => {
    if (pollTimer.current) clearTimeout(pollTimer.current);
  }, []);

  if (!open) return null;

  const schedulePoll = (jobId) => {
    if (pollTimer.current) clearTimeout(pollTimer.current);
    pollTimer.current = setTimeout(async () => {
      const r = await pollMediaJob(businessId, jobId);
      if (!r.ok) {
        setError(r.data?.error || tr('שגיאה בבדיקת סטטוס היצירה.'));
        setBusy(false);
        return;
      }
      setJob(r.data.job);
      if (r.data.job.status === 'done') {
        setAsset(r.data.asset);
        setBusy(false);
      } else if (['failed', 'cancelled', 'expired'].includes(r.data.job.status)) {
        setError(r.data.job.errorCode || tr('היצירה הופסקה או נכשלה.'));
        setBusy(false);
      } else {
        schedulePoll(jobId);
      }
    }, 300);
  };

  const handleTranslate = async () => {
    if (!prompt.trim()) return;
    const r = await translateMediaPrompt(businessId, prompt);
    if (r.ok && r.data?.english) setPrompt(r.data.english);
  };

  const handleGenerate = async () => {
    setBusy(true);
    setError(null);
    setFallbackOffer(null);
    setAsset(null);
    const r = await generateMedia(businessId, {
      provider,
      kind,
      style,
      aspectRatio,
      durationSec: kind === 'video' ? durationSec : undefined,
      prompt,
      referenceImageUrl: referenceImageUrl || undefined,
    });
    if (!r.ok) {
      setBusy(false);
      setError(r.data?.message || r.data?.error || tr('לא ניתן ליצור מדיה.'));
      if (r.data?.fallback) setFallbackOffer(r.data.fallback);
      return;
    }
    setJob(r.data.job);
    schedulePoll(r.data.job.id);
  };

  const handleCancel = async () => {
    if (!job?.id) return;
    if (pollTimer.current) clearTimeout(pollTimer.current);
    const r = await cancelMediaJob(businessId, job.id);
    if (r.ok) setJob(r.data.job);
    setBusy(false);
  };

  const capBlocked = Boolean(estimate && estimate.cap && !estimate.cap.allowed);
  const unsupportedKind = Boolean(estimate && estimate.supported === false);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-xs flex items-center justify-center p-4"
      dir={uiDir()}
      role="dialog"
      aria-modal="true"
      aria-label={tr('יצירת תמונה או וידאו עם AI')}
      data-testid="media-generator-dialog"
    >
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-facelift-lg max-w-xl w-full max-h-[90vh] overflow-y-auto p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-orange-50 border border-orange-200 text-orange-600 flex items-center justify-center">
              <Sparkles size={18} />
            </div>
            <div>
              <h3 className="text-lg font-black text-slate-900">{tr('יצירת מדיה עם AI')}</h3>
              <p className="text-xs text-slate-500">{tr('xAI Grok כברירת מחדל · OpenAI / Google · גיבוי FLUX מקומי')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr('סגור')}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
          >
            <X size={18} />
          </button>
        </div>

        {/* Kind & Provider */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <span className="text-xs font-bold text-slate-700">{tr('סוג מדיה')}</span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setKind('image')}
                data-testid="media-kind-image"
                className={`flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border text-xs font-bold ${
                  kind === 'image' ? 'bg-orange-50 border-orange-300 text-orange-800' : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                <ImageIcon size={15} /> {tr('תמונה')}
              </button>
              <button
                type="button"
                onClick={() => setKind('video')}
                data-testid="media-kind-video"
                className={`flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border text-xs font-bold ${
                  kind === 'video' ? 'bg-orange-50 border-orange-300 text-orange-800' : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                <Video size={15} /> {tr('וידאו')}
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-bold text-slate-700" htmlFor="media-provider-select">{tr('ספק')}</label>
            <select
              id="media-provider-select"
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              data-testid="media-provider-select"
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-xs font-bold bg-white"
            >
              {mediaConnectors.length > 0 ? (
                mediaConnectors.map((c) => {
                  const id = CONNECTOR_TO_MEDIA[c.id] || c.id;
                  const isDef = c.connection?.isDefault;
                  return (
                    <option key={c.id} value={id}>
                      {tr(c.labelHe)}{isDef ? ` (${tr('ברירת מחדל')})` : ''}
                    </option>
                  );
                })
              ) : (
                <>
                  <option value="xai">{tr('xAI Grok (ברירת מחדל)')}</option>
                  <option value="openai">OpenAI</option>
                  <option value="google">Google Gemini (Imagen / Veo)</option>
                  <option value="local_flux">{tr('FLUX מקומי (גיבוי)')}</option>
                </>
              )}
            </select>
          </div>
        </div>

        {/* Presets & Aspect */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setStyle(p.id)}
                className={`min-h-[36px] px-3 rounded-full border text-xs font-bold ${
                  style === p.id ? 'bg-[#FAF8F5] border-[#8A7E70] text-slate-900' : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                {tr(p.label)}
              </button>
            ))}
          </div>
          <div className="flex gap-1">
            {ASPECTS.map((ar) => (
              <button
                key={ar}
                type="button"
                onClick={() => setAspectRatio(ar)}
                className={`min-h-[36px] px-2.5 rounded-lg border text-xs font-mono font-bold ${
                  aspectRatio === ar ? 'bg-orange-50 border-orange-300 text-orange-800' : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                {ar}
              </button>
            ))}
          </div>
        </div>

        {kind === 'video' ? (
          <div className="rounded-xl bg-[#FAF8F5] border border-[#E8DFD2] p-3 flex items-center justify-between gap-3">
            <span className="text-xs font-bold text-slate-700">{tr('משך וידאו (שניות, מקסימום 10):')}</span>
            <input
              type="range"
              min={2}
              max={10}
              value={durationSec}
              onChange={(e) => setDurationSec(Number(e.target.value))}
              data-testid="media-duration-slider"
              className="w-40 accent-orange-500"
            />
            <span className="text-xs font-mono font-black text-slate-900">{durationSec}s</span>
          </div>
        ) : null}

        {/* Prompt */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold text-slate-700">{tr('תיאור (עברית או אנגלית)')}</label>
            <button
              type="button"
              onClick={handleTranslate}
              data-testid="media-translate-btn"
              className="inline-flex items-center gap-1 text-xs font-bold text-[#4F7A6A] hover:underline"
            >
              <Languages size={13} /> {tr('תרגם לאנגלית')}
            </button>
          </div>
          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={tr('לדוגמה: קרואסון פיסטוק טרי על צלחת קרמיקה עם קפוצ׳ינו באור בוקר...')}
            data-testid="media-prompt-input"
            className="w-full rounded-xl border border-slate-200 bg-[#FAF8F5]/60 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
        </div>

        {menuAssets.length > 0 ? (
          <div className="space-y-1">
            <label className="text-xs font-bold text-slate-700">{tr('תמונת ייחוס (אופציונלי — לתמונה-לווידאו או עריכה)')}</label>
            <select
              value={referenceImageUrl}
              onChange={(e) => setReferenceImageUrl(e.target.value)}
              className="w-full min-h-[40px] rounded-xl border border-slate-200 px-3 text-xs bg-white"
            >
              <option value="">{tr('ללא תמונת ייחוס')}</option>
              {menuAssets.map((a) => (
                <option key={a.id} value={a.url}>{a.prompt || a.url}</option>
              ))}
            </select>
          </div>
        ) : null}

        {/* Cost estimate & cap status */}
        {estimate ? (
          <div
            data-testid="media-cost-estimate"
            className={`rounded-xl border px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
              capBlocked || unsupportedKind
                ? 'bg-red-50 border-red-200 text-red-700'
                : 'bg-[#F3F7F4] border-[#C9DBD3] text-[#4F7A6A]'
            }`}
          >
            <span className="font-bold">
              {unsupportedKind
                ? (kind === 'video' ? tr('אין יצירת וידאו מקומית / בספק זה.') : tr('לא נתמך בספק זה.'))
                : capBlocked
                  ? estimate.cap.reasonHe
                  : tr('עלות משוערת: ${0} · מודל: {1}', Number(estimate.usd || 0).toFixed(2), estimate.model || '')}
            </span>
            {estimate.usage ? (
              <span className="font-mono text-[11px]">
                {tr('היום: ${0} / ${1}', estimate.usage.today.usd.toFixed(2), estimate.usage.limits.dailyUsdCap)}
              </span>
            ) : null}
          </div>
        ) : null}

        {error ? (
          <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-bold text-red-700 space-y-2">
            <div className="flex items-center gap-2">
              <AlertTriangle size={14} />
              <span>{error}</span>
            </div>
            {fallbackOffer?.available ? (
              <button
                type="button"
                onClick={() => { setProvider('local_flux'); setError(null); setFallbackOffer(null); }}
                data-testid="media-fallback-flux-btn"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-800 hover:bg-slate-50"
              >
                <Cpu size={13} /> {tr('עבור ל-FLUX המקומי (ללא עלות)')}
              </button>
            ) : null}
          </div>
        ) : null}

        {/* Preview */}
        {asset ? (
          <div className="rounded-2xl border border-[#C9DBD3] bg-[#F3F7F4]/50 p-3 space-y-2" data-testid="media-generated-preview">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#4F7A6A]">
              <CheckCircle2 size={15} />
              <span>{tr('המדיה מוכנה!')}</span>
            </div>
            {asset.kind === 'video' ? (
              <video src={asset.url} controls className="w-full max-h-56 rounded-xl bg-white" />
            ) : (
              <img src={asset.url} alt={asset.prompt || 'AI'} className="w-full max-h-56 object-contain rounded-xl bg-white" />
            )}
          </div>
        ) : null}

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          {busy && job ? (
            <button
              type="button"
              onClick={handleCancel}
              data-testid="media-cancel-btn"
              className="min-h-[44px] inline-flex items-center gap-1.5 px-4 rounded-xl border border-red-200 text-red-600 text-xs font-bold"
            >
              <StopCircle size={15} /> {tr('בטל יצירה')}
            </button>
          ) : null}

          {asset ? (
            <button
              type="button"
              onClick={() => { onSelectAsset?.(asset); onClose?.(); }}
              data-testid="media-attach-btn"
              className="min-h-[44px] inline-flex items-center gap-1.5 px-4 rounded-xl bg-[#4F7A6A] text-white text-xs font-bold hover:opacity-90"
            >
              <CheckCircle2 size={15} /> {tr('השתמש במדיה')}
            </button>
          ) : null}

          <button
            type="button"
            disabled={busy || !prompt.trim() || capBlocked || unsupportedKind}
            onClick={handleGenerate}
            data-testid="media-generate-btn"
            className="min-h-[44px] inline-flex items-center gap-2 px-4 rounded-xl bg-[#F97316] text-white text-xs font-bold hover:bg-orange-600 disabled:opacity-40"
          >
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
            {tr('צור עם AI')}
          </button>
        </div>
      </div>
    </div>
  );
}

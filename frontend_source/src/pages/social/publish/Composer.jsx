import React, { useMemo, useState } from 'react';
import {
  Sparkles, Upload, Link2, CheckCircle2, AlertTriangle, Loader2, ShieldCheck, Save, Trash2,
} from 'lucide-react';
import { validatePublishTargets, NETWORK_SPECS } from '@/lib/social/composerRules';
import TargetPicker from './TargetPicker';
import NetworkPreview from './NetworkPreview';
import Schedule from './Schedule';
import { tr, uiDir, uiLocale } from '@/lib/i18n/tr';

const DRAFTS_KEY = 'icaffeos_social_drafts_v1';
export const loadLocalDrafts = () => {
  try { return JSON.parse(localStorage.getItem(DRAFTS_KEY) || '[]'); } catch { return []; }
};

export default function Composer({
  connectionsById = {},
  businessName = 'קפה שקד',
  busy = false,
  onOpenConnectDrawer,
  onOpenMediaGenerator,
  onSubmitApprovedPublish,
  initialMedia = [],
}) {
  const [targets, setTargets] = useState(['facebook', 'instagram']);
  const [body, setBody] = useState('');
  const [link, setLink] = useState('');
  const [mediaAssets, setMediaAssets] = useState(initialMedia);
  const [variants, setVariants] = useState({
    tiktok: { privacyLevel: 'SELF_ONLY', tiktokCreatorInfoAck: false, tiktokConsentAccepted: false },
    youtube_shorts: { title: '' },
  });
  const [scheduleMode, setScheduleMode] = useState('now');
  const [scheduledAt, setScheduledAt] = useState('');
  const [drafts, setDrafts] = useState(loadLocalDrafts);
  const [approvalOpen, setApprovalOpen] = useState(false);

  const showX = Boolean(connectionsById?.x?.capabilities?.publish?.text);

  const validation = useMemo(
    () => validatePublishTargets({
      targets,
      body,
      link,
      mediaAssets,
      variants,
      scheduleMode,
      scheduledAt,
      xPaidTier: showX,
    }),
    [targets, body, link, mediaAssets, variants, scheduleMode, scheduledAt, showX],
  );

  const toggleTarget = (net) => {
    setTargets((prev) => (prev.includes(net) ? prev.filter((x) => x !== net) : [...prev, net]));
  };

  const setVariantField = (net, key, val) => {
    setVariants((prev) => ({
      ...prev,
      [net]: { ...(prev[net] || {}), [key]: val },
    }));
  };

  const handleLocalFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isVideo = file.type.startsWith('video/');
    const url = URL.createObjectURL(file);
    setMediaAssets((prev) => [...prev, { id: `local_${Date.now()}`, kind: isVideo ? 'video' : 'image', url, mime: file.type, name: file.name }]);
    e.target.value = '';
  };

  const saveDraft = () => {
    const entry = {
      id: `draft_${Date.now()}`,
      body,
      link,
      targets,
      variants,
      savedAt: new Date().toISOString(),
    };
    const next = [entry, ...drafts].slice(0, 10);
    setDrafts(next);
    try { localStorage.setItem(DRAFTS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };

  const loadDraft = (d) => {
    setBody(d.body || '');
    setLink(d.link || '');
    if (Array.isArray(d.targets)) setTargets(d.targets);
    if (d.variants) setVariants((prev) => ({ ...prev, ...d.variants }));
  };

  const deleteDraft = (id) => {
    const next = drafts.filter((d) => d.id !== id);
    setDrafts(next);
    try { localStorage.setItem(DRAFTS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };

  const handleConfirmApproval = async () => {
    const ok = await onSubmitApprovedPublish?.({
      body,
      link,
      targets,
      variants,
      mediaAssets,
      scheduledAt: scheduleMode === 'later' && scheduledAt ? new Date(scheduledAt).toISOString() : null,
    });
    if (ok !== false) {
      setApprovalOpen(false);
    }
  };

  return (
    <div dir={uiDir()} className="grid gap-5 lg:grid-cols-[1fr_380px]" data-testid="publish-composer">
      <div className="rounded-2xl bg-white border border-slate-200/90 shadow-facelift p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-black text-lg text-slate-900">{tr('פוסט חדש לרשתות')}</h2>
          <button
            type="button"
            onClick={saveDraft}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:bg-slate-50"
          >
            <Save size={14} /> {tr('שמור טיוטה')}
          </button>
        </div>

        <TargetPicker
          targets={targets}
          onToggle={toggleTarget}
          connectionsById={connectionsById}
          onOpenConnect={onOpenConnectDrawer}
          showX={showX}
        />

        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-slate-700">{tr('טקסט הפוסט')}</label>
          <textarea
            rows={4}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={tr('מה חדש בעגלה היום? אפשר לשלב אימוג׳י והאשטגים...')}
            data-testid="publish-body-input"
            className="w-full rounded-xl border border-slate-200 bg-[#FAF8F5]/60 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-[200px] relative">
            <Link2 size={14} className="absolute top-1/2 -translate-y-1/2 right-3 text-slate-400 pointer-events-none" />
            <input
              type="url"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder={tr('קישור (אופציונלי)')}
              dir="ltr"
              data-testid="publish-link-input"
              className="w-full min-h-[44px] pr-9 pl-3 rounded-xl border border-slate-200 bg-white text-xs"
            />
          </div>

          <label className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer">
            <Upload size={14} />
            {tr('העלה מדיה')}
            <input type="file" accept="image/*,video/*" onChange={handleLocalFile} className="hidden" />
          </label>

          {onOpenMediaGenerator ? (
            <button
              type="button"
              onClick={() => onOpenMediaGenerator((asset) => { if (asset) setMediaAssets((prev) => [...prev, asset]); })}
              data-testid="publish-open-ai-media"
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-xl border border-orange-200 bg-orange-50 text-xs font-bold text-orange-700 hover:bg-orange-100"
            >
              <Sparkles size={14} /> {tr('צור עם AI')}
            </button>
          ) : null}
        </div>

        {mediaAssets.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {mediaAssets.map((a, idx) => (
              <div key={a.id || idx} className="relative rounded-xl border border-slate-200 bg-[#FAF8F5] p-1.5 flex items-center gap-2">
                {a.kind === 'video' ? (
                  <span className="px-2 py-1 text-xs font-bold text-slate-700">{tr('וידאו')}</span>
                ) : (
                  <img src={a.url} alt="" className="w-12 h-12 rounded-lg object-cover" />
                )}
                <button
                  type="button"
                  onClick={() => setMediaAssets((prev) => prev.filter((_, i) => i !== idx))}
                  className="text-xs font-bold text-red-600 px-1.5"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        ) : null}

        {/* TikTok Creator Info & Consent (required per TikTok UX guidelines) */}
        {targets.includes('tiktok') ? (
          <div className="rounded-xl bg-[#FAF8F5] border border-[#E8DFD2] p-3.5 space-y-2.5" data-testid="tiktok-options">
            <div className="text-xs font-black text-slate-800">{tr('הגדרות פרסום ל-TikTok (נדרש לפי כללי TikTok)')}</div>
            <label className="block text-xs font-bold text-slate-700">
              {tr('מי יכול לצפות בסרטון:')}
              <select
                value={variants.tiktok?.privacyLevel || 'SELF_ONLY'}
                onChange={(e) => setVariantField('tiktok', 'privacyLevel', e.target.value)}
                data-testid="tiktok-privacy-select"
                className="mt-1 w-full min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs"
              >
                <option value="SELF_ONLY">{tr('רק אני (SELF_ONLY — מצב לא-מאושר)')}</option>
                <option value="FRIENDS">{tr('חברים')}</option>
                <option value="PUBLIC_TO_EVERYONE">{tr('כולם (דורש Audit מאושר)')}</option>
              </select>
            </label>
            <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(variants.tiktok?.tiktokCreatorInfoAck)}
                onChange={(e) => setVariantField('tiktok', 'tiktokCreatorInfoAck', e.target.checked)}
                data-testid="tiktok-creator-ack"
                className="mt-0.5 rounded border-slate-300 text-orange-500"
              />
              <span>{tr('בדקתי את פרטי היוצר ומכסות הפרסום בחשבון ה-TikTok.')}</span>
            </label>
            <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(variants.tiktok?.tiktokConsentAccepted)}
                onChange={(e) => setVariantField('tiktok', 'tiktokConsentAccepted', e.target.checked)}
                data-testid="tiktok-consent-check"
                className="mt-0.5 rounded border-slate-300 text-orange-500"
              />
              <span>{tr('אני מאשר/ת העלאה ופרסום סרטון זה ל-TikTok בשם העסק.')}</span>
            </label>
          </div>
        ) : null}

        {/* YouTube Shorts title */}
        {targets.includes('youtube_shorts') ? (
          <div className="rounded-xl bg-[#FAF8F5] border border-[#E8DFD2] p-3.5 space-y-2" data-testid="youtube-options">
            <label className="block text-xs font-bold text-slate-700">
              {tr('כותרת YouTube Shorts (#Shorts):')}
              <input
                type="text"
                value={variants.youtube_shorts?.title || ''}
                onChange={(e) => setVariantField('youtube_shorts', 'title', e.target.value)}
                placeholder={tr('למשל: קרואסון פיסטוק חם מהתנור #Shorts')}
                data-testid="youtube-title-input"
                className="mt-1 w-full min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs"
              />
            </label>
          </div>
        ) : null}

        <Schedule
          scheduleMode={scheduleMode}
          onModeChange={setScheduleMode}
          scheduledAt={scheduledAt}
          onScheduledAtChange={setScheduledAt}
        />

        {/* Inline validation errors */}
        {!validation.valid ? (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 space-y-1" data-testid="publish-validation-errors">
            {validation.globalErrors.map((err, i) => (
              <div key={`g-${i}`} className="flex items-center gap-1.5 font-bold">
                <AlertTriangle size={13} /> <span>{err}</span>
              </div>
            ))}
            {Object.entries(validation.errorsByTarget).map(([net, errs]) =>
              errs.map((err, i) => (
                <div key={`${net}-${i}`} className="flex items-center gap-1.5">
                  <AlertTriangle size={13} />
                  <span><strong>{tr(NETWORK_SPECS[net]?.labelHe || net)}:</strong> {err}</span>
                </div>
              )),
            )}
          </div>
        ) : null}

        <div className="flex justify-end pt-1">
          <button
            type="button"
            disabled={!validation.valid || busy}
            onClick={() => setApprovalOpen(true)}
            data-testid="publish-review-btn"
            className="min-h-[44px] inline-flex items-center gap-2 px-5 rounded-xl bg-[#F97316] text-white text-sm font-bold hover:bg-orange-600 disabled:opacity-40"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
            {scheduleMode === 'later' ? tr('סקירה ואישור לתזמון') : tr('סקירה ואישור לפרסום')}
          </button>
        </div>

        {/* Saved local drafts */}
        {drafts.length > 0 ? (
          <div className="border-t border-slate-100 pt-3 space-y-2">
            <div className="text-xs font-bold text-slate-500">{tr('טיוטות שמורות מקומית')}</div>
            <div className="flex flex-wrap gap-2">
              {drafts.map((d) => (
                <div key={d.id} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#FAF8F5] border border-[#E8DFD2] text-xs">
                  <button type="button" onClick={() => loadDraft(d)} className="font-bold text-slate-700 hover:text-orange-700 truncate max-w-[160px]">
                    {d.body || tr('(טיוטה)')}
                  </button>
                  <button type="button" onClick={() => deleteDraft(d.id)} aria-label={tr('מחק טיוטה')} className="text-slate-400 hover:text-red-600">
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      <NetworkPreview
        targets={targets}
        body={body}
        link={link}
        variants={variants}
        mediaAssets={mediaAssets}
        businessName={businessName}
      />

      {/* Mandatory Manager Approval Dialog */}
      {approvalOpen ? (
        <div
          className="fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-xs flex items-center justify-center p-4"
          dir={uiDir()}
          role="dialog"
          aria-modal="true"
          data-testid="publish-approval-dialog"
        >
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-facelift-lg max-w-md w-full p-5 space-y-4">
            <div className="flex items-center gap-2 text-slate-900">
              <ShieldCheck size={20} className="text-[#4F7A6A]" />
              <h3 className="text-lg font-black">{tr('אישור מנהל לפני פרסום')}</h3>
            </div>
            <div className="rounded-xl bg-[#FAF8F5] border border-[#E8DFD2] p-3 text-xs space-y-1.5">
              <div><strong>{tr('רשתות יעד: ')}</strong>{targets.map((n) => tr(NETWORK_SPECS[n]?.labelHe || n)).join(', ')}</div>
              <div>
                <strong>{tr('מועד: ')}</strong>
                {scheduleMode === 'later' && scheduledAt
                  ? new Date(scheduledAt).toLocaleString(uiLocale(), { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Jerusalem' }) + ' (Asia/Jerusalem)'
                  : tr('מיידי (מצב הדמיה Mock)')}
              </div>
              <div className="pt-1 border-t border-[#E8DFD2] whitespace-pre-wrap">{body || tr('(מדיה בלבד)')}</div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setApprovalOpen(false)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-xs font-bold text-slate-600"
              >
                {tr('חזור לעריכה')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmApproval}
                data-testid="publish-approve-confirm-btn"
                className="min-h-[44px] inline-flex items-center gap-1.5 px-4 rounded-xl bg-[#4F7A6A] text-white text-xs font-bold hover:opacity-90 disabled:opacity-50"
              >
                {busy ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                {tr('אשר ופרסם')}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

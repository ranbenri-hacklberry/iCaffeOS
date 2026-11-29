import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight, Facebook, Instagram, Image as ImageIcon, Link2, CalendarClock, Send, Lock, AlertTriangle,
  CheckCircle2, Loader2, Trash2, PlugZap, RefreshCw, FileText, X, Megaphone, KeyRound, ShieldAlert,
  MessageSquare, Share2,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { tr, uiDir, uiLocale } from '@/lib/i18n/tr';
import {
  SOCIAL_ENABLED, getStatus, startConnect, selectPage, checkConnection, disconnect, listPosts, uploadImage,
  publishPost, cancelScheduled, newIdempotencyKey, createSession, endSession,
} from '@/lib/social/metaSocialClient';
import { composerProblems, resultLabel, IG_CAPTION_MAX } from '@/lib/social/composerRules';
import SmsBalanceWidget from '@/components/SmsBalanceWidget';
import SMSDashboard from '@/components/SMSDashboard';

const DRAFTS_KEY = 'icaffeos_social_drafts_v1';
const loadDrafts = () => { try { return JSON.parse(localStorage.getItem(DRAFTS_KEY) || '[]'); } catch { return []; } };
const fmtWhen = (iso) => { try { return new Date(iso).toLocaleString(uiLocale(), { dateStyle: 'short', timeStyle: 'short' }); } catch { return iso; } };

/** Server error codes -> UI text (server messages are Hebrew-only). */
function errText(data, fallback) {
  const map = {
    PIN_INVALID: tr("קוד מנהל שגוי."),
    PIN_LOCKED: tr("יותר מדי ניסיונות. נסו שוב בעוד כמה דקות."),
    PIN_REQUIRED: tr("נדרש קוד מנהל."),
    BUSINESS_MISMATCH: tr("החיבור שייך לעסק אחר."),
    CONFIRM_REQUIRED: tr("נדרש אישור מפורש לפני פרסום."),
    PUBLISH_KILL_SWITCH: tr("הפרסום לרשתות חסום כרגע בשרת (מתג חירום)."),
    PUBLISH_BREAKER_OPEN: tr("הפרסום ננעל אוטומטית אחרי ניסיונות חריגים. רק מנהל השרת יכול לשחרר."),
    PUBLISH_MIN_INTERVAL: tr("יותר מדי מהר: בין פוסט לפוסט צריך לעבור לפחות דקה."),
    PUBLISH_CAP_HOUR: tr("הגעתם למכסת הפוסטים לשעה."),
    PUBLISH_CAP_DAY: tr("הגעתם למכסת הפוסטים היומית."),
    DUPLICATE_CONTENT: tr("פוסט זהה כבר נשלח ב-24 השעות האחרונות."),
    SCHEDULED_CAP: tr("יש יותר מדי פוסטים מתוזמנים שממתינים."),
    NOT_CONNECTED: tr("קודם מחברים דף פייסבוק ובוחרים אותו."),
    REAUTH_REQUIRED: tr("החיבור לפייסבוק פג או בוטל. התחברו מחדש."),
  };
  return map[data?.code] || data?.error || fallback;
}

function PinForm({ busy, onSubmit }) {
  const [pin, setPin] = useState('');
  return (
    <form className="flex flex-wrap items-center gap-2 text-sm" onSubmit={(e) => { e.preventDefault(); if (pin.length >= 4) { onSubmit(pin); setPin(''); } }}>
      <input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))} type="password" inputMode="numeric" autoComplete="off"
        aria-label={tr("קוד מנהל")} placeholder={tr("קוד מנהל")} data-testid="social-pin" dir="ltr"
        className="w-40 rounded-xl border border-slate-300 px-3 py-2 tracking-[0.4em] text-center bg-white" />
      <button type="submit" disabled={busy || pin.length < 4} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 text-white font-bold disabled:opacity-40">
        {busy ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={16} />} {tr("כניסה")}
      </button>
    </form>
  );
}

/** Instagram account linked to the selected page (core shape: selectedPage.igUsername). */
const igName = (c) => c?.instagram?.username || c?.selectedPage?.igUsername || '';
const hasInstagram = (c) => Boolean(c?.instagram || c?.selectedPage?.igUserId);

const Card = ({ children, className = '' }) => (
  <div className={`bg-white rounded-2xl border border-slate-200 shadow-sm p-5 ${className}`}>{children}</div>
);

function ConnectionCard({ status, busy, onConnect, onPickPage, onCheck, onDisconnect, onRefresh, onPin, onLock }) {
  const s = status?.state;
  let tone = 'bg-slate-50 border-slate-200 text-slate-600';
  let title = tr("טוען מצב חיבור...");
  let body = null;
  if (s === 'disabled') {
    tone = 'bg-amber-50 border-amber-200 text-amber-800';
    title = tr("הפרסום לרשתות עדיין לא הופעל בעסק הזה");
    body = <p className="text-sm">{tr("אפשר כבר לכתוב פוסטים, לראות תצוגה מקדימה ולשמור טיוטות. החיבור לפייסבוק ולאינסטגרם יופעל אחרי שתוגדר אפליקציית Meta של iCaffeOS.")}</p>;
  } else if (s === 'unavailable') {
    tone = 'bg-rose-50 border-rose-200 text-rose-700';
    title = tr("שירות הפרסום לא זמין כרגע");
    body = <p className="text-sm">{tr("לא הצלחנו להגיע לשרת הפרסום. הטיוטות נשמרות במכשיר.")}</p>;
  } else if (s === 'pin') {
    tone = 'bg-slate-50 border-slate-300 text-slate-700';
    title = tr("פרסום לרשתות זמין למנהלים בלבד");
    body = (
      <div className="space-y-2">
        <p className="text-sm">{tr("הזינו קוד מנהל כדי לחבר את הדף, לפרסם ולתזמן פוסטים של העסק.")}</p>
        <PinForm busy={busy === 'pin'} onSubmit={onPin} />
      </div>
    );
  } else if (s === 'setup') {
    tone = 'bg-amber-50 border-amber-200 text-amber-800';
    title = tr("ממתין להגדרת אפליקציית Meta בשרת");
    body = <p className="text-sm">{tr("חסר בשרת:")} <span dir="ltr" className="font-mono text-xs">{(status.missing || []).join(', ')}</span></p>;
  } else if (s === 'not_connected' || s === 'reauth') {
    tone = s === 'reauth' ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-blue-50 border-blue-200 text-blue-800';
    title = s === 'reauth' ? tr("החיבור פג או בוטל בפייסבוק. צריך להתחבר מחדש.") : tr("עוד לא חיברתם דף פייסבוק");
    body = (
      <div className="space-y-3 text-sm">
        <ul className="list-disc ps-5 space-y-0.5">
          <li>{tr("דף פייסבוק עסקי שיש לכם בו הרשאה ליצור תוכן.")}</li>
          <li>{tr("לאינסטגרם: חשבון מקצועי (עסקי או יוצר) שמקושר לדף.")}</li>
          <li>{tr("מפרסמים לדף בלבד. פרסום לקבוצות חסום.")}</li>
        </ul>
        <button onClick={onConnect} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 text-white font-bold hover:bg-blue-700">
          <Facebook size={16} /> {tr("חיבור פייסבוק / אינסטגרם")}
        </button>
      </div>
    );
  } else if (s === 'select_page') {
    tone = 'bg-blue-50 border-blue-200 text-blue-800';
    title = tr("בחרו את הדף שאליו נפרסם");
    body = (
      <div className="flex flex-wrap gap-2">
        {(status.connection?.pages || []).map((p) => (
          <button key={p.id} disabled={!!busy || p.canPublish === false} onClick={() => onPickPage(p.id)}
            className="px-3 py-2 rounded-xl bg-white border border-blue-200 text-sm font-bold disabled:opacity-40">{p.name}</button>
        ))}
      </div>
    );
  } else if (s === 'connected') {
    tone = 'bg-emerald-50 border-emerald-200 text-emerald-800';
    const c = status.connection || {};
    const g = status.guard || {};
    const lim = g.limits?.perProfile || {};
    title = tr("מחובר לדף {0}", c.selectedPage?.name || '');
    body = (
      <div className="space-y-2">
      {g.killSwitch ? (
        <div className="flex items-center gap-2 rounded-xl bg-rose-100 text-rose-800 px-3 py-2 text-sm font-bold" data-testid="social-killswitch">
          <ShieldAlert size={16} /> {tr("הפרסום לרשתות חסום כרגע בשרת (מתג חירום).")}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {igName(c) ? <span className="inline-flex items-center gap-1" dir="ltr"><Instagram size={14} /> @{igName(c)}</span> : <span>{tr("אין חשבון אינסטגרם מקושר")}</span>}
        <button onClick={onCheck} disabled={!!busy} className="px-3 py-1.5 rounded-lg bg-white border border-emerald-200 font-bold">{tr("בדיקת חיבור")}</button>
        <button onClick={onDisconnect} disabled={!!busy} className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-600 font-bold">{tr("ניתוק")}</button>
      </div>
      {g.usage ? (
        <div className="text-[12px] text-emerald-900/80" data-testid="social-limits">
          {tr("מגבלות בטיחות: {0}/{1} פוסטים בשעה האחרונה · {2}/{3} ב-24 שעות · דקה לפחות בין פוסטים", g.usage.acceptedLastHour ?? 0, lim.acceptedPerHour ?? 5, g.usage.acceptedLast24h ?? 0, lim.acceptedPerDay ?? 15)}
        </div>
      ) : null}
      </div>
    );
  }
  return (
    <div className={`rounded-2xl border p-4 ${tone}`} data-testid="social-connection">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 font-black">
          {s === 'connected' ? <CheckCircle2 size={18} /> : s === 'disabled' || s === 'setup' ? <Lock size={18} /> : s ? <PlugZap size={18} /> : <Loader2 size={18} className="animate-spin" />}
          <span>{title}</span>
        </div>
        {status?.mode === 'mock' ? <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-violet-100 text-violet-700">{tr("מצב הדמיה · בלי Meta אמיתי")}</span> : null}
        {SOCIAL_ENABLED && s && s !== 'pin' && s !== 'disabled' && s !== 'unavailable' ? <button onClick={onLock} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-white/60 text-xs font-bold" title={tr("נעילה")}><Lock size={14} /> {tr("נעילה")}</button> : null}
        {SOCIAL_ENABLED ? <button onClick={onRefresh} className="p-1.5 rounded-lg hover:bg-white/60" title={tr("רענון")}><RefreshCw size={16} /></button> : null}
      </div>
      {body ? <div className="mt-2">{body}</div> : null}
    </div>
  );
}

function Preview({ businessName, message, link, imageUrl, targets }) {
  const text = message || tr("כאן יופיע הטקסט של הפוסט...");
  return (
    <div className="space-y-4">
      {targets.includes('facebook') && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden" data-testid="preview-facebook">
          <div className="flex items-center gap-2 p-3">
            <div className="w-9 h-9 rounded-full bg-orange-500 text-white flex items-center justify-center font-black">{(businessName || 'i')[0]}</div>
            <div><div className="font-bold text-sm text-slate-900">{businessName}</div><div className="text-[11px] text-slate-400">{tr("עכשיו")} · <Facebook size={10} className="inline" /></div></div>
          </div>
          <p className="px-3 pb-3 text-sm text-slate-800 whitespace-pre-wrap break-words">{text}</p>
          {imageUrl ? <img src={imageUrl} alt="" className="w-full max-h-72 object-cover" /> : null}
          {link && !imageUrl ? <div className="mx-3 mb-3 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500 truncate" dir="ltr">{link}</div> : null}
        </div>
      )}
      {targets.includes('instagram') && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden" data-testid="preview-instagram">
          <div className="flex items-center gap-2 p-3">
            <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600 p-0.5"><div className="w-full h-full rounded-full bg-white" /></div>
            <div className="font-bold text-sm text-slate-900">{businessName}</div>
          </div>
          <div className="aspect-[4/5] bg-slate-100 flex items-center justify-center">
            {imageUrl ? <img src={imageUrl} alt="" className="w-full h-full object-cover" /> : <span className="text-xs text-slate-400 flex items-center gap-1"><ImageIcon size={14} /> {tr("לאינסטגרם צריך תמונה.")}</span>}
          </div>
          <p className="p-3 text-sm text-slate-800 whitespace-pre-wrap break-words"><b>{businessName}</b> {text}</p>
        </div>
      )}
      {!targets.length && <div className="text-sm text-slate-400 text-center py-10">{tr("בחרו רשת כדי לראות תצוגה מקדימה")}</div>}
    </div>
  );
}

export default function SocialPublishing() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const messagesTab = searchParams.get('tab') === 'messages';
  const setTab = (tab) => {
    const next = new URLSearchParams(searchParams);
    if (tab === 'messages') next.set('tab', 'messages');
    else next.delete('tab');
    setSearchParams(next, { replace: true });
  };
  const { currentUser } = useAuth();
  const businessId = currentUser?.business_id;
  const businessName = currentUser?.business_name || currentUser?.businessName || 'iCaffe';

  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState(null);
  const [posts, setPosts] = useState([]);
  const [drafts, setDrafts] = useState(loadDrafts);

  const [targets, setTargets] = useState(['facebook', 'instagram']);
  const [message, setMessage] = useState('');
  const [link, setLink] = useState('');
  const [altText, setAltText] = useState('');
  const [imageFile, setImageFile] = useState(null);
  const [imageUrl, setImageUrl] = useState('');
  const [scheduleMode, setScheduleMode] = useState('now');
  const [scheduledAt, setScheduledAt] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [idemKey, setIdemKey] = useState('');
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    const st = await getStatus(businessId);
    setStatus(st);
    if (st.state === 'connected') setPosts(await listPosts(businessId));
  }, [businessId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const onMsg = (e) => {
      if (e.origin !== window.location.origin) return;
      if (e.data?.provider === 'meta') load();
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [load]);
  useEffect(() => () => { if (imageUrl) URL.revokeObjectURL(imageUrl); }, [imageUrl]);

  const connected = status?.state === 'connected';
  const hasIg = !connected || hasInstagram(status?.connection);
  useEffect(() => { if (!hasIg) setTargets((cur) => cur.filter((t) => t !== 'instagram')); }, [hasIg]);
  const isoWhen = scheduleMode === 'later' && scheduledAt ? new Date(scheduledAt).toISOString() : '';
  const problems = useMemo(() => composerProblems({ targets, message, hasImage: !!imageFile, link, scheduleMode, scheduledAt: isoWhen }),
    [targets, message, imageFile, link, scheduleMode, isoWhen]);

  const toggle = (t) => setTargets((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]));
  const onFile = (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (!/^image\//.test(f.type)) { setNote({ tone: 'error', text: tr("אפשר להעלות רק תמונה.") }); return; }
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    setImageFile(f);
    setImageUrl(URL.createObjectURL(f));
  };
  const clearImage = () => { if (imageUrl) URL.revokeObjectURL(imageUrl); setImageFile(null); setImageUrl(''); };

  const saveDraft = () => {
    const d = { id: newIdempotencyKey(), at: new Date().toISOString(), targets, message, link, scheduledAt: isoWhen || null, hasImage: !!imageFile };
    const next = [d, ...drafts].slice(0, 30);
    setDrafts(next);
    try { localStorage.setItem(DRAFTS_KEY, JSON.stringify(next)); } catch { /* storage full */ }
    setNote({ tone: 'ok', text: tr("הטיוטה נשמרה במכשיר.") });
  };
  const loadDraft = (d) => { setTargets(d.targets || []); setMessage(d.message || ''); setLink(d.link || ''); setNote(null); };
  const deleteDraft = (id) => {
    const next = drafts.filter((d) => d.id !== id);
    setDrafts(next);
    try { localStorage.setItem(DRAFTS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };

  const run = async (key, fn) => { setBusy(key); try { await fn(); } finally { setBusy(''); } };

  const publish = () => run('publish', async () => {
    let mediaIds = [];
    if (imageFile) {
      const up = await uploadImage(businessId, imageFile);
      if (!up.ok || !up.data.media) { setNote({ tone: 'error', text: errText(up.data, tr("העלאת התמונה נכשלה.")) }); setConfirming(false); return; }
      mediaIds = [up.data.media.id];
    }
    const { ok, data } = await publishPost(businessId, { idempotencyKey: idemKey, targets, message, link, altText, mediaIds, scheduledAt: isoWhen || undefined });
    if (data.post) {
      const parts = Object.entries(data.post.results || {}).map(([t, r]) => `${t === 'facebook' ? tr("פייסבוק") : tr("אינסטגרם")}: ${resultLabel(r.status)}`);
      setNote({ tone: ok ? 'ok' : 'warn', text: parts.join(' · ') });
      if (ok) { setMessage(''); setLink(''); setAltText(''); clearImage(); }
    } else {
      setNote({ tone: 'error', text: errText(data, tr("הפרסום נכשל.")) });
    }
    setConfirming(false);
    load();
  });

  const noteTone = { ok: 'bg-emerald-50 text-emerald-700 border-emerald-200', warn: 'bg-amber-50 text-amber-800 border-amber-200', error: 'bg-rose-50 text-rose-700 border-rose-200' };

  return (
    <div className="min-h-screen bg-[#F8FAFC] p-4 md:p-6 font-heebo" dir={uiDir()}>
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate('/mode-selection')} className="p-2 hover:bg-slate-100 rounded-full text-slate-700"><ArrowRight size={24} /></button>
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-pink-500 to-orange-400 text-white flex items-center justify-center shadow-lg"><Megaphone size={22} /></div>
          <div>
            <h1 className="text-2xl md:text-3xl font-black text-slate-900">{tr("ניהול סושיאל והודעות")}</h1>
            <p className="text-slate-400 text-sm">{messagesTab ? tr("יתרת SMS ותיבת ההודעות") : tr("פוסטים לפייסבוק ולאינסטגרם של העסק, עם תצוגה מקדימה ואישור לפני פרסום")}</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2" role="tablist" aria-label={tr("ניהול סושיאל והודעות")}>
          <button type="button" role="tab" aria-selected={!messagesTab} data-testid="social-tab-publish"
            onClick={() => setTab('publish')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full border text-sm font-bold ${!messagesTab ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>
            <Share2 size={16} /> {tr("פרסום לרשתות")}
          </button>
          <button type="button" role="tab" aria-selected={messagesTab} data-testid="social-tab-messages"
            onClick={() => setTab('messages')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full border text-sm font-bold ${messagesTab ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>
            <MessageSquare size={16} /> {tr("הודעות ויתרת SMS")}
          </button>
        </div>

        {messagesTab ? (
          <div className="space-y-4" data-testid="social-messages-panel">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-black text-lg text-slate-900">{tr("יתרת הודעות")}</h2>
                <p className="text-sm text-slate-500">{tr("בדיקת קרדיטים ושליחת הודעות מהמסך הקיים")}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <SmsBalanceWidget variant="light" label={tr("יתרת הודעות")} />
                <button type="button" onClick={() => navigate('/super-admin/sms')}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 text-white font-bold">
                  <MessageSquare size={16} /> {tr("פתיחה במסך מלא")}
                </button>
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 overflow-hidden min-h-[70vh] bg-white">
              <SMSDashboard />
            </div>
          </div>
        ) : (
        <>
        <ConnectionCard status={status} busy={busy} onRefresh={load}
          onPin={(pin) => run('pin', async () => {
            let accessToken = '';
            try { accessToken = (await supabase.auth.getSession())?.data?.session?.access_token || ''; } catch { /* kiosk without session */ }
            const r = await createSession(businessId, pin, accessToken);
            setNote(r.ok ? null : { tone: 'error', text: errText(r.data, tr("הכניסה נכשלה.")) });
            load();
          })}
          onLock={() => run('lock', async () => { await endSession(businessId); setPosts([]); setNote(null); load(); })}
          onConnect={() => { if (!startConnect(businessId)) setNote({ tone: 'warn', text: tr("הדפדפן חסם את החלון הקופץ. אפשרו חלונות קופצים ונסו שוב.") }); }}
          onPickPage={(pageId) => run('select', async () => { const r = await selectPage(businessId, pageId); setNote(r.ok ? { tone: 'ok', text: tr("הדף נבחר.") } : { tone: 'error', text: errText(r.data, tr("הבחירה נכשלה.")) }); load(); })}
          onCheck={() => run('check', async () => { const r = await checkConnection(businessId); setNote(r.ok ? { tone: 'ok', text: tr("החיבור תקין.") } : { tone: 'error', text: errText(r.data, tr("הבדיקה נכשלה.")) }); load(); })}
          onDisconnect={() => run('disconnect', async () => { if (!window.confirm(tr("לנתק את פייסבוק ואינסטגרם? הטוקנים יימחקו מהשרת."))) return; await disconnect(businessId); load(); })}
        />

        {note ? <div className={`rounded-xl border px-4 py-2 text-sm font-bold ${noteTone[note.tone] || noteTone.warn}`}>{note.text}</div> : null}

        <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
          <Card className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-black text-lg text-slate-900">{tr("פוסט חדש")}</h2>
              <div className="flex gap-2">
                <button onClick={() => toggle('facebook')} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-sm font-bold ${targets.includes('facebook') ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-500 border-slate-200'}`}><Facebook size={14} /> {tr("פייסבוק")}</button>
                <button onClick={() => toggle('instagram')} disabled={!hasIg} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-sm font-bold disabled:opacity-40 ${targets.includes('instagram') ? 'bg-pink-600 text-white border-pink-600' : 'bg-white text-slate-500 border-slate-200'}`}><Instagram size={14} /> {tr("אינסטגרם")}</button>
              </div>
            </div>
            <div>
              <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={6}
                placeholder={tr("מה חדש בבית הקפה? למשל: מאפה חדש, מבצע בוקר או אירוע ערב")}
                className="w-full rounded-xl border border-slate-200 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
              <div className={`text-[11px] mt-1 ${message.length > IG_CAPTION_MAX ? 'text-rose-600 font-bold' : 'text-slate-400'}`}>{message.length} / {IG_CAPTION_MAX}</div>
            </div>
            <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2">
              <Link2 size={16} className="text-slate-400" />
              <input value={link} onChange={(e) => setLink(e.target.value)} dir="ltr" placeholder="https://" className="flex-1 text-sm outline-none" />
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onFile} />
              <button onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold text-slate-700 hover:bg-slate-50"><ImageIcon size={16} /> {imageFile ? tr("החלפת תמונה") : tr("הוספת תמונה")}</button>
              {imageFile ? <button onClick={clearImage} className="inline-flex items-center gap-1 text-sm text-rose-600 font-bold"><X size={14} /> {tr("הסרה")}</button> : null}
              {imageFile ? <input value={altText} onChange={(e) => setAltText(e.target.value)} placeholder={tr("תיאור התמונה (לנגישות)")} className="flex-1 min-w-[180px] rounded-xl border border-slate-200 px-3 py-2 text-sm" /> : null}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <CalendarClock size={16} className="text-slate-400" />
              <label className="inline-flex items-center gap-1.5 text-sm"><input type="radio" checked={scheduleMode === 'now'} onChange={() => setScheduleMode('now')} /> {tr("לפרסם עכשיו")}</label>
              <label className="inline-flex items-center gap-1.5 text-sm"><input type="radio" checked={scheduleMode === 'later'} onChange={() => setScheduleMode('later')} /> {tr("לתזמן")}</label>
              {scheduleMode === 'later' ? <input type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-1.5 text-sm" /> : null}
            </div>
            {problems.length ? (
              <ul className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-0.5">
                {problems.map((p) => <li key={p} className="flex items-center gap-1"><AlertTriangle size={12} /> {p}</li>)}
              </ul>
            ) : null}
            <div className="flex flex-wrap gap-2 pt-1">
              <button onClick={() => { setIdemKey(newIdempotencyKey()); setConfirming(true); }} disabled={!connected || problems.length > 0 || !!busy}
                title={!connected ? tr("צריך לחבר דף פייסבוק לפני פרסום") : ''}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-500 text-white font-black disabled:opacity-40 disabled:cursor-not-allowed hover:bg-orange-600">
                <Send size={16} /> {scheduleMode === 'later' ? tr("תזמון פוסט") : tr("פרסום")}
              </button>
              <button onClick={saveDraft} disabled={!message.trim() && !imageFile} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 font-bold text-slate-700 disabled:opacity-40"><FileText size={16} /> {tr("שמירת טיוטה")}</button>
            </div>
          </Card>

          <div className="space-y-2">
            <h3 className="font-black text-slate-700 text-sm">{tr("תצוגה מקדימה")}</h3>
            <Preview businessName={businessName} message={message} link={link} imageUrl={imageUrl} targets={targets} />
          </div>
        </div>

        <Card>
          <h2 className="font-black text-lg text-slate-900 mb-3">{tr("היסטוריית פוסטים")}</h2>
          {connected && posts.length ? (
            <ul className="divide-y divide-slate-100">
              {posts.map((p) => (
                <li key={p.id} className="py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm text-slate-800 line-clamp-2">{p.message || '—'}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{fmtWhen(p.scheduledAt || p.createdAt)} · {Object.entries(p.results || {}).map(([t, r]) => `${t === 'facebook' ? tr("פייסבוק") : tr("אינסטגרם")}: ${resultLabel(r.status)}`).join(' · ')}</div>
                  </div>
                  {Object.values(p.results || {}).some((r) => r.status === 'scheduled' || r.status === 'queued') ? (
                    <button onClick={() => run(`cancel-${p.id}`, async () => { if (!window.confirm(tr("לבטל את הפוסט המתוזמן? הוא לא יתפרסם."))) return; const r = await cancelScheduled(businessId, p.id); setNote(r.ok ? { tone: 'ok', text: tr("התזמון בוטל. הפוסט לא יתפרסם.") } : { tone: 'error', text: errText(r.data, tr("הביטול נכשל.")) }); load(); })}
                      className="text-xs font-bold text-rose-600 shrink-0">{tr("ביטול תזמון")}</button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-slate-400">{connected ? tr("עוד לא פורסמו פוסטים.") : tr("ההיסטוריה תופיע כאן אחרי חיבור הדף.")}</p>}

          <h3 className="font-black text-slate-700 text-sm mt-5 mb-2">{tr("טיוטות במכשיר")} ({drafts.length})</h3>
          {drafts.length ? (
            <ul className="divide-y divide-slate-100">
              {drafts.map((d) => (
                <li key={d.id} className="py-2 flex items-center justify-between gap-3">
                  <button onClick={() => loadDraft(d)} className="min-w-0 text-start">
                    <div className="text-sm text-slate-800 truncate">{d.message || '—'}</div>
                    <div className="text-[11px] text-slate-400">{fmtWhen(d.at)}</div>
                  </button>
                  <button onClick={() => deleteDraft(d.id)} className="p-1.5 text-slate-400 hover:text-rose-600" title={tr("מחיקת טיוטה")}><Trash2 size={14} /></button>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-slate-400">{tr("אין טיוטות שמורות.")}</p>}
        </Card>
        </>
        )}
      </div>

      {confirming ? (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" role="dialog">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3" dir={uiDir()}>
            <h3 className="font-black text-lg">{tr("לאשר פרסום?")}</h3>
            <p className="text-sm text-slate-600">{scheduleMode === 'later' ? tr("הפוסט יתוזמן ל-{0} ב: {1}", fmtWhen(isoWhen), targets.map((t) => (t === 'facebook' ? tr("פייסבוק") : tr("אינסטגרם"))).join(' + ')) : tr("הפוסט יפורסם עכשיו ב: {0}", targets.map((t) => (t === 'facebook' ? tr("פייסבוק") : tr("אינסטגרם"))).join(' + '))}</p>
            <div className="text-sm bg-slate-50 rounded-xl p-3 max-h-40 overflow-auto whitespace-pre-wrap">{message}</div>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setConfirming(false)} className="px-4 py-2 rounded-xl border border-slate-200 font-bold">{tr("ביטול")}</button>
              <button onClick={publish} disabled={busy === 'publish'} className="px-4 py-2 rounded-xl bg-orange-500 text-white font-black inline-flex items-center gap-2">
                {busy === 'publish' ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} {tr("כן, לפרסם")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

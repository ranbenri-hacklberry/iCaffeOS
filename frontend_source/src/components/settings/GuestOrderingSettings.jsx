/**
 * Settings → הזמנות אורחים. Two switches + the guest-reachable base URL + printable table QR codes.
 * The table QR is ONE url for staff and guests (see waiter/floor/tableQr.tableUrl); the staff device-pairing QR is separate.
 */
import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { tr } from '@/lib/i18n/tr';
import { supabase } from '@/lib/supabase';
import { createSettingsRemote } from '@/lib/devices/deviceRegistry';
import { loadFloorLayout } from '@/waiter/layoutSource';
import { cleanBase, ensureTableCodes, normalizeGuestSettings, guestTableUrl, loadGuestSettingsLocal, loadGuestSettings, saveGuestSettings } from '@/guest/guestConfig';

function Switch({ on, onChange, id, label, hint, disabled }) {
  return (
    <label className={`flex items-start justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 ${disabled ? 'opacity-50' : ''}`}>
      <span><b className="block text-sm">{label}</b><span className="text-xs text-slate-500">{hint}</span></span>
      <button type="button" role="switch" aria-checked={on} data-testid={id} disabled={disabled} onClick={() => onChange(!on)}
        className={`relative mt-1 h-7 w-12 shrink-0 rounded-full transition ${on ? 'bg-emerald-500' : 'bg-slate-300'}`}>
        <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${on ? 'start-[22px]' : 'start-0.5'}`} />
      </button>
    </label>
  );
}

export default function GuestOrderingSettings({ businessId, remote: remoteProp, layoutLoader = loadFloorLayout }) {
  const remote = useMemo(() => remoteProp ?? createSettingsRemote(supabase), [remoteProp]);
  const [s, setS] = useState(() => loadGuestSettingsLocal(businessId));
  const [layout, setLayout] = useState(null);
  const [qr, setQr] = useState({});
  const [baseDraft, setBaseDraft] = useState('');
  useEffect(() => { loadGuestSettings(businessId, remote).then((v) => { setS(v); setBaseDraft(v.base_url); }); }, [businessId, remote]);
  useEffect(() => { layoutLoader(businessId).then(setLayout).catch(() => setLayout(null)); }, [businessId, layoutLoader]);

  // set state synchronously (never from an async result: two quick toggles must not overwrite each other)
  const persist = async (next) => { const nz = normalizeGuestSettings(next); setS(nz); await saveGuestSettings(businessId, remote, nz); };
  const tables = layout?.tables || [];
  const rooms = layout?.rooms || [];
  const missing = tables.some((t) => !s.table_codes[t.id]);
  useEffect(() => { if (s.enabled && tables.length && missing) persist(ensureTableCodes(s, tables)); }, [s.enabled, tables.length, missing]); // eslint-disable-line react-hooks/exhaustive-deps

  const urls = useMemo(() => Object.fromEntries(tables.filter((t) => s.table_codes[t.id]).map((t) => [t.id, guestTableUrl(s, t)])), [s, tables]);
  useEffect(() => {
    let alive = true;
    Promise.all(Object.entries(urls).map(async ([id, u]) => [id, await QRCode.toDataURL(u, { width: 220, margin: 1, errorCorrectionLevel: 'M' })]))
      .then((e) => { if (alive) setQr(Object.fromEntries(e)); }).catch(() => {});
    return () => { alive = false; };
  }, [urls]);

  const baseOk = !baseDraft || !!cleanBase(baseDraft);
  return (
    <section className="flex flex-col gap-3" data-testid="guest-settings" dir="rtl">
      <h3 className="text-base font-extrabold">{tr('הזמנות אורחים (QR על השולחן)')}</h3>
      <Switch id="guest-enabled" on={s.enabled} onChange={(v) => persist({ ...s, enabled: v, payment_enabled: v ? s.payment_enabled : false })}
        label={tr('לאפשר לאורחים להזמין מהטלפון')} hint={tr('כבוי: האורח רואה תפריט בלבד. דלוק: האורח שולח טיוטת הזמנה למלצר.')} />
      <Switch id="guest-payment" on={s.payment_enabled} disabled={!s.enabled} onChange={(v) => persist({ ...s, payment_enabled: v })}
        label={tr('לאפשר תשלום מהטלפון')} hint={tr('אחרי שהמלצר אישר את ההזמנה. כרגע במצב בדיקה בלבד, בלי חיוב אמיתי.')} />
      <Switch id="guest-require-open" on={s.require_open_session} disabled={!s.enabled} onChange={(v) => persist({ ...s, require_open_session: v })}
        label={tr('להזמין רק אחרי שהצוות פתח את השולחן')} hint={tr('דלוק (מומלץ): אורח יכול להזמין רק כשהמארחת הושיבה או שהמלצר פתח את השולחן. כבוי: הסריקה הראשונה פותחת את הביקור.')} />
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <label className="text-sm font-bold" htmlFor="guest-base">{tr('כתובת אתר לאורחים (לא חובה)')}</label>
        <p className="text-xs text-slate-500">{tr('הכתובת שמודפסת בקוד ה-QR. חייבת להיות נגישה לאורחים (Wi-Fi אורחים / סלולרי). ריק = הכתובת הנוכחית (רשת העסק, לבדיקות).')}</p>
        <div className="mt-2 flex gap-2">
          <input id="guest-base" data-testid="guest-base" dir="ltr" value={baseDraft} onChange={(e) => setBaseDraft(e.target.value)} placeholder="https://order.example.com" className="h-11 flex-1 rounded-xl border border-slate-200 px-3 text-sm" />
          <button type="button" data-testid="guest-base-save" disabled={!baseOk} onClick={() => persist({ ...s, base_url: cleanBase(baseDraft) })} className="h-11 rounded-xl bg-slate-900 px-4 text-sm font-bold text-white disabled:opacity-40">{tr('שמירה')}</button>
        </div>
        {!baseOk && <p className="mt-1 text-xs font-bold text-red-600">{tr('כתובת לא תקינה (http/https בלבד)')}</p>}
      </div>
      {s.enabled || true ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-4" data-testid="guest-qr-list">
          <b className="text-sm">{tr('קודי QR לשולחנות')}</b>
          <p className="text-xs text-slate-500">{tr('קוד קבוע וקצר לכל שולחן (כתובת /t/קוד): במכשיר צוות מחובר הוא פותח את השולחן, בטלפון של אורח הוא פותח את התפריט. הוא לא מאפשר הזמנה בלי ביקור פתוח.')}</p>
          {!tables.length && <p className="mt-2 text-xs text-slate-400">{tr('אין עדיין מפת שולחנות.')}</p>}
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {tables.map((t) => (
              <div key={t.id} className="flex flex-col items-center gap-1 rounded-xl border border-slate-100 p-2" data-testid={`guest-qr-${t.code}`}>
                {qr[t.id] ? <img src={qr[t.id]} alt={`QR ${t.code}`} width="140" height="140" /> : <div className="h-[140px] w-[140px] rounded bg-slate-100" />}
                <b className="text-sm">{tr('שולחן')} {t.code}</b>
                <span className="text-[11px] text-slate-400">{rooms.find((r) => r.id === t.roomId)?.name}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}

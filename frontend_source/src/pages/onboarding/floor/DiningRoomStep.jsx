/**
 * Onboarding step "חדר האוכל" (optional): privacy checklist, side-angle style photo(s) of the EMPTY room,
 * the to-scale floor-plan editor, validation and an explicit owner/manager approval.
 * Everything stays local: the layout is saved through floorPersistence (loopback service or local mock),
 * the photo is stripped of metadata before it is stored, and the optional FLUX redraw runs on the local
 * ComfyUI through the loopback floor-setup service only. Nothing here calls a cloud service.
 */
import { useEffect, useMemo, useState } from 'react';
import { tr } from '@/lib/i18n/tr';
import FloorPlanEditor, { errText } from './FloorPlanEditor';
import { emptyLayout, validateLayout, approveLayout, canManageFloor, roomSketchSvg } from './floorModel';
import { pickPersistence, API_BASE } from './floorPersistence';
import TableQrSheet from './TableQrSheet';
import TableMapView from './TableMapView';
import ArtAlignmentStep from './ArtAlignmentStep';
import { newArt } from './artAlignment';
import { applyProposal, proposalSummary } from './photoProposal';

export const PRIVACY_ITEMS = [
  { id: 'empty', text: 'החדר ריק: אין אורחים ואין עובדים בתמונה' },
  { id: 'noFaces', text: 'אין פנים, השתקפויות של אנשים או תמונות של אנשים על הקירות' },
  { id: 'noScreens', text: 'אין מסכים (טלוויזיה, קופה, טלפון) שמראים אנשים או פרטים אישיים' },
  { id: 'noPersonal', text: 'אין מידע אישי או פרטי תשלום קריאים' },
];
export const MAX_PHOTOS = 2; // per seating zone
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

/** Render a room's clean sketch (no text) to PNG bytes in the browser, for the local FLUX redraw. */
export async function sketchPngBytes(layout, roomId) {
  const svg = roomSketchSvg(layout, roomId, { labels: false, scaleBar: false });
  const img = new Image();
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await new Promise((ok, fail) => { img.onload = ok; img.onerror = fail; img.src = url; });
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  c.getContext('2d').drawImage(img, 0, 0);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

export default function DiningRoomStep({ businessId, user, persistence: injected, onSkip, onDone }) {
  const [persistence, setPersistence] = useState(injected || null);
  const [layout, setLayout] = useState(emptyLayout());
  const [checks, setChecks] = useState({});
  const [photos, setPhotos] = useState([]);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [photoRoomId, setPhotoRoomId] = useState('');
  const [panel, setPanel] = useState(null); // 'qr' | 'map' | null
  const [opened, setOpened] = useState(null);
  const [alignRoomId, setAlignRoomId] = useState(null);
  const [proposal, setProposal] = useState(null); // { roomId, proposal, notes, size }
  const [sizeM, setSizeM] = useState({ l: '', w: '' });
  const canApprove = canManageFloor(user);
  const allChecked = PRIVACY_ITEMS.every((i) => checks[i.id]);
  const validation = useMemo(() => validateLayout(layout), [layout]);
  const photoRoom = layout.rooms.find((r) => r.id === photoRoomId) || layout.rooms[0] || null;
  const zonePhotos = (rid) => photos.filter((p) => p.roomId === rid);

  useEffect(() => {
    let alive = true;
    (async () => {
      const p = injected || (await pickPersistence());
      if (!alive) return;
      setPersistence(p);
      const saved = await p.load(businessId).catch(() => null);
      if (alive && saved) setLayout(saved);
      const ph = await p.listPhotos(businessId).catch(() => []);
      if (alive) setPhotos(ph);
    })();
    return () => { alive = false; };
  }, [businessId, injected]);

  const onPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !persistence) return;
    if (!allChecked) { setMsg({ kind: 'error', text: tr('צריך לאשר את כל סעיפי הפרטיות לפני העלאה') }); return; }
    if (!photoRoom) { setMsg({ kind: 'error', text: tr('קודם מוסיפים אזור ישיבה') }); return; }
    if (zonePhotos(photoRoom.id).length >= MAX_PHOTOS) { setMsg({ kind: 'error', text: tr('אפשר עד {0} תמונות לכל אזור', MAX_PHOTOS) }); return; }
    if (file.size > MAX_PHOTO_BYTES) { setMsg({ kind: 'error', text: tr('הקובץ גדול מדי') }); return; }
    try {
      setBusy(true);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const rec = await persistence.savePhoto(businessId, bytes, { roomId: photoRoom.id });
      setPhotos((p) => [...p, { ...rec, roomId: photoRoom.id }]);
      setMsg({ kind: 'ok', text: tr('התמונה נשמרה מקומית, בלי נתוני מיקום ומטא-דאטה') });
    } catch (err) {
      setMsg({ kind: 'error', text: err?.code === 'unsupported_image' ? tr('רק JPG או PNG') : tr('שמירת התמונה נכשלה') });
    } finally { setBusy(false); }
  };

  const save = async (next = layout) => {
    if (!persistence) return;
    setBusy(true);
    try { await persistence.save(businessId, next); setMsg({ kind: 'ok', text: tr('הטיוטה נשמרה') }); } catch { setMsg({ kind: 'error', text: tr('השמירה נכשלה') }); } finally { setBusy(false); }
  };

  const approve = async () => {
    const res = approveLayout(layout, { approvedBy: user?.name || user?.email || user?.id, canApprove });
    if (res.error) { setMsg({ kind: 'error', text: res.error === 'not_allowed' ? tr('רק בעלים או מנהל יכולים לאשר') : tr('יש שגיאות שצריך לתקן לפני אישור') }); return; }
    setLayout(res.layout);
    await save(res.layout);
    setMsg({ kind: 'ok', text: tr('מפת השולחנות אושרה') });
  };

  const redraw = async (roomId) => {
    if (persistence?.kind !== 'http') { setMsg({ kind: 'error', text: tr('הציור מחדש זמין רק כששירות ההקמה המקומי פועל') }); return; }
    try {
      setBusy(true);
      const sketch = await sketchPngBytes(layout, roomId);
      const res = await fetch(`${API_BASE}/redraw?business=${encodeURIComponent(businessId)}&room=${encodeURIComponent(roomId)}&photo=${encodeURIComponent(zonePhotos(roomId)[0]?.photoId || '')}`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: sketch });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'redraw_failed');
      const art = newArt(body.art, layout, roomId, artUrl(body.art.artId));
      const next = { ...layout, rooms: layout.rooms.map((r) => (r.id === roomId ? { ...r, art } : r)) };
      setLayout(next); await persistence.save(businessId, next).catch(() => {});
      setAlignRoomId(roomId);
      setMsg({ kind: 'ok', text: tr('נוצר איור מוצע. הוא ממתין לבדיקת יישור מושבים ולאישור אנושי.') });
    } catch { setMsg({ kind: 'error', text: tr('הציור מחדש נכשל') }); } finally { setBusy(false); }
  };

  /** Local vision model proposes the zone's tables from its side photo, at the room size the owner confirmed. */
  const detect = async () => {
    if (persistence?.kind !== 'http') { setMsg({ kind: 'error', text: tr('הזיהוי מהתמונה זמין רק כששירות ההקמה המקומי פועל') }); return; }
    const room = photoRoom; const ph = room && zonePhotos(room.id)[0];
    if (!ph) { setMsg({ kind: 'error', text: tr('קודם מעלים תמונה לאזור') }); return; }
    const lengthCm = Math.round(Number(String(sizeM.l || room.lengthCm / 100).replace(',', '.')) * 100);
    const widthCm = Math.round(Number(String(sizeM.w || room.widthCm / 100).replace(',', '.')) * 100);
    try {
      setBusy(true);
      await persistence.save(businessId, layout);
      const res = await fetch(`${API_BASE}/detect?business=${encodeURIComponent(businessId)}&room=${encodeURIComponent(room.id)}&photo=${encodeURIComponent(ph.photoId)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lengthCm, widthCm }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'detect_failed');
      setProposal({ roomId: room.id, proposal: body.proposal, notes: body.notes, size: { lengthCm: body.room.lengthCm, widthCm: body.room.widthCm } });
    } catch { setMsg({ kind: 'error', text: tr('הזיהוי מהתמונה נכשל') }); } finally { setBusy(false); }
  };
  const applyDetected = () => {
    const next = applyProposal(layout, proposal.roomId, proposal.proposal, proposal.size);
    setLayout(next); setProposal(null);
    setMsg({ kind: 'ok', text: tr('ההצעה הוחלה. בדקו ותקנו בעורך: מספרים, מושבים ומיקומים הם הערכה.') });
  };

  const artUrl = (artId) => `${API_BASE}/art?business=${encodeURIComponent(businessId)}&art=${encodeURIComponent(artId)}`;
  const onAlignLayout = (next) => { setLayout(next); persistence?.save(businessId, next).catch(() => {}); };
  /** Masked local FLUX inpaint of the changed region (loopback service). */
  const inpaint = persistence?.kind === 'http' ? async ({ roomId, artId, regions, sketchPng }) => {
    await persistence.save(businessId, layout);
    let bin = ''; for (const b of sketchPng) bin += String.fromCharCode(b);
    const res = await fetch(`${API_BASE}/inpaint?business=${encodeURIComponent(businessId)}&room=${encodeURIComponent(roomId)}&art=${encodeURIComponent(artId)}&photo=${encodeURIComponent(zonePhotos(roomId)[0]?.photoId || '')}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sketchPngB64: btoa(bin), regions }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'inpaint_failed');
    return { artId: body.art.artId, url: artUrl(body.art.artId) };
  } : null;
  const artRooms = layout.rooms.filter((r) => r.art);
  const alignRoom = artRooms.find((r) => r.id === alignRoomId) || artRooms[0] || null;

  const tableName = (id) => layout.tables.find((t) => t.id === id)?.code || '?';

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4 p-4" data-testid="dining-room-step">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-2xl font-black">{tr('חדר האוכל')}</h2>
          <p className="text-sm text-slate-500">{tr('שלב אופציונלי: שרטוט החדרים והשולחנות בקנה מידה אמיתי. השרטוט הוא מקור האמת למפת השולחנות.')}</p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span data-testid="layout-status" className={`rounded-full px-3 py-1 font-bold ${layout.status === 'approved' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
            {layout.status === 'approved' ? tr('מאושר') : tr('טיוטה')}
          </span>
          <span className="text-slate-400">{persistence?.kind === 'http' ? tr('שמירה: שירות מקומי') : tr('שמירה: מצב הדגמה בדפדפן')}</span>
        </div>
      </header>

      {/* Privacy + style photo */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4" data-testid="privacy-section">
        <h3 className="mb-1 font-bold">{tr('תמונת סגנון מהצד לכל אזור (אופציונלי, עד 2 לאזור)')}</h3>
        <p className="mb-2 text-xs text-slate-500">{tr('התמונה משמשת רק כהשראה לסגנון בציור המפה. היא נשמרת אצלך במחשב, לא נשלחת לענן ולא מוצגת למארחת.')}</p>
        <ul className="mb-3 flex flex-col gap-1">
          {PRIVACY_ITEMS.map((i) => (
            <li key={i.id}>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" data-testid={`privacy-${i.id}`} checked={!!checks[i.id]} onChange={(e) => setChecks({ ...checks, [i.id]: e.target.checked })} />
                {tr(i.text)}
              </label>
            </li>
          ))}
        </ul>
        {layout.rooms.length > 0 && (
          <select data-testid="photo-zone" className="me-2 rounded-lg border px-2 py-1 text-sm" value={photoRoom?.id || ''} onChange={(e) => setPhotoRoomId(e.target.value)}>
            {layout.rooms.map((r) => <option key={r.id} value={r.id}>{r.name} ({zonePhotos(r.id).length}/{MAX_PHOTOS})</option>)}
          </select>
        )}
        <label className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-bold ${allChecked && photoRoom && zonePhotos(photoRoom.id).length < MAX_PHOTOS ? 'cursor-pointer bg-indigo-600 text-white' : 'cursor-not-allowed bg-slate-200 text-slate-500'}`}>
          {tr('העלאת תמונה')}
          <input data-testid="photo-input" type="file" accept="image/jpeg,image/png" className="hidden" disabled={!allChecked || busy || !photoRoom || zonePhotos(photoRoom.id).length >= MAX_PHOTOS} onChange={onPhoto} />
        </label>
        <span className="ms-3 text-xs text-slate-500" data-testid="photo-count">{tr('{0} תמונות נשמרו', photos.length)}</span>
      </section>

      {photoRoom && zonePhotos(photoRoom.id).length > 0 && (
        <section className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4" data-testid="detect-section">
          <h3 className="mb-1 font-bold">{tr('הצעת שרטוט מהתמונה (מודל מקומי)')}: {photoRoom.name}</h3>
          <p className="mb-2 text-xs text-slate-500">{tr('מודל ראייה שרץ במחשב שלך מזהה שולחנות, ספסלים, בר ודלת מטבח ומציע שרטוט בס״מ. קודם מאשרים מידות חדר משוערות.')}</p>
          <div className="flex flex-wrap items-end gap-2 text-sm">
            <label className="flex flex-col">{tr('רוחב (מ׳)')}<input data-testid="detect-l" dir="ltr" className="w-24 rounded-lg border px-2 py-1" placeholder={String(photoRoom.lengthCm / 100)} value={sizeM.l} onChange={(e) => setSizeM({ ...sizeM, l: e.target.value })} /></label>
            <label className="flex flex-col">{tr('עומק (מ׳)')}<input data-testid="detect-w" dir="ltr" className="w-24 rounded-lg border px-2 py-1" placeholder={String(photoRoom.widthCm / 100)} value={sizeM.w} onChange={(e) => setSizeM({ ...sizeM, w: e.target.value })} /></label>
            <button type="button" data-testid="detect-run" disabled={busy} onClick={detect} className="rounded-lg bg-indigo-600 px-3 py-1.5 font-bold text-white disabled:opacity-40">{busy ? tr('מזהה…') : tr('אישור מידות וזיהוי')}</button>
          </div>
          {proposal && (() => { const sm = proposalSummary(proposal.proposal); return (
            <div className="mt-3 rounded-xl bg-white p-3 text-sm" data-testid="detect-result">
              <p><b>{tr('זוהו')}:</b> {tr('{0} שולחנות ({1} מושבים), {2} תאי ספסל', sm.tables, sm.seats, sm.booths)}{sm.benches ? ` · ${tr('{0} ספסלים', sm.benches)}` : ''}{sm.bar ? ` · ${tr('בר עם {0} כיסאות', sm.stools)}` : ''}{sm.door ? ` · ${tr('דלת מטבח')}` : ''}</p>
              <div className="mt-2 flex gap-2">
                <button type="button" data-testid="detect-apply" onClick={applyDetected} className="rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white">{tr('החלה על האזור ועריכה')}</button>
                <button type="button" onClick={() => setProposal(null)} className="rounded-lg border px-3 py-1.5">{tr('ביטול')}</button>
              </div>
            </div>
          ); })()}
        </section>
      )}

      <FloorPlanEditor layout={layout} onChange={setLayout} readOnly={!canApprove && layout.status === 'approved'} />

      {alignRoom && (
        <div className="flex flex-col gap-2" data-testid="alignment-wrap">
          {artRooms.length > 1 && (
            <div className="flex gap-2">{artRooms.map((r) => <button key={r.id} type="button" data-testid={`align-zone-${r.name}`} onClick={() => setAlignRoomId(r.id)} className={`rounded-full px-4 py-1.5 text-sm font-bold ${r.id === alignRoom.id ? 'bg-slate-900 text-white' : 'bg-slate-100'}`}>{r.name}</button>)}</div>
          )}
          <ArtAlignmentStep key={alignRoom.id} layout={layout} roomId={alignRoom.id} onLayout={onAlignLayout} canApprove={canApprove} approver={user?.name || user?.email || 'owner'} inpaint={inpaint} sketchPng={sketchPngBytes} busy={busy} />
        </div>
      )}

      {/* Validation + actions */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4" data-testid="validation">
        {validation.blocking.length === 0 && validation.warnings.length === 0 && <p className="text-sm text-emerald-700">{tr('אין שגיאות')}</p>}
        <ul className="text-sm">
          {validation.blocking.map((b, i) => <li key={`b${i}`} className="text-red-600">• {errText(b.code)}{b.tableId ? ` (${tableName(b.tableId)})` : ''}</li>)}
          {validation.warnings.map((w, i) => <li key={`w${i}`} className="text-amber-600">• {errText(w.code)} ({tableName(w.tableId)}, {tableName(w.otherId)})</li>)}
        </ul>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" data-testid="save-draft" disabled={busy} onClick={() => save()} className="rounded-lg border px-3 py-1.5 text-sm font-bold">{tr('שמירת טיוטה')}</button>
          <button type="button" data-testid="approve" disabled={busy || !canApprove || !validation.ok} onClick={approve} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-bold text-white disabled:opacity-40">{tr('אישור המפה (בעלים/מנהל)')}</button>
          {layout.rooms.map((r) => (
            <button key={r.id} type="button" data-testid={`redraw-${r.name}`} disabled={busy || !validation.ok} onClick={() => redraw(r.id)} className="rounded-lg border border-indigo-300 px-3 py-1.5 text-sm text-indigo-700 disabled:opacity-40">{tr('ציור מפה מאויר (FLUX מקומי): {0}', r.name)}</button>
          ))}
          <button type="button" data-testid="open-qr" disabled={!layout.tables.length} onClick={() => setPanel(panel === 'qr' ? null : 'qr')} className="rounded-lg border px-3 py-1.5 text-sm disabled:opacity-40">{tr('מדבקות QR')}</button>
          <button type="button" data-testid="open-map" disabled={!layout.tables.length} onClick={() => setPanel(panel === 'map' ? null : 'map')} className="rounded-lg border px-3 py-1.5 text-sm disabled:opacity-40">{tr('תצוגת מפת מלצרים')}</button>
          {onSkip && <button type="button" onClick={onSkip} className="ms-auto rounded-lg px-3 py-1.5 text-sm text-slate-500">{tr('דילוג')}</button>}
          {onDone && layout.status === 'approved' && <button type="button" onClick={onDone} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-bold text-white">{tr('סיום')}</button>}
        </div>
        {!canApprove && <p className="mt-2 text-xs text-slate-500">{tr('רק בעלים או מנהל יכולים לאשר את המפה.')}</p>}
        {panel === 'qr' && <div className="mt-4"><TableQrSheet layout={layout} businessId={businessId} onClose={() => setPanel(null)} /></div>}
        {panel === 'map' && (
          <div className="mt-4 max-w-3xl">
            <TableMapView layout={layout} businessId={businessId} onOpenTable={(t, { via }) => setOpened({ code: t.code, via })} />
            {opened && <p data-testid="opened-table" className="mt-2 text-sm font-bold text-indigo-700">{tr('נפתחה הזמנה לשולחן {0} ({1})', opened.code, opened.via === 'qr' ? tr('סריקה') : tr('הקשה'))}</p>}
          </div>
        )}
        {msg && <p data-testid="step-msg" className={`mt-2 text-sm ${msg.kind === 'error' ? 'text-red-600' : 'text-emerald-700'}`}>{msg.text}</p>}
      </section>
    </div>
  );
}

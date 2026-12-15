/**
 * Seat-alignment gate + "edit on the illustration" for one seating zone (Chapter 10 seating).
 *  - The proposed FLUX illustration is shown with a hotspot for every table (from the editor's cm geometry).
 *  - ALIGN: the owner drags / nudges each hotspot onto the table drawn in the picture and confirms it.
 *    The picture can be approved only when every table is confirmed (alignmentGate).
 *  - EDIT: tap a table -> change seats, rotate, move, delete, or add a table. The floor model changes first
 *    (still the source of truth); then "update this area" regenerates ONLY the changed region with local
 *    masked FLUX inpainting (service /inpaint), everything outside stays pixel-identical. The edited table
 *    must be re-confirmed on the new picture.
 * All local: the picture comes from and goes to the loopback floor-setup service. No cloud.
 */
import { useMemo, useRef, useState } from 'react';
import { tr } from '@/lib/i18n/tr';
import { footprint, seatPositions, setSeats, rotate90, moveTable, createTable, TABLE_PRESETS, markEdited, roomSketchSvg } from './floorModel';
import { alignmentGate, approveArt, confirmAll, confirmTable, hotspot, nudge, placeHotspot, roomHash } from './artAlignment';

const RING = { ok: '#16a34a', todo: '#f59e0b', sel: '#4f46e5', changed: '#db2777' };
const STEP = 5;

function svgPoint(svg, e) {
  const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY;
  const m = svg.getScreenCTM();
  return m ? p.matrixTransform(m.inverse()) : { x: 0, y: 0 };
}

/** Footprint incl. seats (cm) of a table, for the inpaint region. */
const regionOf = (t) => { const { fw, fd } = footprint(t); return { x: t.x, y: t.y, fw, fd }; };

export default function ArtAlignmentStep({ layout, roomId, onLayout, canApprove = true, approver = 'owner', inpaint, sketchPng, busy: extBusy = false }) {
  const room = layout.rooms.find((r) => r.id === roomId);
  const art = room?.art;
  const tables = useMemo(() => layout.tables.filter((t) => t.roomId === roomId), [layout.tables, roomId]);
  const [sel, setSel] = useState(null);
  const [mode, setMode] = useState('align'); // 'align' | 'edit'
  const [changed, setChanged] = useState({}); // tableId -> [old region, ...] waiting for the picture to be updated
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const drag = useRef(null);
  const svgRef = useRef(null);
  if (!room || !art) return null;

  const pendingEdit = Object.keys(changed).length > 0;
  const gate = alignmentGate(art, layout, roomId);
  const setArt = (a) => onLayout({ ...layout, rooms: layout.rooms.map((r) => (r.id === roomId ? { ...r, art: a } : r)) });
  const selT = tables.find((t) => t.id === sel) || null;
  const done = tables.filter((t) => art.confirmed?.[t.id]).length;

  // ---- model edits (EDIT mode) ----
  // any geometry edit demotes the picture to 'proposed': it no longer matches until the area is redrawn + re-confirmed
  const demote = (l) => ({ ...l, rooms: l.rooms.map((r) => (r.id === roomId && r.art ? { ...r, art: { ...r.art, status: 'proposed', approvedBy: null, approvedAt: null } } : r)) });
  const editTable = (t, fn) => {
    const next = fn(t);
    const old = changed[t.id] || [regionOf(t)];
    const tablesNext = next ? layout.tables.map((x) => (x.id === t.id ? next : x)) : layout.tables.filter((x) => x.id !== t.id);
    setChanged({ ...changed, [t.id]: old });
    if (!next) setSel(null);
    onLayout(demote(markEdited({ ...layout, tables: tablesNext })));
  };
  const addTable = () => {
    const code = String(Math.max(0, ...layout.tables.map((t) => Number(t.code) || 0)) + 1);
    const t = createTable(TABLE_PRESETS[0], room, { code });
    setChanged({ ...changed, [t.id]: [] });
    setSel(t.id);
    onLayout(demote(markEdited({ ...layout, tables: [...layout.tables, t] })));
  };

  const updatePicture = async () => {
    if (!inpaint) { setMsg({ kind: 'error', text: tr('עדכון האיור זמין רק כששירות ההקמה המקומי פועל') }); return; }
    const regions = Object.entries(changed).flatMap(([id, olds]) => { const now = layout.tables.find((t) => t.id === id); return [...olds, ...(now ? [regionOf(now)] : [])]; });
    try {
      setBusy(true);
      const rec = await inpaint({ roomId, artId: art.artId, regions, sketchPng: await sketchPng(layout, roomId) });
      // new picture: keep the other tables' nudges and confirmations, the edited ones start at 0 and unconfirmed
      const offsets = { ...art.offsets }; const confirmed = { ...art.confirmed };
      for (const id of Object.keys(changed)) { delete offsets[id]; delete confirmed[id]; }
      setArt({ ...art, artId: rec.artId, url: rec.url, status: 'proposed', roomHash: roomHash(layout, roomId), offsets, confirmed, approvedBy: null, approvedAt: null, baseArtId: art.artId });
      setChanged({});
      setMsg({ kind: 'ok', text: tr('האזור עודכן באיור. שאר התמונה נשארה כמו שהיא. אשרו את השולחן ששונה.') });
    } catch { setMsg({ kind: 'error', text: tr('עדכון האיור נכשל') }); } finally { setBusy(false); }
  };

  // ---- drag (ALIGN: moves the hotspot; EDIT: moves the table itself) ----
  const onDown = (e, t) => { e.stopPropagation(); setSel(t.id); drag.current = { id: t.id, moved: false }; e.currentTarget.setPointerCapture?.(e.pointerId); };
  const onMove = (e) => {
    const d = drag.current; if (!d || !svgRef.current) return;
    const p = svgPoint(svgRef.current, e); const t = tables.find((x) => x.id === d.id); if (!t) return;
    d.moved = true; d.p = p;
    if (mode === 'align') setArt(placeHotspot(art, t, room, p.x, p.y));
  };
  const onUp = () => {
    const d = drag.current; drag.current = null;
    if (d?.moved && mode === 'edit' && d.p) { const t = tables.find((x) => x.id === d.id); if (t) editTable(t, (x) => moveTable(x, room, d.p.x, d.p.y)); }
  };

  const approve = () => {
    const r = approveArt(art, layout, roomId, { approvedBy: approver, canApprove });
    if (r.error) { setMsg({ kind: 'error', text: r.error === 'not_allowed' ? tr('רק בעלים או מנהל יכולים לאשר') : r.error === 'stale' ? tr('השולחנות השתנו אחרי שהאיור נוצר. עדכנו את האיור קודם.') : tr('נשארו שולחנות לאישור: {0}', r.gate.pending.join(', ')) }); return; }
    setArt(r.art);
    setMsg({ kind: 'ok', text: tr('האיור אושר. הוא יופיע במפת המארחת והמלצרים.') });
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4" data-testid="art-alignment" dir="rtl">
      <header className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="text-lg font-black">{tr('בדיקת יישור: {0}', room.name)}</h3>
        <span data-testid="align-progress" className={`rounded-full px-3 py-1 text-xs font-bold ${gate.ok ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>{tr('{0}/{1} שולחנות אושרו', done, tables.length)}</span>
        <span data-testid="art-status" className={`rounded-full px-3 py-1 text-xs font-bold ${art.status === 'approved' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'}`}>{art.status === 'approved' ? tr('איור מאושר') : tr('איור מוצע')}</span>
        <div className="ms-auto flex rounded-xl bg-slate-100 p-1 text-sm font-bold">
          <button type="button" data-testid="mode-align" onClick={() => setMode('align')} className={`rounded-lg px-3 py-1.5 ${mode === 'align' ? 'bg-white shadow' : 'text-slate-500'}`}>{tr('יישור')}</button>
          <button type="button" data-testid="mode-edit" onClick={() => setMode('edit')} className={`rounded-lg px-3 py-1.5 ${mode === 'edit' ? 'bg-white shadow' : 'text-slate-500'}`}>{tr('עריכה על האיור')}</button>
        </div>
      </header>
      <p className="mb-2 text-xs text-slate-500">{mode === 'align' ? tr('גררו כל מסגרת אל השולחן המצויר ואשרו. מספרי השולחנות והמושבים באים מהשרטוט.') : tr('הקישו על שולחן כדי לשנות מושבים, לסובב, להזיז או למחוק. אחר כך "עדכון האיור" מצייר מחדש רק את האזור הזה.')}</p>
      {room.estimate && <p data-testid="estimate-note" className="mb-2 text-xs font-semibold text-amber-700">{tr('מידות החדר משוערות ({0}×{1} ס״מ). אפשר לתקן במידות החדר.', room.lengthCm, room.widthCm)}</p>}

      <div className="flex flex-col gap-3 lg:flex-row">
        <div dir="ltr" className="flex-1 overflow-hidden rounded-xl bg-slate-900 p-1">
          <svg ref={svgRef} data-testid="align-svg" viewBox={`0 0 ${room.lengthCm} ${room.widthCm}`} className="mx-auto block h-auto w-full touch-none select-none" style={{ maxHeight: '78svh' }}
            onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp} onClick={() => setSel(null)}>
            <image data-testid="align-image" href={art.url} x="0" y="0" width={room.lengthCm} height={room.widthCm} preserveAspectRatio="none" />
            {tables.map((t) => {
              const h = hotspot(t, art);
              const ok = !!art.confirmed?.[t.id];
              const isChanged = !!changed[t.id];
              const col = isChanged ? RING.changed : t.id === sel ? RING.sel : ok ? RING.ok : RING.todo;
              const hx = mode === 'edit' ? t.x : h.x; const hy = mode === 'edit' ? t.y : h.y;
              return (
                <g key={t.id} data-testid={`align-table-${t.code}`} data-confirmed={ok ? 'true' : 'false'} data-hx={Math.round(h.x)} data-hy={Math.round(h.y)}
                  onPointerDown={(e) => onDown(e, t)} onClick={(e) => { e.stopPropagation(); setSel(t.id); }} style={{ cursor: 'grab' }}>
                  {mode === 'edit' && seatPositions(t).map((s, i) => <circle key={i} cx={s.x} cy={s.y} r="14" fill="#fff" fillOpacity="0.8" stroke={col} strokeWidth="3" />)}
                  {h.round
                    ? <circle cx={hx} cy={hy} r={h.r + 6} fill={col} fillOpacity="0.15" stroke={col} strokeWidth="6" strokeDasharray={isChanged ? '14 8' : undefined} />
                    : <rect x={hx - h.fw / 2 - 6} y={hy - h.fd / 2 - 6} width={h.fw + 12} height={h.fd + 12} rx="8" fill={col} fillOpacity="0.15" stroke={col} strokeWidth="6" strokeDasharray={isChanged ? '14 8' : undefined} />}
                  <rect x={hx - 30} y={hy - 20} width="60" height="40" rx="20" fill={col} />
                  <text x={hx} y={hy + 10} textAnchor="middle" fontSize="28" fontWeight="900" fill="#fff">{t.code}</text>
                </g>
              );
            })}
          </svg>
        </div>

        <aside className="flex w-full flex-col gap-2 lg:w-72" data-testid="align-panel">
          {selT ? (
            <div className="rounded-xl border border-slate-200 p-3" data-testid={`panel-${selT.code}`}>
              <h4 className="mb-1 font-black">{tr('שולחן {0}', selT.code)} · {tr('{0} מושבים', selT.seats)}</h4>
              {mode === 'align' ? (
                <>
                  <div className="grid grid-cols-3 gap-1" dir="ltr">
                    <span /><button type="button" data-testid="nudge-up" className="rounded-lg bg-slate-100 py-2" onClick={() => setArt(nudge(art, selT, room, 0, -STEP))}>▲</button><span />
                    <button type="button" data-testid="nudge-left" className="rounded-lg bg-slate-100 py-2" onClick={() => setArt(nudge(art, selT, room, -STEP, 0))}>◀</button>
                    <span className="self-center text-center text-[10px] text-slate-400">{STEP} {tr('ס״מ')}</span>
                    <button type="button" data-testid="nudge-right" className="rounded-lg bg-slate-100 py-2" onClick={() => setArt(nudge(art, selT, room, STEP, 0))}>▶</button>
                    <span /><button type="button" data-testid="nudge-down" className="rounded-lg bg-slate-100 py-2" onClick={() => setArt(nudge(art, selT, room, 0, STEP))}>▼</button><span />
                  </div>
                  <button type="button" data-testid="confirm-table" onClick={() => setArt(confirmTable(art, selT.id))} className="mt-2 w-full rounded-lg bg-emerald-600 py-2 text-sm font-bold text-white">{tr('המיקום נכון')}</button>
                </>
              ) : (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm">{tr('מושבים')}</span>
                    <button type="button" data-testid="seats-minus" className="h-10 w-10 rounded-lg bg-slate-100 text-lg font-bold" onClick={() => editTable(selT, (x) => setSeats(x, x.seats - 1))}>−</button>
                    <b data-testid="seats-value" className="w-6 text-center">{selT.seats}</b>
                    <button type="button" data-testid="seats-plus" className="h-10 w-10 rounded-lg bg-slate-100 text-lg font-bold" onClick={() => editTable(selT, (x) => setSeats(x, x.seats + 1))}>+</button>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <button type="button" data-testid="edit-rotate" className="rounded-lg bg-slate-100 px-3 py-2 text-sm" onClick={() => editTable(selT, (x) => rotate90(x, room))}>{tr('סיבוב 90°')}</button>
                    <button type="button" data-testid="edit-move-right" className="rounded-lg bg-slate-100 px-3 py-2 text-sm" onClick={() => editTable(selT, (x) => moveTable(x, room, x.x + 20, x.y))}>{tr('הזזה ימינה')}</button>
                    <button type="button" data-testid="edit-move-left" className="rounded-lg bg-slate-100 px-3 py-2 text-sm" onClick={() => editTable(selT, (x) => moveTable(x, room, x.x - 20, x.y))}>{tr('הזזה שמאלה')}</button>
                    <button type="button" data-testid="edit-delete" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" onClick={() => editTable(selT, () => null)}>{tr('מחיקה')}</button>
                  </div>
                </div>
              )}
            </div>
          ) : <p className="rounded-xl border border-dashed border-slate-300 p-3 text-sm text-slate-500">{tr('בחרו שולחן באיור')}</p>}

          {mode === 'edit' && <button type="button" data-testid="edit-add" onClick={addTable} className="rounded-lg border px-3 py-2 text-sm font-bold">{tr('הוספת שולחן')}</button>}
          {pendingEdit && (
            <button type="button" data-testid="update-picture" disabled={busy || extBusy} onClick={updatePicture} className="rounded-lg bg-pink-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50">
              {busy ? tr('מצייר מחדש את האזור…') : tr('עדכון האיור באזור שהשתנה (FLUX מקומי)')}
            </button>
          )}
          {mode === 'align' && <button type="button" data-testid="confirm-all" onClick={() => setArt(confirmAll(art, tables))} className="rounded-lg border px-3 py-2 text-sm">{tr('כל המיקומים נכונים')}</button>}
          <button type="button" data-testid="approve-art" disabled={!gate.ok || busy} onClick={approve} className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-40">{tr('אישור האיור למפה')}</button>
          {gate.stale && <p data-testid="art-stale" className="text-xs font-semibold text-pink-700">{tr('השרטוט השתנה אחרי שהאיור נוצר')}</p>}
          {msg && <p data-testid="align-msg" className={`text-sm ${msg.kind === 'error' ? 'text-red-600' : 'text-emerald-700'}`}>{msg.text}</p>}
        </aside>
      </div>
    </section>
  );
}
export { roomSketchSvg };

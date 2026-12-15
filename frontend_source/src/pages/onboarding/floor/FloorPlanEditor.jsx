/**
 * In-app floor-plan editor (onboarding, "dining room" step).
 * The owner adds rooms by real dimensions, places tables from a palette of common sizes,
 * names each table with the business's own number, drags, rotates 90°, resizes, sets seats,
 * deletes. Drawn to scale with a 50 cm grid and a 1 m scale bar. Pure geometry lives in floorModel.js.
 */
import { useMemo, useRef, useState } from 'react';
import { tr } from '@/lib/i18n/tr';
import {
  TABLE_PRESETS, createRoom, createTable, moveTable, rotate90, resizeTable, setSeats,
  validateCodes, validateLayout, seatPositions, footprint, markEdited, tablesOverlap,
} from './floorModel';
import { ZONE_KINDS } from './zones';

const ERR_TEXT = {
  code_empty: 'חסר שם/מספר שולחן',
  code_invalid: 'שם שולחן לא תקין (אותיות, ספרות, רווח או מקף, עד 12 תווים)',
  code_duplicate: 'שם/מספר שולחן כפול',
  room_name_empty: 'חסר שם לחדר',
  room_length_invalid: 'אורך החדר חייב להיות בין 2 ל-50 מטר',
  room_width_invalid: 'רוחב החדר חייב להיות בין 2 ל-50 מטר',
  table_outside_room: 'שולחן חורג מגבולות החדר',
  no_rooms: 'צריך להוסיף לפחות חדר אחד',
  no_tables: 'צריך להוסיף לפחות שולחן אחד',
  tables_overlap: 'שני שולחנות חופפים',
};
export const errText = (code) => tr(ERR_TEXT[code] || code);

const PAD = 40; // cm around the room inside the SVG
const SCALE_BAR_H = 70;

export default function FloorPlanEditor({ layout, onChange, readOnly = false }) {
  const [roomForm, setRoomForm] = useState({ name: '', kind: 'inside', lengthM: '', widthM: '' });
  const [roomErrors, setRoomErrors] = useState([]);
  const [activeRoomId, setActiveRoomId] = useState(layout.rooms[0]?.id || null);
  const [selectedId, setSelectedId] = useState(null);
  const svgRef = useRef(null);
  const drag = useRef(null);

  const room = layout.rooms.find((r) => r.id === activeRoomId) || layout.rooms[0] || null;
  const roomTables = useMemo(() => layout.tables.filter((t) => room && t.roomId === room.id), [layout.tables, room]);
  const codeErrors = useMemo(() => validateCodes(layout.tables), [layout.tables]);
  const selected = layout.tables.find((t) => t.id === selectedId) || null;

  const commit = (next) => onChange(markEdited(next));
  const updateTable = (id, fn) => commit({ ...layout, tables: layout.tables.map((t) => (t.id === id ? fn(t) : t)) });

  const addRoom = () => {
    const { room: r, errors } = createRoom(roomForm);
    setRoomErrors(errors);
    if (!r) return;
    commit({ ...layout, rooms: [...layout.rooms, r] });
    setActiveRoomId(r.id);
    setRoomForm({ name: '', kind: 'inside', lengthM: '', widthM: '' });
  };
  const deleteRoom = (id) => {
    commit({ ...layout, rooms: layout.rooms.filter((r) => r.id !== id), tables: layout.tables.filter((t) => t.roomId !== id) });
    setActiveRoomId(layout.rooms.find((r) => r.id !== id)?.id || null);
  };
  const addTable = (preset) => {
    if (!room) return;
    const t = createTable(preset, room, { x: room.lengthCm / 2, y: room.widthCm / 2 });
    commit({ ...layout, tables: [...layout.tables, t] });
    setSelectedId(t.id);
  };
  const deleteTable = (id) => { commit({ ...layout, tables: layout.tables.filter((t) => t.id !== id) }); setSelectedId(null); };

  const toRoomCm = (evt) => {
    const svg = svgRef.current;
    if (!svg?.getScreenCTM) return null;
    const pt = svg.createSVGPoint();
    pt.x = evt.clientX; pt.y = evt.clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const p = pt.matrixTransform(ctm.inverse());
    return { x: p.x - PAD, y: p.y - PAD };
  };
  const onPointerDown = (evt, t) => {
    if (readOnly) return;
    evt.stopPropagation();
    setSelectedId(t.id);
    const p = toRoomCm(evt);
    if (!p) return;
    drag.current = { id: t.id, dx: p.x - t.x, dy: p.y - t.y };
    evt.currentTarget.setPointerCapture?.(evt.pointerId);
  };
  const onPointerMove = (evt) => {
    if (!drag.current || !room) return;
    const p = toRoomCm(evt);
    if (!p) return;
    const { id, dx, dy } = drag.current;
    onChange(markEdited({ ...layout, tables: layout.tables.map((t) => (t.id === id ? moveTable(t, room, p.x - dx, p.y - dy) : t)) }));
  };
  const onPointerUp = () => { drag.current = null; };

  const overlapIds = useMemo(() => {
    const s = new Set();
    for (let i = 0; i < roomTables.length; i++) for (let j = i + 1; j < roomTables.length; j++) {
      if (tablesOverlap(roomTables[i], roomTables[j])) { s.add(roomTables[i].id); s.add(roomTables[j].id); }
    }
    return s;
  }, [roomTables]);

  return (
    <div className="flex flex-col gap-4" data-testid="floor-plan-editor">
      {/* Rooms */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <h3 className="mb-2 font-bold">{tr('אזורי ישיבה')}</h3>
        <p className="mb-2 text-[11px] text-slate-500">{tr('כל אזור (פנים, מרפסת, גינה, בר) הוא חדר עם מידות ושולחנות משלו. שם/מספר שולחן חייב להיות ייחודי בכל המסעדה.')}</p>
        <div className="mb-3 flex flex-wrap gap-2">
          {layout.rooms.map((r) => (
            <div key={r.id} className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-sm ${room?.id === r.id ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200'}`}>
              <button type="button" onClick={() => { setActiveRoomId(r.id); setSelectedId(null); }} data-testid={`room-tab-${r.name}`}>
                {ZONE_KINDS.find((k) => k.id === r.kind)?.icon || ''} {r.name} · <bdi dir="ltr">{(r.lengthCm / 100).toFixed(2)} × {(r.widthCm / 100).toFixed(2)} m</bdi>
              </button>
              {!readOnly && <button type="button" aria-label={tr('מחיקת אזור')} className="text-red-500" onClick={() => deleteRoom(r.id)}>✕</button>}
            </div>
          ))}
        </div>
        {!readOnly && (
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col text-xs">{tr('שם האזור')}
              <input data-testid="room-name" className="rounded-lg border px-2 py-1 text-sm" value={roomForm.name} onChange={(e) => setRoomForm({ ...roomForm, name: e.target.value })} placeholder={tr('פנים / מרפסת / גינה')} />
            </label>
            <label className="flex flex-col text-xs">{tr('סוג אזור')}
              <select data-testid="room-kind" className="rounded-lg border px-2 py-1 text-sm" value={roomForm.kind} onChange={(e) => setRoomForm({ ...roomForm, kind: e.target.value })}>
                {ZONE_KINDS.map((k) => <option key={k.id} value={k.id}>{tr(k.label)}</option>)}
              </select>
            </label>
            <label className="flex flex-col text-xs">{tr('אורך (מטר)')}
              <input data-testid="room-length" inputMode="decimal" className="w-24 rounded-lg border px-2 py-1 text-sm" value={roomForm.lengthM} onChange={(e) => setRoomForm({ ...roomForm, lengthM: e.target.value })} />
            </label>
            <label className="flex flex-col text-xs">{tr('רוחב (מטר)')}
              <input data-testid="room-width" inputMode="decimal" className="w-24 rounded-lg border px-2 py-1 text-sm" value={roomForm.widthM} onChange={(e) => setRoomForm({ ...roomForm, widthM: e.target.value })} />
            </label>
            <button type="button" data-testid="add-room" onClick={addRoom} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-bold text-white">{tr('הוספת אזור')}</button>
            {roomErrors.map((e) => <span key={e} className="text-xs text-red-600">{errText(e)}</span>)}
          </div>
        )}
      </section>

      {room && (
        <div className="flex flex-col gap-4 lg:flex-row">
          {/* Palette */}
          {!readOnly && (
            <section className="rounded-2xl border border-slate-200 bg-white p-3 lg:w-52">
              <h3 className="mb-1 font-bold">{tr('הוספת שולחן')}</h3>
              <p className="mb-2 text-[11px] text-slate-500">{tr('מידות נפוצות כברירת מחדל, אפשר לשנות לכל שולחן.')}</p>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-1">
                {TABLE_PRESETS.map((p) => (
                  <button key={p.id} type="button" data-testid={`preset-${p.id}`} onClick={() => addTable(p)} className="flex items-center gap-2 rounded-lg border border-slate-200 px-2 py-1.5 text-start text-xs hover:border-indigo-400">
                    <span className={`inline-block h-4 w-4 border-2 border-slate-700 ${p.shape === 'round' ? 'rounded-full' : ''}`} />
                    {tr(p.label)}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Canvas (always LTR: geometry, not text) */}
          <section className="flex-1 rounded-2xl border border-slate-200 bg-white p-2" dir="ltr">
            <svg
              ref={svgRef}
              data-testid="floor-canvas"
              viewBox={`0 0 ${room.lengthCm + 2 * PAD} ${room.widthCm + 2 * PAD + SCALE_BAR_H}`}
              className="h-auto w-full touch-none select-none"
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerLeave={onPointerUp}
              onPointerDown={() => setSelectedId(null)}
            >
              <defs>
                <pattern id="grid50" width="50" height="50" patternUnits="userSpaceOnUse" x={PAD} y={PAD}>
                  <path d="M 50 0 L 0 0 0 50" fill="none" stroke="#e2e8f0" strokeWidth="1" />
                </pattern>
                <pattern id="grid100" width="100" height="100" patternUnits="userSpaceOnUse" x={PAD} y={PAD}>
                  <rect width="100" height="100" fill="url(#grid50)" />
                  <path d="M 100 0 L 0 0 0 100" fill="none" stroke="#cbd5e1" strokeWidth="2" />
                </pattern>
              </defs>
              <rect x={PAD} y={PAD} width={room.lengthCm} height={room.widthCm} fill="url(#grid100)" stroke="#0f172a" strokeWidth="6" />
              {(layout.fixtures || []).filter((f) => f.roomId === room.id).map((f) => (
                <g key={f.id} data-testid={`fixture-${f.kind}`} pointerEvents="none" opacity="0.85">
                  {f.kind === 'stool' || f.kind === 'plant'
                    ? <circle cx={PAD + f.x} cy={PAD + f.y} r={f.w / 2} fill={f.kind === 'plant' ? '#86efac' : '#e2e8f0'} stroke="#64748b" strokeWidth="2" />
                    : <rect x={PAD + f.x - f.w / 2} y={PAD + f.y - f.d / 2} width={f.w} height={f.d} rx="6" fill={{ bench: '#d6c4b0', bar: '#57534e', shelf: '#a8a29e', door: '#ffffff', pos: '#334155', window: '#bae6fd' }[f.kind] || '#cbd5e1'} stroke="#64748b" strokeWidth="2" strokeDasharray={f.kind === 'door' ? '8 5' : undefined} />}
                </g>
              ))}
              {roomTables.map((t) => {
                const { fw, fd } = footprint(t);
                const err = codeErrors[t.id];
                const isSel = t.id === selectedId;
                const stroke = isSel ? '#4f46e5' : err || overlapIds.has(t.id) ? '#dc2626' : '#0f172a';
                return (
                  <g key={t.id} data-testid={`table-${t.code || t.id}`} onPointerDown={(e) => onPointerDown(e, t)} style={{ cursor: readOnly ? 'default' : 'move' }}>
                    {seatPositions(t).map((s, i) => (
                      <rect key={i} x={PAD + s.x - 20} y={PAD + s.y - 20} width="40" height="40" rx="8" fill="#f1f5f9" stroke="#64748b" strokeWidth="2" />
                    ))}
                    {t.shape === 'round'
                      ? <circle cx={PAD + t.x} cy={PAD + t.y} r={t.w / 2} fill="#fef3c7" stroke={stroke} strokeWidth={isSel ? 6 : 4} />
                      : <rect x={PAD + t.x - fw / 2} y={PAD + t.y - fd / 2} width={fw} height={fd} rx="4" fill="#fef3c7" stroke={stroke} strokeWidth={isSel ? 6 : 4} />}
                    <text x={PAD + t.x} y={PAD + t.y + 9} textAnchor="middle" fontSize="26" fontWeight="700" fill="#0f172a">{t.code || '?'}</text>
                  </g>
                );
              })}
              {/* scale bar */}
              <g transform={`translate(${PAD}, ${PAD + room.widthCm + 40})`}>
                <line x1="0" y1="0" x2="100" y2="0" stroke="#0f172a" strokeWidth="6" />
                <line x1="0" y1="-10" x2="0" y2="10" stroke="#0f172a" strokeWidth="4" />
                <line x1="100" y1="-10" x2="100" y2="10" stroke="#0f172a" strokeWidth="4" />
                <text x="115" y="9" fontSize="26" fill="#0f172a">1 m</text>
                <text x="260" y="9" fontSize="22" fill="#64748b">{`${(room.lengthCm / 100).toFixed(2)} m × ${(room.widthCm / 100).toFixed(2)} m · grid 50 cm`}</text>
              </g>
            </svg>
          </section>

          {/* Inspector */}
          <section className="rounded-2xl border border-slate-200 bg-white p-3 lg:w-64" data-testid="table-inspector">
            {!selected ? (
              <p className="text-sm text-slate-500">{readOnly ? tr('המפה מאושרת.') : tr('בחר שולחן כדי לערוך. גרור כדי להזיז.')}</p>
            ) : (
              <div className="flex flex-col gap-2 text-sm">
                <label className="flex flex-col text-xs">{tr('שם/מספר השולחן')}
                  <input data-testid="table-code" className="rounded-lg border px-2 py-1 text-sm" value={selected.code} disabled={readOnly} onChange={(e) => updateTable(selected.id, (t) => ({ ...t, code: e.target.value }))} />
                </label>
                {codeErrors[selected.id] && <span data-testid="code-error" className="text-xs text-red-600">{errText(codeErrors[selected.id])}</span>}
                <div className="flex gap-2">
                  <label className="flex flex-1 flex-col text-xs">{selected.shape === 'round' ? tr('קוטר (ס״מ)') : tr('אורך (ס״מ)')}
                    <input data-testid="table-w" type="number" className="rounded-lg border px-2 py-1 text-sm" value={selected.w} disabled={readOnly} onChange={(e) => updateTable(selected.id, (t) => resizeTable(t, room, { w: e.target.value, d: t.d }))} />
                  </label>
                  {selected.shape !== 'round' && (
                    <label className="flex flex-1 flex-col text-xs">{tr('רוחב (ס״מ)')}
                      <input data-testid="table-d" type="number" className="rounded-lg border px-2 py-1 text-sm" value={selected.d} disabled={readOnly} onChange={(e) => updateTable(selected.id, (t) => resizeTable(t, room, { w: t.w, d: e.target.value }))} />
                    </label>
                  )}
                </div>
                <label className="flex flex-col text-xs">{tr('מקומות ישיבה')}
                  <input data-testid="table-seats" type="number" min="1" className="rounded-lg border px-2 py-1 text-sm" value={selected.seats} disabled={readOnly} onChange={(e) => updateTable(selected.id, (t) => setSeats(t, e.target.value))} />
                </label>
                {!readOnly && (
                  <div className="flex gap-2">
                    {selected.shape !== 'round' && <button type="button" data-testid="rotate" onClick={() => updateTable(selected.id, (t) => rotate90(t, room))} className="flex-1 rounded-lg border px-2 py-1.5">{tr('סיבוב 90°')}</button>}
                    <button type="button" data-testid="delete-table" onClick={() => deleteTable(selected.id)} className="flex-1 rounded-lg border border-red-300 px-2 py-1.5 text-red-600">{tr('מחיקה')}</button>
                  </div>
                )}
                <p className="text-[11px] text-slate-500">{tr('מיקום מהפינה (ס״מ):')} <bdi dir="ltr">x {selected.x} · y {selected.y}</bdi></p>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

export { validateLayout };

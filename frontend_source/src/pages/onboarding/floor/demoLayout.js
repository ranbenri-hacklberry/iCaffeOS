/**
 * DEMO floor plan built from Ran's side photo (/workspace/seating-room/room-side.jpg, 5 Dec 2026).
 * ALL DIMENSIONS ARE ESTIMATES read off one perspective photo (no tape measure): room ~9 m wide x ~16 m deep.
 * Orientation: seen from the entrance looking in, the back wall (bar, kitchen) is at the TOP (y = 0),
 * the window wall is on the LEFT (x = 0), the leather bench wall on the RIGHT (x = 900).
 *   - אולם ראשי: 2 booth tables + 3 loose 2-tops (left), 5 square 2-tops in the centre column (concrete floor),
 *     7 two-tops along the right bench (wood floor), bar counter / back bar / stools / kitchen doors / POS as fixtures.
 *   - בר: the bar counter with 10 stools, each stool is a seat you can open an order on (B1..B10).
 */
export const DEMO_ESTIMATE_NOTE = 'מידות משוערות מתמונה אחת (כ-9×16 מ׳), לא נמדדו';

const T = (id, roomId, code, x, y, w, d, seats, extra = {}) => ({ id, roomId, code, shape: 'rect', w, d, seats, rot: 0, x, y, ...extra });
const F = (id, roomId, kind, x, y, w, d) => ({ id, roomId, kind, x, y, w, d });

export function demoRestaurantLayout() {
  const H = 'r_hall'; const B = 'r_bar';
  const rooms = [
    { id: H, name: 'אולם ראשי', kind: 'inside', lengthCm: 900, widthCm: 1600, estimate: true },
    { id: B, name: 'בר', kind: 'bar', lengthCm: 520, widthCm: 260, estimate: true },
  ];
  const centre = [420, 650, 880, 1110, 1340];
  const right = [360, 530, 700, 870, 1040, 1210, 1380];
  const tables = [
    T('t1', H, '1', 140, 560, 140, 70, 4, { bench: 'both' }), // booth tables between banquettes, left wall
    T('t2', H, '2', 140, 900, 140, 70, 4, { bench: 'both' }),
    T('t3', H, '3', 110, 1190, 70, 70, 2), // loose 2-tops with chairs, front-left
    T('t4', H, '4', 110, 1430, 70, 70, 2),
    T('t5', H, '5', 290, 1310, 70, 70, 2),
    ...centre.map((y, i) => T(`t${6 + i}`, H, String(6 + i), 470, y, 70, 70, 2)), // centre column, concrete floor
    ...right.map((y, i) => T(`t${11 + i}`, H, String(11 + i), 770, y, 60, 75, 2, { bench: 'right' })), // right row: bench + aisle chair
    ...Array.from({ length: 10 }, (_, i) => ({ id: `b${i + 1}`, roomId: B, code: `B${i + 1}`, shape: 'round', w: 40, d: 40, seats: 1, rot: 0, x: 50 + i * 46, y: 205, stool: true })),
  ];
  const fixtures = [
    F('f_win', H, 'window', 10, 800, 20, 1400),
    F('f_b1a', H, 'bench', 140, 480, 160, 45), F('f_b1b', H, 'bench', 140, 640, 160, 45),
    F('f_b2a', H, 'bench', 140, 820, 160, 45), F('f_b2b', H, 'bench', 140, 980, 160, 45),
    F('f_rbench', H, 'bench', 865, 880, 60, 1240),
    F('f_shelf', H, 'shelf', 420, 25, 420, 40),
    F('f_bar', H, 'bar', 430, 170, 380, 70),
    ...Array.from({ length: 10 }, (_, i) => F(`f_st${i + 1}`, H, 'stool', 262 + i * 38, 245, 30, 30)),
    F('f_kitchen', H, 'door', 720, 12, 130, 24),
    F('f_pos', H, 'pos', 810, 150, 60, 50),
    F('f_plant', H, 'plant', 860, 220, 50, 50),
    F('fb_shelf', B, 'shelf', 260, 20, 480, 30),
    F('fb_bar', B, 'bar', 260, 115, 480, 70),
  ];
  return { version: 1, status: 'draft', rooms, tables, fixtures, updatedAt: null, approvedBy: null, approvedAt: null, approvedHash: null, note: DEMO_ESTIMATE_NOTE };
}

// DEV-ONLY preview harness for the dining-room onboarding step (not part of the app build).
// Mock owner user + browser-local persistence; ?demo=1 seeds a sample layout (8 x 6 m hall + terrace).
import { createRoot } from 'react-dom/client';
import '@/styles/tailwind.css';
import DiningRoomStep from '../DiningRoomStep';
import { createLocalPersistence } from '../floorPersistence';
import { demoRestaurantLayout } from '../demoLayout';
import { emptyLayout, createRoom, createTable, TABLE_PRESETS, rotate90 } from '../floorModel';

const params = new URLSearchParams(location.search);
// ?live=1&biz=<id>: use the loopback floor-setup service (real photo upload, FLUX redraw/inpaint, local detection)
const BIZ = params.get('biz') || 'preview-biz';
const persistence = params.get('live') === '1' ? null : createLocalPersistence();
const P = (id) => TABLE_PRESETS.find((p) => p.id === id);

if (params.get('reset') === '1') localStorage.removeItem(`icaffeos.floorLayout.v1.${BIZ}`);
if (params.get('ran') === '1') localStorage.setItem(`icaffeos.floorLayout.v1.${BIZ}`, JSON.stringify(demoRestaurantLayout()));
if (params.get('demo') === '1') {
  const hall = createRoom({ id: 'hall', name: 'פנים', kind: 'inside', lengthM: '8', widthM: '6' }).room;
  const terrace = createRoom({ id: 'terrace', name: 'מרפסת', kind: 'terrace', lengthM: '6,5', widthM: '3' }).room;
  const l = emptyLayout();
  const garden = createRoom({ id: 'garden', name: 'גינה', kind: 'garden', lengthM: '7', widthM: '5' }).room;
  l.rooms = [hall, terrace, garden];
  l.tables = [
    createTable(P('re75x120'), hall, { x: 150, y: 150, code: '1', id: 't1' }),
    createTable(P('re75x120'), hall, { x: 400, y: 150, code: '2', id: 't2' }),
    { ...createTable(P('rd90'), hall, { x: 650, y: 150, code: '3', id: 't3' }), seats: 3 },
    { ...createTable(P('rd90'), hall, { x: 150, y: 430, code: '4', id: 't4' }), seats: 3 },
    createTable({ shape: 'rect', w: 160, d: 90, seats: 6 }, hall, { x: 400, y: 430, code: '5', id: 't5' }),
    { ...createTable(P('sq80'), hall, { x: 650, y: 450, code: '6', id: 't6' }), seats: 2 },
    createTable(P('rd60'), terrace, { x: 100, y: 150, code: 'M1', id: 'm1' }),
    createTable(P('rd60'), terrace, { x: 260, y: 150, code: 'M2', id: 'm2' }),
    rotate90(createTable(P('re80x180'), terrace, { x: 480, y: 150, code: params.get('dup') === '1' ? '1' : 'M3', id: 'm3' }), terrace),
    createTable(P('rd120'), garden, { x: 200, y: 200, code: 'G1', id: 'g1' }),
    createTable(P('rd120'), garden, { x: 480, y: 200, code: 'G2', id: 'g2' }),
    createTable(P('re75x120'), garden, { x: 350, y: 400, code: 'G3', id: 'g3' }),
  ];
  localStorage.setItem(`icaffeos.floorLayout.v1.${BIZ}`, JSON.stringify(l));
}
const user = params.get('staff') === '1' ? { role: 'staff', name: 'עובד' } : { role: 'owner', name: 'Ran' };
createRoot(document.getElementById('root')).render(<DiningRoomStep businessId={BIZ} user={user} persistence={persistence || undefined} />);

import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import DiningRoomStep from '../DiningRoomStep';
import { createLocalPersistence } from '../floorPersistence';

const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), dump: () => m }; };

async function setup(user = { role: 'owner', name: 'Ran' }) {
  const storage = memStorage();
  const persistence = createLocalPersistence({ storage });
  await act(async () => { render(<DiningRoomStep businessId="biz-1" user={user} persistence={persistence} />); });
  return { storage, persistence };
}
const addRoom = (name, l, w) => {
  fireEvent.change(screen.getByTestId('room-name'), { target: { value: name } });
  fireEvent.change(screen.getByTestId('room-length'), { target: { value: l } });
  fireEvent.change(screen.getByTestId('room-width'), { target: { value: w } });
  fireEvent.click(screen.getByTestId('add-room'));
};

describe('DiningRoomStep', () => {
  it('adds rooms by dimensions, places a table, requires a code, approves and persists', async () => {
    const { persistence } = await setup();
    addRoom('אולם', '8', '6');
    expect(screen.getByTestId('room-tab-אולם')).toHaveTextContent('8.00 × 6.00 m');
    fireEvent.click(screen.getByTestId('preset-re75x120'));
    expect(screen.getByTestId('code-error')).toHaveTextContent('חסר שם/מספר שולחן');
    expect(screen.getByTestId('approve')).toBeDisabled();
    fireEvent.change(screen.getByTestId('table-code'), { target: { value: '12' } });
    expect(screen.queryByTestId('code-error')).toBeNull();
    fireEvent.click(screen.getByTestId('rotate'));
    fireEvent.change(screen.getByTestId('table-seats'), { target: { value: '6' } });
    expect(screen.getByTestId('approve')).not.toBeDisabled();
    await act(async () => { fireEvent.click(screen.getByTestId('approve')); });
    expect(screen.getByTestId('layout-status')).toHaveTextContent('מאושר');
    const saved = await persistence.load('biz-1');
    expect(saved).toMatchObject({ status: 'approved', approvedBy: 'Ran' });
    expect(saved.tables[0]).toMatchObject({ code: '12', rot: 90, seats: 6, w: 120, d: 75 });
    // any edit returns to draft
    fireEvent.change(screen.getByTestId('table-code'), { target: { value: '13' } });
    expect(screen.getByTestId('layout-status')).toHaveTextContent('טיוטה');
  });

  it('flags duplicate codes across rooms and supports delete', async () => {
    await setup();
    addRoom('אולם', '8', '6');
    fireEvent.click(screen.getByTestId('preset-sq80'));
    fireEvent.change(screen.getByTestId('table-code'), { target: { value: 'A1' } });
    addRoom('מרפסת', '5', '3');
    fireEvent.click(screen.getByTestId('preset-rd90'));
    fireEvent.change(screen.getByTestId('table-code'), { target: { value: 'a1' } });
    expect(screen.getByTestId('code-error')).toHaveTextContent('כפול');
    fireEvent.click(screen.getByTestId('delete-table'));
    expect(screen.queryByTestId('table-a1')).toBeNull();
  });

  it('rejects invalid room dimensions', async () => {
    await setup();
    addRoom('קטן', '1', '0');
    expect(screen.getByText('אורך החדר חייב להיות בין 2 ל-50 מטר')).toBeInTheDocument();
  });

  it('staff cannot approve', async () => {
    await setup({ role: 'staff', name: 'x' });
    addRoom('אולם', '8', '6');
    fireEvent.click(screen.getByTestId('preset-sq70'));
    fireEvent.change(screen.getByTestId('table-code'), { target: { value: '1' } });
    expect(screen.getByTestId('approve')).toBeDisabled();
  });

  it('photo upload is locked until a zone exists and every privacy item is confirmed; photos are per zone', async () => {
    await setup();
    for (const id of ['empty', 'noFaces', 'noScreens', 'noPersonal']) fireEvent.click(screen.getByTestId(`privacy-${id}`));
    expect(screen.getByTestId('photo-input')).toBeDisabled(); // no zone yet
    addRoom('פנים', '8', '6');
    fireEvent.change(screen.getByTestId('room-kind'), { target: { value: 'garden' } });
    addRoom('גינה', '6', '4');
    expect(screen.getByTestId('photo-input')).not.toBeDisabled();
    expect(screen.getByTestId('photo-zone').querySelectorAll('option')).toHaveLength(2);
    expect(screen.getByTestId('room-tab-גינה')).toHaveTextContent('🌿');
  });

  it('QR sheet and waiter map preview open from the step; tapping a table opens its order (mock)', async () => {
    await setup();
    addRoom('פנים', '8', '6');
    fireEvent.click(screen.getByTestId('preset-sq80'));
    fireEvent.change(screen.getByTestId('table-code'), { target: { value: '7' } });
    await act(async () => { fireEvent.click(screen.getByTestId('open-qr')); });
    await waitFor(() => expect(screen.getByTestId('qr-sticker-7')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('open-map'));
    fireEvent.click(screen.getByTestId('map-table-7'));
    expect(screen.getByTestId('opened-table')).toHaveTextContent('7');
  });
});

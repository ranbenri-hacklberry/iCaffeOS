import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { encodeTablePayload } from '../tableQr';

let nextScan = null;
vi.mock('../QrScanner', () => ({
  default: ({ onResult, onClose }) => (
    <div data-testid="qr-scanner">
      <button type="button" data-testid="fake-scan" onClick={() => onResult(nextScan)}>scan</button>
      <button type="button" onClick={onClose}>close</button>
    </div>
  ),
}));
const { default: TableMapView } = await import('../TableMapView');
const { default: TableQrSheet } = await import('../TableQrSheet');

const layout = {
  rooms: [{ id: 'in', name: 'פנים', kind: 'inside', lengthCm: 800, widthCm: 600 }, { id: 'gar', name: 'גינה', kind: 'garden', lengthCm: 500, widthCm: 400 }],
  tables: [
    { id: 't1', roomId: 'in', code: '1', shape: 'rect', w: 80, d: 80, seats: 2, rot: 0, x: 100, y: 100 },
    { id: 'g7', roomId: 'gar', code: 'G7', shape: 'round', w: 90, d: 90, seats: 4, rot: 0, x: 200, y: 200 },
  ],
};

describe('TableMapView (waiter iPad map)', () => {
  it('switches zones and opens a table by tap', () => {
    const onOpen = vi.fn();
    render(<TableMapView layout={layout} businessId="b1" onOpenTable={onOpen} />);
    expect(screen.getByTestId('map-table-1')).toBeInTheDocument();
    expect(screen.queryByTestId('map-table-G7')).toBeNull();
    fireEvent.click(screen.getByTestId('zone-tab-גינה'));
    fireEvent.click(screen.getByTestId('map-table-G7'));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'g7' }), { via: 'tap' });
  });
  it('scan button opens the scanner; a table QR opens that table (and switches to its zone)', () => {
    const onOpen = vi.fn();
    render(<TableMapView layout={layout} businessId="b1" onOpenTable={onOpen} />);
    fireEvent.click(screen.getByTestId('scan-table'));
    nextScan = encodeTablePayload({ businessId: 'b1', tableId: 'g7', code: 'G7' });
    fireEvent.click(screen.getByTestId('fake-scan'));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'g7' }), { via: 'qr' });
    expect(screen.queryByTestId('qr-scanner')).toBeNull();
    expect(screen.getByTestId('map-table-G7')).toBeInTheDocument();
  });
  it('a sticker of another business is rejected with a message', () => {
    const onOpen = vi.fn();
    render(<TableMapView layout={layout} businessId="b1" onOpenTable={onOpen} />);
    fireEvent.click(screen.getByTestId('scan-table'));
    nextScan = encodeTablePayload({ businessId: 'b2', tableId: 't1', code: '1' });
    fireEvent.click(screen.getByTestId('fake-scan'));
    expect(onOpen).not.toHaveBeenCalled();
    expect(screen.getByTestId('scan-msg')).toHaveTextContent('לעסק אחר');
  });
});

describe('TableQrSheet', () => {
  it('renders one sticker per table with a locally generated SVG QR', async () => {
    await act(async () => { render(<TableQrSheet layout={layout} businessId="b1" />); });
    await waitFor(() => expect(screen.getByTestId('qr-sticker-G7').querySelector('svg')).not.toBeNull());
    expect(screen.getByTestId('qr-sticker-1')).toHaveTextContent('פנים');
  });
});

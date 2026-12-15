// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import WaiterTableMap from '../WaiterTableMap';
import { layout, BIZ, installStorages } from './fixtures';
installStorages();
import { encodeTablePayload } from '../floor/tableQr';

afterEach(() => { delete window.NDEFReader; sessionStorage.clear?.(); });

describe('WaiterTableMap', () => {
  it('shows zone tabs, switches zone, marks occupied tables with the order number', () => {
    render(<WaiterTableMap layout={layout} businessId={BIZ} links={{ t2: { orderId: 'o', orderNumber: 41 } }} />);
    expect(screen.getByTestId('zone-tab-פנים')).toBeInTheDocument();
    expect(screen.getByTestId('map-table-2')).toHaveAttribute('data-occupied', 'true');
    expect(screen.getByTestId('badge-2')).toHaveTextContent('#41');
    expect(screen.queryByTestId('map-table-7')).toBeNull();
    fireEvent.click(screen.getByTestId('zone-tab-חצר'));
    expect(screen.getByTestId('map-table-7')).toHaveAttribute('data-occupied', 'false');
  });
  it('opens on the zone that has open tables, and remembers a manual switch', () => {
    const { unmount } = render(<WaiterTableMap layout={layout} businessId={BIZ} links={{ t7: { orderId: 'o' } }} />);
    expect(screen.getByTestId('zone-tab-חצר')).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByTestId('zone-tab-פנים'));
    unmount();
    render(<WaiterTableMap layout={layout} businessId={BIZ} links={{ t7: { orderId: 'o' } }} />);
    expect(screen.getByTestId('zone-tab-פנים')).toHaveAttribute('aria-selected', 'true');
  });
  it('tapping a free table opens it, tapping an occupied one asks the parent', () => {
    const onChoose = vi.fn(); const onChooseOccupied = vi.fn();
    render(<WaiterTableMap layout={layout} businessId={BIZ} links={{ t2: { orderId: 'o' } }} onChoose={onChoose} onChooseOccupied={onChooseOccupied} />);
    fireEvent.click(screen.getByTestId('map-table-1'));
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }), { via: 'tap' });
    fireEvent.click(screen.getByTestId('map-table-2'));
    expect(onChooseOccupied).toHaveBeenCalledWith(expect.objectContaining({ id: 't2' }), { orderId: 'o' });
  });
  it('has the scan button; no NFC button when Web NFC is unavailable', () => {
    render(<WaiterTableMap layout={layout} businessId={BIZ} />);
    expect(screen.getByTestId('scan-table')).toBeInTheDocument();
    expect(screen.queryByTestId('nfc-start')).toBeNull();
  });
  it('shows the NFC button when NDEFReader exists and opens the scanned table (switching zone)', async () => {
    let inst;
    window.NDEFReader = class { constructor() { inst = this; } async scan() {} };
    const onChoose = vi.fn();
    render(<WaiterTableMap layout={layout} businessId={BIZ} onChoose={onChoose} />);
    fireEvent.click(screen.getByTestId('nfc-start'));
    await waitFor(() => expect(screen.getByTestId('nfc-active')).toBeInTheDocument());
    const data = new TextEncoder().encode(encodeTablePayload({ businessId: BIZ, tableId: 't7', code: '7' }));
    act(() => { inst.onreading({ message: { records: [{ recordType: 'text', data }] } }); });
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ id: 't7' }), { via: 'nfc' });
    expect(screen.getByTestId('zone-tab-חצר')).toHaveAttribute('aria-selected', 'true');
  });
  it('rejects a tag of another business', async () => {
    let inst;
    window.NDEFReader = class { constructor() { inst = this; } async scan() {} };
    const onChoose = vi.fn();
    render(<WaiterTableMap layout={layout} businessId={BIZ} onChoose={onChoose} />);
    fireEvent.click(screen.getByTestId('nfc-start'));
    await waitFor(() => screen.getByTestId('nfc-active'));
    act(() => { inst.onreading({ message: { records: [{ recordType: 'text', data: new TextEncoder().encode(encodeTablePayload({ businessId: 'zzz', tableId: 't1', code: '1' })) }] } }); });
    expect(onChoose).not.toHaveBeenCalled();
    expect(screen.getByTestId('scan-msg')).toBeInTheDocument();
  });
  it('on plain http (insecure context) the scan button explains HTTPS instead of opening the camera', () => {
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: false });
    render(<WaiterTableMap layout={layout} businessId={BIZ} />);
    fireEvent.click(screen.getByTestId('scan-table'));
    expect(screen.getByTestId('scan-msg')).toHaveTextContent('HTTPS');
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
  });
  it('shows an empty state without a layout', () => {
    render(<WaiterTableMap layout={{ rooms: [], tables: [] }} businessId={BIZ} />);
    expect(screen.getByTestId('no-layout')).toBeInTheDocument();
    expect(screen.getByTestId('scan-table')).toBeInTheDocument();
  });
});

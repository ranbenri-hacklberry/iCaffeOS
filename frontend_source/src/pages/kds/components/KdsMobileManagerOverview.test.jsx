import React from 'react';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import KdsMobileManagerOverview from './KdsMobileManagerOverview';

const now = Date.now();
const minutesAgo = (m) => new Date(now - m * 60 * 1000).toISOString();

const stations = ['Checker', 'Kitchen', 'Bar'];

function installMemoryStorage() {
  const store = new Map();
  const storage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(String(key), String(value)); },
    removeItem: (key) => { store.delete(String(key)); },
    clear: () => store.clear(),
  };
  vi.stubGlobal('localStorage', storage);
  Object.defineProperty(window, 'localStorage', { configurable: true, value: storage });
  return storage;
}

const currentOrders = [
  {
    id: 'ord-mix',
    originalOrderId: 'ord-mix',
    orderNumber: '1042',
    customerName: 'יוסי',
    orderStatus: 'in_progress',
    created_at: minutesAgo(2),
    items: [
      { id: 'i-k1', name: 'לאטה', quantity: 2, production_area: 'Kitchen', status: 'in_progress' },
      { id: 'i-b1', name: 'אספרסו', quantity: 1, production_area: 'Bar', status: 'in_progress', modifiers: [{ text: 'בלי סוכר', isNote: true }] },
    ],
    notes: 'לשולחן 4',
  },
  {
    id: 'ord-kit',
    originalOrderId: 'ord-kit',
    orderNumber: '1043',
    customerName: 'דנה',
    orderStatus: 'in_progress',
    created_at: minutesAgo(6),
    items: [{ id: 'i-k2', name: 'כריך', quantity: 3, production_area: 'Kitchen', status: 'in_progress' }],
  },
  {
    id: 'ord-old',
    originalOrderId: 'ord-old',
    orderNumber: '1044',
    customerName: 'אורי',
    orderStatus: 'in_progress',
    created_at: minutesAgo(12),
    items: [{ id: 'i-k3', name: 'פיצה', quantity: 1, production_area: 'Kitchen', status: 'in_progress' }],
  },
];

const completedOrders = [
  {
    id: 'ord-ready-k',
    originalOrderId: 'ord-ready-k',
    orderNumber: '1040',
    customerName: 'נועה',
    orderStatus: 'ready',
    created_at: minutesAgo(12),
    items: [{ id: 'i-rk', name: 'שקשוקה', quantity: 1, production_area: 'Kitchen', status: 'ready' }],
  },
  {
    id: 'ord-ready-b',
    originalOrderId: 'ord-ready-b',
    orderNumber: '1041',
    customerName: 'עמית',
    orderStatus: 'ready',
    created_at: minutesAgo(22),
    items: [{ id: 'i-rb', name: 'שייק', quantity: 2, production_area: 'Bar', status: 'ready' }],
  },
];

function renderOverview(props = {}) {
  const setStationView = vi.fn();
  const onOrderStatusUpdate = vi.fn();
  const view = render(
    <KdsMobileManagerOverview
      currentOrders={currentOrders}
      completedOrders={completedOrders}
      availableStations={stations}
      stationView="Checker"
      setStationView={setStationView}
      onOrderStatusUpdate={onOrderStatusUpdate}
      {...props}
    />,
  );
  return { ...view, setStationView, onOrderStatusUpdate };
}

describe('KdsMobileManagerOverview', () => {
  beforeEach(() => {
    installMemoryStorage();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('splits orders into בהכנה and מוכן למסירה in a 3-column grid', () => {
    renderOverview();
    const preparing = screen.getByTestId('kds-zone-preparing');
    const ready = screen.getByTestId('kds-zone-ready');
    expect(within(preparing).getByText('בהכנה')).toBeInTheDocument();
    expect(within(ready).getByText('מוכן למסירה')).toBeInTheDocument();
    expect(within(preparing).getByTestId('kds-tile-ord-mix')).toBeInTheDocument();
    expect(within(preparing).getByTestId('kds-tile-ord-kit')).toBeInTheDocument();
    expect(within(ready).getByTestId('kds-tile-ord-ready-k')).toBeInTheDocument();
    expect(within(ready).getByTestId('kds-tile-ord-ready-b')).toBeInTheDocument();
    expect(preparing.querySelector('.grid-cols-3')).toBeTruthy();
  });

  it('colors tiles by the 5 / 10 minute wait thresholds', () => {
    renderOverview();
    expect(screen.getByTestId('kds-tile-ord-mix')).toHaveAttribute('data-tone', 'ok');
    expect(screen.getByTestId('kds-tile-ord-kit')).toHaveAttribute('data-tone', 'warn');
    expect(screen.getByTestId('kds-tile-ord-old')).toHaveAttribute('data-tone', 'late');
  });

  it('filters the grid when switching to another KDS station and remembers the choice', async () => {
    const { setStationView, rerender, onOrderStatusUpdate } = renderOverview();

    await userEvent.click(screen.getByTestId('kds-station-tab-Kitchen'));
    expect(setStationView).toHaveBeenCalledWith('Kitchen');
    expect(localStorage.getItem('kds_station_view')).toBe('Kitchen');

    rerender(
      <KdsMobileManagerOverview
        currentOrders={currentOrders}
        completedOrders={completedOrders}
        availableStations={stations}
        stationView="Kitchen"
        setStationView={setStationView}
        onOrderStatusUpdate={onOrderStatusUpdate}
      />,
    );

    const preparing = screen.getByTestId('kds-zone-preparing');
    const ready = screen.getByTestId('kds-zone-ready');
    expect(within(preparing).getByTestId('kds-tile-ord-mix')).toBeInTheDocument();
    expect(within(preparing).queryByText('עמית')).not.toBeInTheDocument();
    expect(within(ready).getByTestId('kds-tile-ord-ready-k')).toBeInTheDocument();
    expect(within(ready).queryByTestId('kds-tile-ord-ready-b')).not.toBeInTheDocument();
  });

  it('opens a bottom sheet with item details and notes, defaulting to read-only', async () => {
    const { onOrderStatusUpdate } = renderOverview();

    await userEvent.click(screen.getByTestId('kds-tile-ord-mix'));
    const sheet = screen.getByTestId('kds-bottom-sheet');
    expect(within(sheet).getByText('יוסי')).toBeInTheDocument();
    expect(within(sheet).getByText('לאטה')).toBeInTheDocument();
    expect(within(sheet).getByText('אספרסו')).toBeInTheDocument();
    expect(within(sheet).getByText('לשולחן 4')).toBeInTheDocument();
    expect(within(sheet).getAllByText('בלי סוכר').length).toBeGreaterThan(0);

    const toggle = screen.getByTestId('kds-advance-toggle');
    const advance = screen.getByTestId('kds-advance-button');
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(advance).toBeDisabled();

    await userEvent.click(advance);
    expect(onOrderStatusUpdate).not.toHaveBeenCalled();
  });

  it('shows a live elapsed timer on manager tiles and in the order sheet', async () => {
    renderOverview();
    const timers = screen.getAllByTestId('kds-tile-timer');
    expect(timers.length).toBeGreaterThan(0);
    timers.forEach((el) => {
      expect(el.textContent).toMatch(/\d[:\d]/);
    });
    await userEvent.click(screen.getByTestId('kds-tile-ord-mix'));
    expect(screen.getByTestId('kds-sheet-timer').textContent).toMatch(/\d[:\d]/);
  });

  it('renders a finished empty state when a zone has no orders', () => {
    renderOverview({ currentOrders: [], completedOrders: [] });
    const empties = screen.getAllByTestId('kds-zone-empty');
    expect(empties).toHaveLength(2);
    expect(screen.getByText('אין כרגע הזמנות בהכנה')).toBeInTheDocument();
    expect(screen.getByText('אין הזמנות')).toBeInTheDocument();
  });

  it('lets the manager advance a stage only after the sheet toggle is turned on', async () => {
    const { onOrderStatusUpdate } = renderOverview();

    await userEvent.click(screen.getByTestId('kds-tile-ord-mix'));
    const toggle = screen.getByTestId('kds-advance-toggle');
    const advance = screen.getByTestId('kds-advance-button');

    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(advance).not.toBeDisabled();

    await userEvent.click(advance);
    expect(onOrderStatusUpdate).toHaveBeenCalledWith('ord-mix', 'in_progress');
    await waitFor(() => expect(screen.queryByTestId('kds-bottom-sheet')).not.toBeInTheDocument());
  });
});

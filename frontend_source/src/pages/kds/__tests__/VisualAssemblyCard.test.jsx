import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import VisualAssemblyCard from '../components/VisualAssemblyCard';
import OrderCard from '../components/OrderCard';

function setViewport(width, ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)') {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
  Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true });
  window.matchMedia = vi.fn().mockImplementation((q) => ({
    matches: q.includes('767px') ? window.innerWidth < 768 : false,
    media: q,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

beforeEach(() => {
  setViewport(1024);
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  const store = {};
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k) => store[k] ?? null,
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    configurable: true,
  });
});

describe('VisualAssemblyCard & OrderCard (G1 Prep-Line & G2 Phone Gate)', () => {
  const baseCard = {
    id: 'card-1',
    business_id: 'biz-1',
    menu_item_id: 101,
    version_no: 2,
    updated_at: new Date().toISOString(),
    card: {
      recipe_name: 'קערת סביח',
      bom_version: 2,
      complete: false,
      target_prep_seconds: 90,
      allergen_tags: ['sesame'],
      steps: [
        { phase: 'prep', step_order: 1, title: 'חציל', instruction: 'להניח חציל מטוגן', quantity_grams: 120 },
        { phase: 'assembly', step_order: 2, title: 'זילוף', instruction: 'לזלף טחינה גולמית', quantity_grams: 60 },
      ],
      ingredients: [
        {
          recipe_ingredient_id: 1,
          inventory_item_id: 501,
          display_name_he: 'טחינה גולמית',
          qty_base: 60,
          base_unit: 'g',
          is_optional: false,
        },
        {
          recipe_ingredient_id: 2,
          inventory_item_id: 502,
          display_name_he: 'חציל מטוגן',
          qty_base: 120,
          base_unit: 'g',
          is_optional: false,
        },
      ],
      visuals: {
        knolling: {
          image_url: 'data:image/webp;base64,KNOLL',
          width: 512,
          height: 384,
          anchors: [{ recipe_ingredient_id: 1, x: 0.5, y: 0.5, hidden: false }],
        },
      },
    },
  };

  it('renders tablet assembly card with z-[90], prep-line view, checker checklist, and live quantity update', () => {
    const { rerender } = render(
      <MemoryRouter>
        <VisualAssemblyCard
          isOpen={true}
          onClose={() => {}}
          cardRecord={baseCard}
          variant="compact"
          deductedBomVersion={1}
        />
      </MemoryRouter>
    );

    expect(screen.getByTestId('partial-bom-banner')).toBeInTheDocument();
    expect(screen.getByText(/נוכה לפי v1/)).toBeInTheDocument();
    expect(screen.getByText(/צ׳ק-ליסט בקרת יציאה/)).toBeInTheDocument();
    expect(screen.getByTestId('prep-line-view')).toBeInTheDocument();
    expect(screen.getAllByText('60 גרם').length).toBeGreaterThanOrEqual(1);

    // M8: renders at z-[90] on tablet
    const dialog = screen.getByTestId('visual-assembly-card');
    expect(dialog.className).toContain('z-[90]');

    // Clicking a pan highlights its matching step
    fireEvent.click(screen.getByTestId('prep-line-item-1'));
    expect(screen.getByText('לזלף טחינה גולמית')).toBeInTheDocument();

    // Simulate live update to 75g while sheet is open
    const updatedCard = structuredClone(baseCard);
    updatedCard.card.ingredients[0].qty_base = 75;
    rerender(
      <MemoryRouter>
        <VisualAssemblyCard
          isOpen={true}
          onClose={() => {}}
          cardRecord={updatedCard}
          variant="compact"
          deductedBomVersion={1}
        />
      </MemoryRouter>
    );

    const row = screen.getByTestId('assembly-ing-1');
    expect(row.className).toContain('ring-[#F97316]');
    expect(screen.getAllByText('75 גרם').length).toBeGreaterThanOrEqual(1);
  });

  it('G2: renders TabletOnlyBlock on phone (390px) instead of VisualAssemblyCard', () => {
    setViewport(390);
    const onClose = vi.fn();
    render(
      <MemoryRouter>
        <VisualAssemblyCard isOpen={true} onClose={onClose} cardRecord={baseCard} />
      </MemoryRouter>
    );

    expect(screen.getByTestId('visual-assembly-blocked')).toBeInTheDocument();
    expect(screen.getByTestId('tablet-only-block')).toBeInTheDocument();
    expect(screen.getByText('זמין רק באייפד או במחשב')).toBeInTheDocument();
    expect(screen.queryByTestId('visual-assembly-card')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('tablet-only-back-btn'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('M8: restores focus to triggering element when VisualAssemblyCard closes on tablet', async () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'trigger';
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    const { rerender } = render(
      <MemoryRouter>
        <VisualAssemblyCard isOpen={true} onClose={() => {}} cardRecord={baseCard} />
      </MemoryRouter>
    );

    await new Promise((r) => setTimeout(r, 15));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'סגור' }));

    rerender(
      <MemoryRouter>
        <VisualAssemblyCard isOpen={false} onClose={() => {}} cardRecord={baseCard} />
      </MemoryRouter>
    );
    await new Promise((r) => setTimeout(r, 15));
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it('M9 & G2: OrderCard hides assembly button when onOpenAssembly is undefined (phone) and shows it on tablet', () => {
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      height: 260, width: 465, top: 0, left: 0, bottom: 260, right: 465, x: 0, y: 0, toJSON: () => {},
    });

    // Phone: onOpenAssembly is undefined -> no kds-open-assembly-btn
    const { unmount: unmountPhone } = render(
      <OrderCard
        order={{
          id: 'ord-phone',
          orderNumber: '41',
          orderStatus: 'in_progress',
          created_at: new Date().toISOString(),
          items: [{ id: 'oi-1', menuItemId: 101, name: 'קערת סביח', quantity: 1, modifiers: [] }],
        }}
        onOpenAssembly={undefined}
      />
    );
    expect(screen.queryByTestId('kds-open-assembly-btn')).not.toBeInTheDocument();
    unmountPhone();

    // Tablet: all 3 lanes open assembly without triggering parent tap
    for (const laneProps of [{}, { isReady: true }, { isHistory: true }]) {
      const onOpenAssembly = vi.fn();
      const onParentTap = vi.fn();

      const { unmount } = render(
        <div onClick={onParentTap}>
          <OrderCard
            order={{
              id: 'ord-1',
              orderNumber: '42',
              orderStatus: laneProps.isReady ? 'ready' : laneProps.isHistory ? 'completed' : 'in_progress',
              created_at: new Date().toISOString(),
              items: [
                { id: 'oi-1', menuItemId: 101, name: 'קערת סביח', quantity: 1, modifiers: [] },
              ],
            }}
            onOpenAssembly={onOpenAssembly}
            {...laneProps}
          />
        </div>
      );

      fireEvent.click(screen.getByText(/קערת סביח/));
      expect(onOpenAssembly).not.toHaveBeenCalled();
      expect(onParentTap).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByTestId('kds-open-assembly-btn'));
      expect(onOpenAssembly).toHaveBeenCalledWith(101, expect.objectContaining({ menuItemId: 101 }));
      expect(onParentTap).toHaveBeenCalledTimes(1);
      unmount();
    }

    spy.mockRestore();
  });

  it('M7 & G2: KDS gates onOpenAssembly and useAssemblyCard with isPhone across all OrderCard lanes', () => {
    const kdsIndexPath = path.resolve(__dirname, '../index.jsx');
    const src = fs.readFileSync(kdsIndexPath, 'utf8');
    const orderCardCount = (src.match(/<OrderCard\b/g) || []).length;
    const gatedPropCount = (src.match(/onOpenAssembly=\{isPhone \? undefined :/g) || []).length;
    expect(orderCardCount).toBe(3);
    expect(gatedPropCount).toBe(3);
    expect(src).toContain('useAssemblyCard(isPhone ? null :');
  });
});

// @vitest-environment jsdom
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { layout, BIZ, installStorages } from "@/waiter/__tests__/fixtures";
installStorages();

vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ currentUser: { id: "u", business_id: "biz1", business_name: "קפה בדיקה" } }) }));
vi.mock("@/context/ThemeContext", () => ({ useTheme: () => ({ isDarkMode: false }) }));
vi.mock("@/context/MusicContext", () => ({ useMusic: () => ({ playbackTarget: null, setPlaybackTarget: () => {} }), default: React.createContext(null) }));
vi.mock("@/components/music/MiniMusicPlayer", () => ({ default: () => null }));
vi.mock("@/lib/supabase", () => ({ supabase: { rpc: async () => ({ data: null, error: { message: "offline" } }), from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: null, error: { message: "offline" } }) }) }) }) } }));
vi.mock("@/db/database", () => ({ default: { orders: { get: async () => null, where: () => ({ equals: () => ({ first: async () => null }) }) }, order_items: { where: () => ({ equals: () => ({ toArray: async () => [] }) }) }, menu_items: { bulkGet: async () => [] } } }));

import HostApp from "../HostApp";
import { HOLD_WINDOW_MIN, addReservation, emptyHost, reservationHoldingTable, seatReservation, seatTable } from "../hostState";

const HOST_KEY = `icaffeos.host.v1.${BIZ}`;
const t1 = layout.tables[0];
const t2 = layout.tables[1];
const mount = () => render(<MemoryRouter initialEntries={["/tables"]}><HostApp layoutLoader={async () => layout} /></MemoryRouter>);
const NOW = 1_700_000_000_000;

beforeEach(() => localStorage.clear());

describe("HOLD_WINDOW_MIN + reservationHoldingTable", () => {
  it("is 90 minutes and covers window boundaries, due/late, and exclusions", () => {
    expect(HOLD_WINDOW_MIN).toBe(90);
    const res = (at, extra = {}) => [{ id: "r1", tableId: t1.id, status: "booked", at, ...extra }];
    expect(reservationHoldingTable(res(NOW + 90 * 60000), t1.id, NOW)).toMatchObject({ id: "r1" });
    expect(reservationHoldingTable(res(NOW + 90 * 60000 + 1), t1.id, NOW)).toBeNull();
    expect(reservationHoldingTable(res(NOW), t1.id, NOW)).toMatchObject({ id: "r1" });
    expect(reservationHoldingTable(res(NOW - 20 * 60000), t1.id, NOW)).toMatchObject({ id: "r1" });
    expect(reservationHoldingTable(res(NOW + 30 * 60000, { status: "cancelled" }), t1.id, NOW)).toBeNull();
    expect(reservationHoldingTable(res(NOW + 30 * 60000, { status: "seated" }), t1.id, NOW)).toBeNull();
    expect(reservationHoldingTable(res(NOW + 30 * 60000, { tableId: t2.id }), t1.id, NOW)).toBeNull();
    expect(reservationHoldingTable(res(NOW + 120 * 60000), t1.id, NOW, 150)).toMatchObject({ id: "r1" });
    expect(reservationHoldingTable(res(NOW + 30 * 60000), null, NOW)).toBeNull();
  });
  it("picks the soonest of several booked holds on the same table", () => {
    const list = [
      { id: "late", tableId: t1.id, status: "booked", at: NOW + 80 * 60000 },
      { id: "soon", tableId: t1.id, status: "booked", at: NOW + 10 * 60000 },
    ];
    expect(reservationHoldingTable(list, t1.id, NOW).id).toBe("soon");
  });
});

describe("host desk: one panel at a time", () => {
  it("defaults to the list lane; opening an occupied table switches to details and the list tab returns", async () => {
    localStorage.setItem(HOST_KEY, JSON.stringify(seatTable(emptyHost(), t1.id, { guests: 2 })));
    mount();
    expect(await screen.findByTestId("host-desk")).toHaveAttribute("data-lane", "list");
    expect(screen.queryByTestId("host-list-tab")).toBeNull();
    fireEvent.click(screen.getByTestId(`host-table-${t1.code}`));
    await screen.findByTestId("table-bar");
    expect(screen.getByTestId("host-desk")).toHaveAttribute("data-lane", "details");
    expect(screen.getByTestId("host-list-tab")).toBeInTheDocument();
    expect(screen.getByTestId("host-panel")).toBeInTheDocument();
    expect(screen.getByTestId(`host-table-${t1.code}`)).toHaveAttribute("data-selected", "true");
    fireEvent.click(screen.getByTestId("host-list-tab"));
    expect(screen.getByTestId("host-desk")).toHaveAttribute("data-lane", "list");
    expect(screen.queryByTestId("host-list-tab")).toBeNull();
    expect(screen.getByTestId(`host-table-${t1.code}`)).toHaveAttribute("data-selected", "false");
  });
});

describe("held table: charcoal halo + reserved tent card; tap routes to the reservation card", () => {
  it("marks a free table held within the window and not one further out", async () => {
    const now = Date.now();
    let s = addReservation(emptyHost(), { name: "עדי", size: 2, at: now + 40 * 60000, tableId: t1.id, notes: "חלון" }, { now, id: "r_near" });
    s = addReservation(s, { name: "רחוק", size: 4, at: now + 120 * 60000, tableId: t2.id }, { now, id: "r_far" });
    localStorage.setItem(HOST_KEY, JSON.stringify(s));
    mount();
    const held = await screen.findByTestId(`host-table-${t1.code}`);
    expect(held).toHaveAttribute("data-reserved", "true");
    expect(held).toHaveAttribute("data-status", "free");
    const halo = screen.getByTestId(`reserved-${t1.code}`);
    expect(halo).toHaveAttribute("data-halo", "soft");
    const ring = halo.querySelector("[stroke]");
    expect(ring).toBeTruthy();
    expect(ring.getAttribute("fill")).toBe("none"); // outline only, no fill over the top
    expect(screen.getByTestId(`prop-reserved-${t1.code}`)).toBeInTheDocument();
    expect(screen.getByTestId(`prop-reserved-${t1.code}`).querySelector("image").getAttribute("href")).toMatch(/reserved-1\.png$/);
    expect(screen.getByTestId(`host-table-${t2.code}`)).toHaveAttribute("data-reserved", "false");
    expect(screen.queryByTestId(`reserved-${t2.code}`)).toBeNull();
    expect(screen.queryByTestId("focus-dim")).toBeNull();
  });

  it("tapping a held free table does not open details; it selects and shows that reservation card", async () => {
    const now = Date.now();
    const s = addReservation(emptyHost(), { name: "עדי", size: 2, at: now + 15 * 60000, tableId: t1.id, notes: "חלון" }, { now, id: "r_near" });
    localStorage.setItem(HOST_KEY, JSON.stringify(s));
    mount();
    await screen.findByTestId(`host-table-${t1.code}`);
    fireEvent.click(screen.getByTestId(`host-table-${t1.code}`));
    expect(screen.getByTestId("host-desk")).toHaveAttribute("data-lane", "list");
    expect(screen.queryByTestId("table-bar")).toBeNull();
    expect(screen.queryByTestId("host-sheet")).toBeNull();
    const card = screen.getByTestId("res-card-עדי");
    expect(card).toHaveAttribute("data-selected", "true");
    expect(card).toHaveTextContent("חלון");
    expect(card).toHaveTextContent("👥 2");
    expect(screen.getByTestId(`host-table-${t1.code}`)).toHaveAttribute("data-focus", "true");
    expect(screen.getByTestId(`reserved-${t1.code}`)).toHaveAttribute("data-halo", "strong");
    expect(screen.queryByTestId("focus-dim")).toBeNull();
    expect(screen.getByTestId(`host-table-${t2.code}`)).toHaveAttribute("data-focus", "none");
  });

  it("an unreserved free table still opens the seating form", async () => {
    mount();
    fireEvent.click(await screen.findByTestId(`host-table-${t1.code}`));
    expect(await screen.findByTestId("host-sheet")).toBeInTheDocument();
    expect(screen.queryByTestId("table-bar")).toBeNull();
  });

  it("once the reserved party is seated, tapping the table opens the details panel", async () => {
    const now = Date.now();
    let s = addReservation(emptyHost(), { name: "עדי", size: 2, at: now + 15 * 60000, tableId: t1.id }, { now, id: "r_near" });
    s = seatReservation(s, "r_near", t1.id, { now });
    localStorage.setItem(HOST_KEY, JSON.stringify(s));
    mount();
    const g = await screen.findByTestId(`host-table-${t1.code}`);
    expect(g).toHaveAttribute("data-reserved", "false");
    expect(g).toHaveAttribute("data-status", "seated");
    fireEvent.click(g);
    await screen.findByTestId("table-bar");
    expect(screen.getByTestId("host-desk")).toHaveAttribute("data-lane", "details");
  });
});

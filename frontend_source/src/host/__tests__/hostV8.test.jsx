// @vitest-environment jsdom
import React from "react";
import fs from "node:fs";
import path from "node:path";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { layout, BIZ, installStorages } from "@/waiter/__tests__/fixtures";
installStorages();

vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ currentUser: { id: "u", business_id: "biz1", business_name: "קפה בדיקה" } }) }));
vi.mock("@/context/ThemeContext", () => ({ useTheme: () => ({ isDarkMode: false }) }));
vi.mock("@/context/MusicContext", () => ({ useMusic: () => ({ playbackTarget: null, setPlaybackTarget: () => {} }), default: React.createContext(null) }));
vi.mock("@/components/music/MiniMusicPlayer", () => ({ default: () => null }));
vi.mock("@/lib/supabase", () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: null, error: { message: "offline" } }) }) }) }) } }));

import HostApp from "../HostApp";
import { addReservation, addWaiting, emptyHost } from "../hostState";

const HOST_KEY = `icaffeos.host.v1.${BIZ}`;
const mount = () => render(
  <MemoryRouter initialEntries={["/tables"]}>
    <HostApp layoutLoader={async () => layout} />
  </MemoryRouter>,
);

beforeEach(() => localStorage.clear());

describe("host V8: visible הושב confirm on an empty table", () => {
  it("does not size the sliding track's height as width+panel (that clipped the confirm button)", () => {
    const css = fs.readFileSync(path.resolve(__dirname, "../hostDesk.css"), "utf8");
    const track = css.split("@media (min-width: 768px)")[1]?.split(".host-track {")[1]?.split("}")[0] || "";
    expect(track).toMatch(/flex-direction:\s*row/);
    expect(track).not.toMatch(/flex:\s*0 0 calc\(100% \+ var\(--host-panel\)\)/);
    expect(track).toMatch(/flex:\s*1 1 0/);
    expect(track).toMatch(/max-height:\s*100%/);
    expect(track).toMatch(/min-height:\s*0/);
  });

  it("renders a primary הושב button; seating uses the stepper count and opens the seated details view", async () => {
    mount();
    fireEvent.click(await screen.findByTestId("host-table-2"));
    const confirm = await screen.findByTestId("seat-confirm");
    expect(confirm).toHaveTextContent("הושב");
    expect(confirm.className).toMatch(/bg-slate-900/);
    expect(screen.getByTestId("seat-and-order")).toBeInTheDocument();
    expect(screen.getByTestId("guests-value")).toHaveTextContent("2");
    fireEvent.click(screen.getByTestId("guests-plus"));
    fireEvent.click(screen.getByTestId("guests-plus"));
    expect(screen.getByTestId("guests-value")).toHaveTextContent("4");
    fireEvent.click(confirm);
    await waitFor(() => expect(screen.getByTestId("host-table-2")).toHaveAttribute("data-status", "seated"));
    expect(screen.getByTestId("table-bar")).toBeInTheDocument();
    expect(screen.getByTestId("host-desk")).toHaveAttribute("data-lane", "details");
    const stored = JSON.parse(localStorage.getItem(HOST_KEY));
    expect(stored.tables.t2).toMatchObject({ status: "seated", guests: 4 });
  });

  it("reservation-seating (card הושבה on a pre-assigned free table) still seats and opens details", async () => {
    const s = addReservation(emptyHost(), { name: "מיכל", size: 4, tableId: "t2" }, { id: "r1" });
    localStorage.setItem(HOST_KEY, JSON.stringify(s));
    mount();
    await screen.findByTestId("res-card-מיכל");
    fireEvent.click(screen.getByTestId("res-seat-מיכל"));
    await waitFor(() => expect(screen.getByTestId("host-table-2")).toHaveAttribute("data-status", "seated"));
    expect(screen.getByTestId("table-bar")).toBeInTheDocument();
    const stored = JSON.parse(localStorage.getItem(HOST_KEY));
    expect(stored.tables.t2).toMatchObject({ status: "seated", guests: 4 });
    expect(stored.reservations[0].status).toBe("seated");
  });

  it("waitlist-seating still prompts for a free table, then seats that party", async () => {
    localStorage.setItem(HOST_KEY, JSON.stringify(addWaiting(emptyHost(), { name: "דני", size: 3 }, { id: "w1" })));
    mount();
    await screen.findByTestId("host-panel");
    fireEvent.click(screen.getByTestId("host-panel-tab-waitlist"));
    fireEvent.click(await screen.findByTestId("wl-seat-דני"));
    expect(screen.getByTestId("pick-banner")).toHaveTextContent("דני");
    fireEvent.click(screen.getByTestId("host-table-2"));
    await waitFor(() => expect(screen.getByTestId("host-table-2")).toHaveAttribute("data-status", "seated"));
    expect(screen.getByTestId("table-bar")).toBeInTheDocument();
    const stored = JSON.parse(localStorage.getItem(HOST_KEY));
    expect(stored.tables.t2).toMatchObject({ status: "seated", guests: 3 });
  });
});

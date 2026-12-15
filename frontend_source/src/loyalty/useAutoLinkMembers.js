/**
 * Auto-link at seating: a table seated from a reservation keeps the booker's phone (hostState.seatReservation → entry.guest).
 * If that phone is a club member, the member is attached to the table (entry.member) without the waiter asking;
 * the table's POS order then opens with that customer already set.
 */
import { useEffect, useRef } from 'react';
import { attachMember } from '@/host/hostState';
import { clubActive, isMemberPhone, normalizePhone } from './loyaltyLogic';

/** Pure: tables that were seated from a reservation with a valid phone and have no member yet. */
export function pendingMemberLinks(tables) {
  return Object.entries(tables || {})
    .filter(([, e]) => e && e.guest && isMemberPhone(e.guest.phone) && !e.member && e.status !== 'dirty')
    .map(([tableId, e]) => ({ tableId, phone: normalizePhone(e.guest.phone) }));
}

/** Pure: attach only if the table still holds the same booked guest (it may have been cleared/transferred meanwhile). */
export function linkMemberIfSameGuest(state, tableId, phone, member) {
  const e = state.tables?.[tableId];
  if (!e || !e.guest || normalizePhone(e.guest.phone) !== phone || e.member) return state;
  return attachMember(state, tableId, { ...member, via: 'reservation' });
}

export function useAutoLinkMembers(host, updateHost, club) {
  const tried = useRef(new Set());
  const on = club.ready && clubActive(club.settings);
  useEffect(() => {
    if (!on) return;
    pendingMemberLinks(host.tables).forEach(({ tableId, phone }) => {
      const k = `${tableId}|${phone}`;
      if (tried.current.has(k)) return;
      tried.current.add(k);
      club.backend.lookup(phone).then((m) => { if (m) updateHost((s) => linkMemberIfSameGuest(s, tableId, phone, m)); }).catch(() => {});
    });
  }, [host.tables, on, club.backend, updateHost]);
}

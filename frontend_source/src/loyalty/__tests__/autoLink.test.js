import { describe, it, expect } from 'vitest';
import { addReservation, attachMember, clearTable, emptyHost, seatReservation, transferTable } from '@/host/hostState';
import { linkMemberIfSameGuest, pendingMemberLinks } from '../useAutoLinkMembers';

const NOW = 1_800_000_000_000;
const booked = () => addReservation(emptyHost(), { name: 'מיכל אברהם', size: 4, phone: '052-5550188', at: NOW, tableId: 't4' }, { now: NOW, id: 'r1' });

describe('seating from a reservation keeps the booker', () => {
  it('entry.guest carries name + phone + reservation id', () => {
    const s = seatReservation(booked(), 'r1', 't4', { now: NOW });
    expect(s.tables.t4.guest).toEqual({ name: 'מיכל אברהם', phone: '052-5550188', reservationId: 'r1' });
    expect(s.tables.t4.guests).toBe(4);
    expect(s.reservations[0].status).toBe('seated');
  });
  it('walk-in seating has no guest', () => {
    const s = addReservation(emptyHost(), { name: 'x', size: 2, at: NOW }, { now: NOW, id: 'r2' });
    expect(seatReservation(s, 'r2', 't1', { now: NOW }).tables.t1.guest).toEqual({ name: 'x', phone: '', reservationId: 'r2' });
  });
});

describe('auto-link', () => {
  it('pending = seated-from-reservation with a mobile phone and no member', () => {
    const s = seatReservation(booked(), 'r1', 't4', { now: NOW });
    expect(pendingMemberLinks(s.tables)).toEqual([{ tableId: 't4', phone: '0525550188' }]);
  });
  it('links the member when the same guest is still at the table', () => {
    const s = seatReservation(booked(), 'r1', 't4', { now: NOW });
    const n = linkMemberIfSameGuest(s, 't4', '0525550188', { id: 'm3', phone: '0525550188', name: 'מיכל אברהם', points: 3 });
    expect(n.tables.t4.member).toEqual({ id: 'm3', phone: '0525550188', name: 'מיכל אברהם', via: 'reservation' });
    expect(pendingMemberLinks(n.tables)).toEqual([]);
    expect(n.tables.t4.member.points).toBeUndefined(); // balances are never stored on the table
  });
  it('does nothing if the table was cleared meanwhile', () => {
    const s = clearTable(seatReservation(booked(), 'r1', 't4', { now: NOW }), 't4');
    expect(linkMemberIfSameGuest(s, 't4', '0525550188', { phone: '0525550188' })).toBe(s);
  });
  it('member moves with a table transfer and can be detached', () => {
    let s = seatReservation(booked(), 'r1', 't4', { now: NOW });
    s = linkMemberIfSameGuest(s, 't4', '0525550188', { id: 'm3', phone: '0525550188', name: 'מיכל' });
    s = transferTable(s, 't4', 't9');
    expect(s.tables.t9.member.id).toBe('m3');
    expect(attachMember(s, 't9', null).tables.t9.member).toBeUndefined();
  });
  it('attachMember is a no-op on a free table and when unchanged', () => {
    const s = emptyHost();
    expect(attachMember(s, 't1', { phone: '0541234567' })).toBe(s);
    let t = seatReservation(booked(), 'r1', 't4', { now: NOW });
    t = attachMember(t, 't4', { id: 'm3', phone: '0525550188', name: 'מ' });
    expect(attachMember(t, 't4', { id: 'm3', phone: '0525550188', name: 'מ' })).toBe(t);
  });
});

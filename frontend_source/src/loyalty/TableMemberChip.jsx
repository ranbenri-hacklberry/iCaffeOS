/** Host table details: the club member attached to the table (balances loaded live, never stored on the table). */
import React, { useEffect, useState } from 'react';
import { MemberBadge } from './MemberBadge';

export function TableMemberChip({ member, club }) {
  const [live, setLive] = useState(null);
  useEffect(() => {
    let a = true;
    setLive(null);
    club.backend.lookup(member.phone).then((m) => a && setLive(m)).catch(() => {});
    return () => { a = false; };
  }, [member.phone, club.backend]);
  const m = live || { ...member, points: 0, cashback: null, freeCredits: 0 };
  return <MemberBadge member={m} settings={club.settings} autoLinked={member.via === 'reservation'} compact />;
}
export default TableMemberChip;

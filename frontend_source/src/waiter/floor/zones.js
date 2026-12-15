// COPIED from the ch10-seating worktree (feat/ch10-seating-onboarding, pages/onboarding/floor). Replace with a shared import when that branch merges.
/** Seating zone kinds. Each zone is a room in the layout with its own dimensions, tables and style photo. */
export const ZONE_KINDS = [
  { id: 'inside', label: 'פנים', icon: '🏠' },
  { id: 'terrace', label: 'מרפסת', icon: '☀️' },
  { id: 'garden', label: 'גינה', icon: '🌿' },
  { id: 'bar', label: 'בר', icon: '🍸' },
  { id: 'other', label: 'אחר', icon: '•' },
];
export const isZoneKind = (k) => ZONE_KINDS.some((z) => z.id === k);

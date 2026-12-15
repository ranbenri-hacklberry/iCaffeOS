/**
 * Pure payment maths for the guest "pay" panel. `pay` is the server's view:
 *   { total, balance, units:[{key,name,price,paid}], equal:{n,paid,share}|null, modes:{full,equal,items} }
 * A plan is { mode:'full'|'equal'|'items', amount, units?, equalN? } — `amount` never includes the tip (tip is separate).
 * The server recomputes the amount itself and rejects a mismatch, so the browser can never under-pay.
 */
const r2 = (n) => Math.round(n * 100) / 100;

export const TIP_PRESETS = [0, 10, 12, 15];

export function planFull(pay) { return { mode: 'full', amount: r2(pay.balance) }; }

/** Equal split in N ways. Later shares of a running split keep N; the last share takes the rounding remainder. */
export function planEqual(pay, n) {
  const N = pay.equal ? pay.equal.n : Math.min(12, Math.max(2, Math.floor(n) || 2));
  const last = pay.equal ? pay.equal.paid + 1 >= pay.equal.n : false;
  const share = last ? pay.balance : Math.min(pay.balance, r2(pay.total / N));
  return { mode: 'equal', amount: r2(share), equalN: N };
}

/** Split by items: paid units and units another phone is paying right now (60 s lock) can never be ticked. */
export function planItems(pay, selectedKeys) {
  const free = new Map(pay.units.filter((u) => !u.paid && !u.locked).map((u) => [u.key, u]));
  const units = [...new Set(selectedKeys)].filter((k) => free.has(k));
  return { mode: 'items', amount: r2(units.reduce((s, k) => s + free.get(k).price, 0)), units };
}

/** tip = { kind:'none'|'pct'|'custom', value } → shekels (never above the amount itself). */
export function tipAmount(amount, tip) {
  if (!tip || tip.kind === 'none') return 0;
  const v = Number(tip.value) || 0;
  const t = tip.kind === 'pct' ? (amount * v) / 100 : v;
  return r2(Math.min(Math.max(0, t), amount));
}

export const planFor = (pay, mode, { equalN = 2, selected = [] } = {}) =>
  (mode === 'equal' ? planEqual(pay, equalN) : mode === 'items' ? planItems(pay, selected) : planFull(pay));

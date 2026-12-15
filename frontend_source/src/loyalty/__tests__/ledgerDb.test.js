// DB-level guarantees of the cashback ledger, run against the THROWAWAY scratch Postgres (never a real database):
//   /Users/rani/scratch/loyalty-migration-20261206/rebuild_scratch.sh  (port 55439, socket /tmp) with the migration applied.
// Skipped automatically when the scratch DB is not reachable. Every case runs inside BEGIN … ROLLBACK, so nothing persists.
import { describe, it, expect, beforeAll } from 'vitest';
import { execFileSync } from 'node:child_process';

const PSQL = process.env.LOYALTY_PSQL || '/opt/homebrew/bin/psql';
const ARGS = ['-h', process.env.LOYALTY_PG_HOST || '/tmp', '-p', process.env.LOYALTY_PG_PORT || '55439', '-U', 'postgres', '-d', 'scratch', '-v', 'ON_ERROR_STOP=1', '-At'];
const A = '22222222-2222-2222-2222-222222222222';
const O = (n) => `00000000-0000-0000-0000-0000000000f${n}`;

const sql = (body) => {
  try { return { ok: true, out: execFileSync(PSQL, [...ARGS, '-c', body], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 20000 }) }; }
  catch (e) { return { ok: false, out: String(e.stderr || e.message) }; }
};
const lastRow = (out) => out.trim().split('\n').filter((l) => l && l !== 'ROLLBACK').pop();
let ready = false;
beforeAll(() => { const r = sql("select to_regclass('public.loyalty_cashback_ledger') is not null"); ready = r.ok && r.out.trim() === 't'; });

// one rolled-back transaction: fixtures + the statement under test
const run = (stmt) => sql(`begin;
  update businesses set settings = coalesce(settings,'{}'::jsonb) || '{"loyalty":{"cashback":{"enabled":true,"percent":5}}}' where id='${A}';
  insert into employees(email,business_id,auth_user_id) values ('t@t','${A}','00000000-0000-0000-0000-00000000bbbb');
  select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000bbbb',true);
  insert into orders(id,business_id,customer_phone,payment_method,total_amount,is_paid,is_refund) values
    ('${O(1)}','${A}','0549990001','credit_card',84,true,false),
    ('${O(2)}','${A}','0549990001','gift_card',50,true,false),
    ('${O(3)}','${A}','0549990001','oth',228,true,false),
    ('${O(4)}','${A}','0549990001','cash',0,true,false),
    ('${O(5)}','${A}','0549990001','credit_card',100,true,false),
    ('${O(6)}','${A}','0549990001','cash',60,true,false),
    ('${O(7)}','${A}','0549990001','credit_card',40,false,false);
  ${stmt}
  rollback;`);
const earnRow = (order, method, amount = 2.5) => `insert into loyalty_cashback_ledger(business_id,card_id,customer_phone,order_id,entry_type,amount,gross_total,base_amount,percent,payment_method)
  select business_id,id,customer_phone,${order},'earn',${amount},50,50,5,'${method}' from loyalty_cards where business_id='${A}' and customer_phone='0549990001';`;
const withCard = `insert into loyalty_cards(customer_phone,business_id) values ('0549990001','${A}') on conflict do nothing;`;

describe('cashback ledger — DB guarantees (scratch Postgres)', () => {
  const need = (fn) => () => { if (!ready) { console.warn('scratch Postgres not reachable — skipped'); return; } fn(); };

  it('voucher (gift_card) earn is rejected by the DB', need(() => {
    const r = run(`${withCard} ${earnRow(`'${O(2)}'`, 'gift_card')}`);
    expect(r.ok).toBe(false); expect(r.out).toContain('loyalty_ledger_earn_method_chk');
    const rpc = run(`${withCard} select loyalty_cashback_apply('${O(2)}','0549990001')->>'earn_skipped';`);
    expect(rpc.out).toContain('method_not_eligible');
  }));
  it('OTH earn is rejected by the DB (total_amount 228 does not matter)', need(() => {
    const r = run(`${withCard} ${earnRow(`'${O(3)}'`, 'oth', 11.4)}`);
    expect(r.ok).toBe(false); expect(r.out).toContain('loyalty_ledger_earn_method_chk');
    expect(run(`${withCard} select loyalty_cashback_apply('${O(3)}','0549990001')->>'earn_skipped';`).out).toContain('method_not_eligible');
  }));
  it('zero / negative amounts are rejected by the DB; a zero-total order records nothing', need(() => {
    expect(run(`${withCard} ${earnRow(`'${O(4)}'`, 'cash', 0)}`).out).toContain('loyalty_ledger_amount_chk');
    expect(run(`${withCard} ${earnRow(`'${O(4)}'`, 'cash', -1)}`).out).toContain('loyalty_ledger_amount_chk');
    const rpc = run(`${withCard} select loyalty_cashback_apply('${O(4)}','0549990001')->>'earn_skipped'; select count(*) from loyalty_cashback_ledger where order_id='${O(4)}';`);
    expect(rpc.out).toContain('zero_amount'); expect(lastRow(rpc.out)).toBe('0');
  }));
  it('orphan rows are rejected (unknown/NULL order, unknown/NULL card)', need(() => {
    const ins = (o, c) => `insert into loyalty_cashback_ledger(business_id,card_id,customer_phone,order_id,entry_type,amount,gross_total,base_amount,percent,payment_method) values ('${A}',${c},'0549990001',${o},'earn',1,20,20,5,'cash');`;
    const cardId = `(select id from loyalty_cards where business_id='${A}' limit 1)`;
    for (const [o, c] of [['gen_random_uuid()', cardId], ['NULL', cardId], [`'${O(1)}'`, 'gen_random_uuid()'], [`'${O(1)}'`, 'NULL']]) {
      const r = run(`${withCard} ${ins(o, c)}`);
      expect(r.ok, `${o} / ${c}`).toBe(false); expect(r.out).toMatch(/orphan|violates (not-null|foreign key)/);
    }
  }));
  it('a second earn for the same order is rejected (unique per order+type); the RPC replay is a no-op', need(() => {
    const r = run(`${withCard} select loyalty_cashback_apply('${O(1)}','0549990001'); ${earnRow(`'${O(1)}'`, 'credit_card', 4.2)}`);
    expect(r.ok).toBe(false); expect(r.out).toContain('loyalty_ledger_order_type_uniq');
    const replay = run(`${withCard} select loyalty_cashback_apply('${O(1)}','0549990001'); select loyalty_cashback_apply('${O(1)}','0549990001'); select count(*) from loyalty_cashback_ledger where order_id='${O(1)}';`);
    expect(lastRow(replay.out)).toBe('1');
  }));
  it('cached balance equals SUM(ledger) and cannot be edited by hand', need(() => {
    const r = run(`${withCard} select loyalty_cashback_apply('${O(1)}','0549990001'); select in_sync, balance from loyalty_cashback_balances where customer_phone='0549990001' and business_id='${A}';`);
    expect(lastRow(r.out)).toBe('t|4.20');
    expect(run(`${withCard} update loyalty_cards set cashback_balance = 99 where customer_phone='0549990001';`).out).toContain('can only change through loyalty_cashback_ledger');
  }));

  // ── v2: separate redeem line, voucher/OTH no-redeem, refunds, post-paid ──
  const apply = (o, redeem = 0) => `select loyalty_cashback_apply('${o}','0549990001',${redeem});`;
  const bal = `select cashback_balance from loyalty_cards where business_id='${A}' and customer_phone='0549990001';`;
  const sync = `select in_sync from loyalty_cashback_balances where customer_phone='0549990001' and business_id='${A}';`;
  const seed = `${withCard} ${apply(O(1))}`; // balance 4.20 from order 1

  it('voucher can NOT redeem cashback: RPC refuses and the DB rejects a hand-written redeem row (CHECK)', need(() => {
    const rpc = run(`${seed} select loyalty_cashback_apply('${O(2)}','0549990001',2)->>'error';`);
    expect(lastRow(rpc.out)).toBe('redeem_not_allowed_on_voucher');
    const hand = run(`${seed} insert into loyalty_cashback_ledger(business_id,card_id,customer_phone,order_id,entry_type,amount,gross_total,payment_method)
      select business_id,id,customer_phone,'${O(2)}','redeem',2,50,'gift_card' from loyalty_cards where business_id='${A}' and customer_phone='0549990001';`);
    expect(hand.ok).toBe(false); expect(hand.out).toContain('loyalty_ledger_redeem_method_chk');
    expect(lastRow(run(`${seed} ${bal}`).out)).toBe('4.20'); // nothing was taken
  }));
  it('OTH can NOT redeem cashback either (RPC + CHECK)', need(() => {
    expect(lastRow(run(`${seed} select loyalty_cashback_apply('${O(3)}','0549990001',2)->>'error';`).out)).toBe('redeem_not_allowed_on_oth');
    const hand = run(`${seed} insert into loyalty_cashback_ledger(business_id,card_id,customer_phone,order_id,entry_type,amount,gross_total,payment_method)
      select business_id,id,customer_phone,'${O(3)}','redeem',2,228,'oth' from loyalty_cards where business_id='${A}' and customer_phone='0549990001';`);
    expect(hand.ok).toBe(false); expect(hand.out).toContain('loyalty_ledger_redeem_method_chk');
  }));
  it('redeem is a SEPARATE line: orders.total_amount stays full, net = total - redeemed, earn is on the net', need(() => {
    const r = run(`${seed} ${apply(O(6), 4.2)} select total_amount from orders where id='${O(6)}'; select gross_total||'|'||redeemed_net||'|'||earned_net from loyalty_order_cashback where order_id='${O(6)}';`);
    const rows = r.out.trim().split('\n').filter((l) => l && l !== 'ROLLBACK');
    expect(rows.at(-2)).toBe('60.00');
    expect(rows.at(-1)).toBe('60.00|4.20|2.79'); // (60 - 4.20) * 5% = 2.79
  }));
  it('redeem above the order total or above the balance is refused', need(() => {
    expect(lastRow(run(`${seed} select loyalty_cashback_apply('${O(4)}','0549990001',1)->>'error';`).out)).toBe('redeem_exceeds_total');
    expect(lastRow(run(`${seed} select loyalty_cashback_apply('${O(6)}','0549990001',9)->>'error';`).out)).toBe('insufficient_balance');
  }));
  it('post-paid: an unpaid order earns nothing; once paid, the same call earns exactly once', need(() => {
    const before = run(`${withCard} select loyalty_cashback_apply('${O(7)}','0549990001')->>'error';`);
    expect(lastRow(before.out)).toBe('order_not_paid');
    const after = run(`${withCard} update orders set is_paid=true where id='${O(7)}'; ${apply(O(7))} ${apply(O(7))} select count(*)||'|'||sum(amount) from loyalty_cashback_ledger where order_id='${O(7)}'; ${sync}`);
    const rows = after.out.trim().split('\n').filter((l) => l && l !== 'ROLLBACK');
    expect(rows.at(-2)).toBe('1|2.00'); expect(rows.at(-1)).toBe('t');
  }));
  it('offline-later: the call made when the synced order finally exists is the same idempotent call (replays are no-ops)', need(() => {
    const r = run(`${withCard} ${apply(O(5))} ${apply(O(5))} ${apply(O(5))} select count(*) from loyalty_cashback_ledger where order_id='${O(5)}'; ${bal}`);
    const rows = r.out.trim().split('\n').filter((l) => l && l !== 'ROLLBACK');
    expect(rows.at(-2)).toBe('1'); expect(rows.at(-1)).toBe('5.00');
  }));
  it('full refund: NEW reversal rows restore the redeem and reverse the earn; a repeated key adds nothing', need(() => {
    const rev = (k) => `select loyalty_cashback_reverse('${O(6)}',60,'${k}');`;
    const r = run(`${seed} ${apply(O(6), 4.2)} ${bal} ${rev('k1')} ${bal} ${rev('k1')} select count(*) from loyalty_cashback_ledger where order_id='${O(6)}'; ${sync}`);
    const rows = r.out.trim().split('\n').filter((l) => l && l !== 'ROLLBACK');
    expect(rows.at(-6)).toBe('2.79');  // 4.20 - 4.20 redeem + 2.79 earn
    expect(rows.at(-4)).toBe('4.20');  // earn reversed (-2.79) and redeem restored (+4.20)
    expect(rows.at(-2)).toBe('4');     // earn, redeem, earn_reversal, redeem_reversal — history only grows
    expect(rows.at(-1)).toBe('t');
  }));
  it('partial refunds are proportional and cumulative, capped at the original (no double reversal)', need(() => {
    const rev = (amt, k) => `select loyalty_cashback_reverse('${O(5)}',${amt},'${k}');`;
    const reversed = `select coalesce(sum(amount),0) from loyalty_cashback_ledger where order_id='${O(5)}' and entry_type='earn_reversal';`;
    const r = run(`${withCard} ${apply(O(5))} ${rev(40, 'a')} ${reversed} ${rev(20, 'b')} ${reversed} ${rev(100, 'c')} ${reversed} ${rev(10, 'd')} ${reversed} ${bal} ${sync}`);
    const rows = r.out.trim().split('\n').filter((l) => /^[0-9.t]+$/.test(l));
    expect(rows.slice(-6)).toEqual(['2.00', '3.00', '5.00', '5.00', '0.00', 't']);
  }));
  it('reversal rows are guarded: unique per (row, refund), never above the original, must reference a row, ledger is append-only', need(() => {
    const dup = run(`${withCard} ${apply(O(5))} select loyalty_cashback_reverse('${O(5)}',40,'a');
      insert into loyalty_cashback_ledger(business_id,card_id,customer_phone,order_id,entry_type,amount,reverses_id,refund_id,payment_method)
      select business_id,card_id,customer_phone,order_id,'earn_reversal',0.5,reverses_id,refund_id,payment_method from loyalty_cashback_ledger where entry_type='earn_reversal' and order_id='${O(5)}' limit 1;`);
    expect(dup.ok).toBe(false); expect(dup.out).toContain('loyalty_ledger_reversal_uniq');
    const over = run(`${withCard} ${apply(O(5))} select loyalty_cashback_reverse('${O(5)}',100,'a');
      insert into loyalty_cashback_refunds(business_id,order_id,card_id,refund_key,refund_amount,gross_total)
      select business_id,order_id,card_id,'zz',1,100 from loyalty_cashback_ledger where entry_type='earn' and order_id='${O(5)}';
      insert into loyalty_cashback_ledger(business_id,card_id,customer_phone,order_id,entry_type,amount,reverses_id,refund_id,payment_method)
      select e.business_id,e.card_id,e.customer_phone,e.order_id,'earn_reversal',0.5,e.id,(select id from loyalty_cashback_refunds where refund_key='zz'),e.payment_method from loyalty_cashback_ledger e where e.entry_type='earn' and e.order_id='${O(5)}';`);
    expect(over.ok).toBe(false); expect(over.out).toContain('cannot reverse more than the original');
    const orphanRev = run(`${withCard} ${apply(O(5))}
      insert into loyalty_cashback_ledger(business_id,card_id,customer_phone,order_id,entry_type,amount,payment_method)
      select business_id,id,customer_phone,'${O(5)}','earn_reversal',1,'credit_card' from loyalty_cards where business_id='${A}' and customer_phone='0549990001';`);
    expect(orphanRev.ok).toBe(false); expect(orphanRev.out).toMatch(/loyalty_ledger_shape_chk|orphan reversal rejected/);
    expect(run(`${withCard} ${apply(O(5))} update loyalty_cashback_ledger set amount = 9;`).out).toContain('append-only');
    expect(run(`${withCard} ${apply(O(5))} delete from loyalty_cashback_ledger;`).out).toContain('append-only');
  }));
  it('the customer is refunded the NET (gross − cashback); a repeated key adds nothing', need(() => {
    const r = run(`${seed} ${apply(O(6), 4.2)} select loyalty_cashback_reverse('${O(6)}',60,'net1')->>'refunded_to_customer'; select loyalty_cashback_reverse('${O(6)}',60,'net1')->>'refunded_to_customer';`);
    const rows = r.out.trim().split('\n').filter((l) => l && l !== 'ROLLBACK');
    expect(rows.at(-2)).toBe('55.80'); // 60 - 4.20
    expect(rows.at(-1)).toBe('0');
  }));
  it('earn reversal is capped so the balance never goes negative (CHECK holds)', need(() => {
    // O(1) earns 4.20; O(6) spends it (redeem 4.20) and earns 2.79 → balance 2.79. Refunding O(1) would reverse 4.20, capped at 2.79.
    const r = run(`${withCard} ${apply(O(1))} ${apply(O(6), 4.2)} ${bal} select loyalty_cashback_reverse('${O(1)}',84,'cap')->>'reversed_earn'; ${bal} ${sync}`);
    const rows = r.out.trim().split('\n').filter((l) => /^[0-9.t]+$/.test(l));
    expect(rows.slice(-4)).toEqual(['2.79', '2.79', '0.00', 't']);
    // the >= 0 CHECK is on the table: a hand-written earn_reversal that would go below 0 is rejected
    const over = run(`${withCard} ${apply(O(1))} ${apply(O(6), 4.2)} select loyalty_cashback_reverse('${O(1)}',84,'cap');
      insert into loyalty_cashback_refunds(business_id,order_id,card_id,refund_key,refund_amount,gross_total)
      select business_id,order_id,card_id,'over',1,84 from loyalty_cashback_ledger where order_id='${O(1)}' and entry_type='earn';
      insert into loyalty_cashback_ledger(business_id,card_id,customer_phone,order_id,entry_type,amount,reverses_id,refund_id,payment_method)
      select e.business_id,e.card_id,e.customer_phone,e.order_id,'earn_reversal',0.01,e.id,(select id from loyalty_cashback_refunds where refund_key='over' and order_id='${O(1)}'),e.payment_method
      from loyalty_cashback_ledger e where e.order_id='${O(1)}' and e.entry_type='earn';`);
    expect(over.ok).toBe(false);
    expect(over.out).toMatch(/loyalty_cards_cashback_nonneg|violates check constraint|cannot reverse more than the original|would make the balance negative/);
  }));

});

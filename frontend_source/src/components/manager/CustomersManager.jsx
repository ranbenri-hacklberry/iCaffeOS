import React, { useEffect, useMemo, useState } from 'react';
import { Users, Search, Phone, Download, Loader2, Coffee, RefreshCw } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { tr, uiDir, uiLocale } from '@/lib/i18n/tr';

// Read-only customer list for management: customers table + their order history (last 365 days).
// Nothing here writes to the database.
const normPhone = (p) => String(p || '').replace(/\D/g, '').replace(/^972/, '0');
const DAY = 24 * 60 * 60 * 1000;

export default function CustomersManager() {
  const { currentUser } = useAuth();
  const businessId = currentUser?.business_id;
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('last');

  const load = async () => {
    if (!businessId) return;
    setLoading(true);
    setError('');
    try {
      const since = new Date(Date.now() - 365 * DAY).toISOString();
      const [cust, ord] = await Promise.all([
        supabase.from('customers').select('*').eq('business_id', businessId).order('created_at', { ascending: false }).limit(5000),
        supabase.from('orders').select('customer_id, customer_phone, customer_name, total_amount, is_refund, created_at')
          .eq('business_id', businessId).gte('created_at', since).order('created_at', { ascending: false }).limit(20000),
      ]);
      if (cust.error) throw cust.error;
      const map = new Map();
      const keyOf = (id, phone) => (id ? `id:${id}` : phone ? `ph:${phone}` : null);
      for (const c of cust.data || []) {
        const phone = normPhone(c.phone_number || c.phone);
        const rec = { id: c.id, name: c.name || '', phone, loyalty: c.loyalty_coffee_count ?? 0, joined: c.created_at, orders: 0, total: 0, last: null, source: 'club' };
        map.set(`id:${c.id}`, rec);
        if (phone) map.set(`ph:${phone}`, rec);
      }
      for (const o of ord.data || []) {
        const phone = normPhone(o.customer_phone);
        let rec = (o.customer_id && map.get(`id:${o.customer_id}`)) || (phone && map.get(`ph:${phone}`));
        if (!rec) {
          const k = keyOf(null, phone);
          if (!k) continue; // anonymous walk-in
          rec = { id: k, name: o.customer_name || '', phone, loyalty: null, joined: null, orders: 0, total: 0, last: null, source: 'orders' };
          map.set(k, rec);
        }
        if (!rec.name && o.customer_name) rec.name = o.customer_name;
        if (!o.is_refund) { rec.orders += 1; rec.total += Number(o.total_amount) || 0; }
        if (!rec.last || o.created_at > rec.last) rec.last = o.created_at;
      }
      setRows([...new Set(map.values())]);
    } catch (e) {
      setError(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, [businessId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const qd = q.replace(/\D/g, '');
    let r = rows.filter((x) => !q || x.name.toLowerCase().includes(q) || (qd && x.phone.includes(qd)));
    const by = { last: (a, b) => String(b.last || '').localeCompare(String(a.last || '')), orders: (a, b) => b.orders - a.orders, total: (a, b) => b.total - a.total, name: (a, b) => a.name.localeCompare(b.name, uiLocale()) };
    return r.sort(by[sort]);
  }, [rows, query, sort]);

  const stats = useMemo(() => ({
    all: rows.length,
    club: rows.filter((r) => r.source === 'club').length,
    active30: rows.filter((r) => r.last && Date.now() - Date.parse(r.last) < 30 * DAY).length,
  }), [rows]);

  const money = (n) => new Intl.NumberFormat(uiLocale(), { style: 'currency', currency: 'ILS', maximumFractionDigits: 0 }).format(n || 0);
  const date = (d) => (d ? new Date(d).toLocaleDateString(uiLocale()) : '—');

  const exportCsv = () => {
    const head = [tr("שם"), tr("טלפון"), tr("הזמנות"), tr("סה\"כ קניות"), tr("ביקור אחרון"), tr("ניקובי מועדון"), tr("הצטרף")];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [head, ...filtered.map((r) => [r.name, r.phone, r.orders, r.total.toFixed(2), r.last || '', r.loyalty ?? '', r.joined || ''])].map((l) => l.map(esc).join(','));
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `customers-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <div className="space-y-4" dir={uiDir()} data-testid="customers-manager">
      <div className="grid grid-cols-3 gap-3">
        {[[tr("לקוחות"), stats.all], [tr("חברי מועדון"), stats.club], [tr("פעילים ב-30 יום"), stats.active30]].map(([l, v]) => (
          <div key={l} className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-xs text-slate-400 font-bold">{l}</div><div className="text-2xl font-black text-slate-900">{v}</div></div>
        ))}
      </div>
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 flex-1 min-w-[200px] rounded-xl border border-slate-200 px-3 py-2">
            <Search size={16} className="text-slate-400" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tr("חיפוש לפי שם או טלפון...")} className="flex-1 text-sm outline-none" />
          </div>
          <select value={sort} onChange={(e) => setSort(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm">
            <option value="last">{tr("ביקור אחרון")}</option>
            <option value="orders">{tr("הכי הרבה הזמנות")}</option>
            <option value="total">{tr("הכי הרבה קניות")}</option>
            <option value="name">{tr("שם")}</option>
          </select>
          <button onClick={load} className="p-2 rounded-xl border border-slate-200" title={tr("רענון")}><RefreshCw size={16} /></button>
          <button onClick={exportCsv} disabled={!filtered.length} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold disabled:opacity-40"><Download size={16} /> CSV</button>
        </div>
        {loading ? <div className="flex items-center gap-2 text-slate-400 text-sm py-8 justify-center"><Loader2 size={16} className="animate-spin" /> {tr("טוען לקוחות...")}</div>
          : error ? <div className="text-sm text-rose-600 py-4">{tr("שגיאה בטעינת הלקוחות:")} {error}</div>
          : !filtered.length ? <div className="text-sm text-slate-400 py-8 text-center flex flex-col items-center gap-2"><Users size={28} /> {tr("לא נמצאו לקוחות")}</div>
          : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-xs text-slate-400 border-b border-slate-100">
                  <th className="text-start py-2 px-2">{tr("שם")}</th><th className="text-start py-2 px-2">{tr("טלפון")}</th>
                  <th className="text-start py-2 px-2">{tr("הזמנות")}</th><th className="text-start py-2 px-2">{tr("סה\"כ קניות")}</th>
                  <th className="text-start py-2 px-2">{tr("ביקור אחרון")}</th><th className="text-start py-2 px-2">{tr("ניקובי מועדון")}</th>
                </tr></thead>
                <tbody>
                  {filtered.slice(0, 500).map((r) => (
                    <tr key={r.id} className="border-b border-slate-50 hover:bg-slate-50">
                      <td className="py-2 px-2 font-bold text-slate-800">{r.name || <span className="text-slate-400 font-normal">{tr("ללא שם")}</span>}</td>
                      <td className="py-2 px-2" dir="ltr">{r.phone ? <a href={`tel:${r.phone}`} className="inline-flex items-center gap-1 text-blue-600"><Phone size={12} />{r.phone}</a> : '—'}</td>
                      <td className="py-2 px-2">{r.orders}</td>
                      <td className="py-2 px-2">{money(r.total)}</td>
                      <td className="py-2 px-2">{date(r.last)}</td>
                      <td className="py-2 px-2">{r.loyalty == null ? '—' : <span className="inline-flex items-center gap-1"><Coffee size={12} />{r.loyalty}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filtered.length > 500 ? <div className="text-xs text-slate-400 pt-2">{tr("מוצגים 500 הראשונים מתוך {0}. אפשר לייצא את כולם ל-CSV.", filtered.length)}</div> : null}
            </div>
          )}
      </div>
    </div>
  );
}

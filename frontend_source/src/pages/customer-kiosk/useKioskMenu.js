import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';

const visible = (row) => row && row.is_deleted !== true && row.is_hidden !== true && row.hide_from_kiosk !== true;

/**
 * Read-only menu loader for the customer kiosk.
 * Categories that have no visible items are dropped; items keep their stock flag (shown as "sold out").
 */
export const useKioskMenu = (businessId) => {
  const [categories, setCategories] = useState([]);
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState('loading'); // loading | ready | empty | error

  const load = useCallback(async () => {
    if (!businessId) { setStatus('empty'); return; }
    setStatus('loading');
    try {
      const [cats, menu] = await Promise.all([
        supabase.from('item_category').select('*').eq('business_id', businessId),
        supabase.from('menu_items').select('*').eq('business_id', businessId),
      ]);
      if (menu.error) throw menu.error;
      const cs = (cats.data || []).filter(visible).sort((a, b) => (a.position ?? 999) - (b.position ?? 999));
      const its = (menu.data || []).filter(visible);
      setCategories(cs);
      setItems(its);
      setStatus(its.length ? 'ready' : 'empty');
    } catch (e) {
      console.error('[kiosk] menu load failed', e);
      setStatus('error');
    }
  }, [businessId]);

  useEffect(() => { load(); }, [load]);

  const byCategory = useMemo(() => {
    const map = new Map();
    const catKey = (it) => {
      if (it.category_id && categories.some((c) => String(c.id) === String(it.category_id))) return String(it.category_id);
      const c = categories.find((x) => x.name === it.category || x.name_he === it.category);
      return c ? String(c.id) : '__other';
    };
    items.forEach((it) => {
      const k = catKey(it);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(it);
    });
    return map;
  }, [items, categories]);

  const activeCategories = useMemo(
    () => categories.filter((c) => (byCategory.get(String(c.id)) || []).length > 0),
    [categories, byCategory],
  );

  return { categories: activeCategories, items, byCategory, status, reload: load };
};

export default useKioskMenu;

import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { House, Loader2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { supabase } from '@/lib/supabase';
import { createMemoryDb } from '@/lib/menuImport/memoryDb';
import { tr, uiDir } from '@/lib/i18n/tr';
import MenuImportWizard from './MenuImportWizard';

// Businesses that must never receive an import from this screen (comma separated ids, build-time).
const BLOCKED = String(import.meta.env?.VITE_MENU_IMPORT_BLOCKED_BUSINESS_IDS || '').split(',').map((x) => x.trim()).filter(Boolean);

const Shell = ({ children, onHome, dark }) => (
  <div className={`min-h-screen font-heebo ${dark ? 'bg-[#0f172a] text-slate-100' : 'bg-[#f8fafc] text-slate-800'}`} dir={uiDir()}>
    {onHome && <button type="button" onClick={onHome} className={`m-3 p-2.5 rounded-xl border ${dark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-200'}`} aria-label={tr('חזרה')}><House size={18} /></button>}
    {children}
  </div>
);

/** Real screen: imports into the signed-in business using the existing tables. */
export default function MenuImportPage() {
  const { currentUser } = useAuth();
  const { isDarkMode } = useTheme();
  const navigate = useNavigate();
  const businessId = currentUser?.business_id || (typeof localStorage !== 'undefined' ? localStorage.getItem('businessId') : null);
  const [ctx, setCtx] = useState(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!businessId) return;
      const [c, m] = await Promise.all([
        supabase.from('item_category').select('id,name,name_he,position').eq('business_id', businessId).eq('is_deleted', false),
        supabase.from('menu_items').select('name').eq('business_id', businessId).eq('is_deleted', false),
      ]);
      if (alive) setCtx({ cats: c.data || [], names: (m.data || []).map((x) => x.name) });
    })();
    return () => { alive = false; };
  }, [businessId]);

  if (!businessId) return <Shell dark={isDarkMode} onHome={() => navigate('/mode-selection')}><p className="p-6 text-sm">{tr('לא זוהה עסק מחובר.')}</p></Shell>;
  if (!ctx) return <Shell dark={isDarkMode} onHome={() => navigate('/mode-selection')}><div className="p-10 flex justify-center"><Loader2 className="animate-spin text-orange-500" /></div></Shell>;
  return (
    <Shell dark={isDarkMode} onHome={() => navigate('/menu-editor')}>
      <MenuImportWizard db={supabase} businessId={businessId} businessName={currentUser?.business_name || ''} existingCategories={ctx.cats} existingItemNames={ctx.names} blockedBusinessIds={BLOCKED} onExit={() => navigate('/menu-editor')} />
    </Shell>
  );
}

/**
 * Sandbox: same wizard against an in-memory DB (nothing is written anywhere). Only available in builds made with
 * VITE_MENU_IMPORT_SANDBOX=1 (development / demos).
 */
// menu_items columns before migration 20261128090000 (used only by the sandbox to simulate an un-migrated DB)
const BASE_MENU_ITEM_COLUMNS = ['id', 'name', 'price', 'category', 'image_url', 'description', 'is_in_stock', 'business_id', 'category_id', 'is_deleted', 'modifiers', 'kds_station', 'production_area', 'english_name', 'cost'];

export function MenuImportSandbox() {
  const { isDarkMode } = useTheme();
  const params = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
  const db = useMemo(() => createMemoryDb({
    item_category: [{ id: 'sb-cat-1', name: 'שתייה חמה', name_he: 'שתייה חמה', business_id: 'sandbox-test-business', position: 0 }, { id: 'sb-cat-2', name: 'Bakery', name_he: 'Bakery', business_id: 'sandbox-test-business', position: 1 }],
    menu_items: [{ id: 1, name: 'Latte', business_id: 'sandbox-test-business', is_deleted: false, price: 18 }, { id: 2, name: 'אספרסו קצר', business_id: 'sandbox-test-business', is_deleted: false, price: 9 }],
  }, params.get('extra') === '0' ? { schema: { menu_items: BASE_MENU_ITEM_COLUMNS } } : undefined), []); // ?extra=0 simulates a DB without the name_ar/sku/vat_rate migration
  if (import.meta.env?.VITE_MENU_IMPORT_SANDBOX !== '1') return <Shell dark={isDarkMode}><p className="p-6 text-sm">404</p></Shell>;
  return (
    <Shell dark={isDarkMode}>
      <MenuImportWizard sandbox db={db} businessId="sandbox-test-business" businessName="Sandbox (in-memory)" initialFile={params.get('sample')} existingCategories={db.tables.item_category} existingItemNames={db.tables.menu_items.map((m) => m.name)} />
    </Shell>
  );
}

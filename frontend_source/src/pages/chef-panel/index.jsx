import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Search, ChefHat, ArrowRight, AlertTriangle, ImageOff, FileWarning } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import UnifiedHeader from '@/components/UnifiedHeader';
import ConfirmationModal from '@/components/ui/ConfirmationModal';
import { tr, uiDir } from '@/lib/i18n/tr';
import useIsPhone from '@/hooks/useIsPhone';
import TabletOnlyBlock from '@/components/common/TabletOnlyBlock';
import {
  loadChefWorkspace,
  loadDishDetails,
  saveDishBom,
  setInventoryUnitConversion,
} from '@/lib/chefPanel/api';
import DishEditor from './DishEditor';
import VisualsPanel from './VisualsPanel';

const EMPTY_DRAFT = {
  recipeId: null,
  bomVersion: 0,
  instructions: '',
  yieldPercent: 100,
  visualPromptEn: '',
  visualPrompts: null,
  source: 'manual',
  ingredients: [],
  steps: [],
  visuals: {},
};

export default function ChefPanelPage({ embedded = false }) {
  const { currentUser } = useAuth();
  const navigate = useNavigate();
  const { menuItemId: routeMenuId } = useParams();

  const businessId = currentUser?.business_id || null;
  const isPhone = useIsPhone();
  const hasLoadedRef = useRef(false);
  const loadedDishIdRef = useRef(null);

  const [loading, setLoading] = useState(true);
  const [demoMode, setDemoMode] = useState(false);
  const [menuItems, setMenuItems] = useState([]);
  const [inventoryItems, setInventoryItems] = useState([]);
  const [recipeSummaries, setRecipeSummaries] = useState({});
  const [selectedId, setSelectedId] = useState(routeMenuId ? Number(routeMenuId) : null);
  const [mobileShowEditor, setMobileShowEditor] = useState(Boolean(routeMenuId));

  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState('ALL');

  const [baseline, setBaseline] = useState(EMPTY_DRAFT);
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [loadError, setLoadError] = useState('');
  const [pendingSwitchId, setPendingSwitchId] = useState(null);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(baseline), [draft, baseline]);

  const refreshWorkspace = useCallback(async () => {
    hasLoadedRef.current = true;
    setLoading(true);
    setLoadError('');
    try {
      const ws = await loadChefWorkspace(businessId);
      setDemoMode(ws.demoMode);
      setMenuItems(ws.menuItems);
      setInventoryItems(ws.inventoryItems);
      setRecipeSummaries(ws.recipeSummaries);
      setSelectedId((prev) => {
        if (prev && ws.menuItems.some((m) => m.id === prev)) return prev;
        if (routeMenuId && ws.menuItems.some((m) => m.id === Number(routeMenuId))) return Number(routeMenuId);
        return ws.menuItems[0]?.id ?? null;
      });
    } catch (err) {
      setDemoMode(false);
      setMenuItems([]);
      setInventoryItems([]);
      setRecipeSummaries({});
      setLoadError(err?.message || tr('שגיאה בטעינת פאנל השף'));
    } finally {
      setLoading(false);
    }
  }, [businessId, routeMenuId]);

  useEffect(() => {
    if (isPhone || hasLoadedRef.current) return;
    refreshWorkspace();
  }, [isPhone, refreshWorkspace]);

  const fetchSelectedDish = useCallback(
    async (menuId, invList = inventoryItems, isDemo = demoMode) => {
      if (!menuId) {
        setBaseline(EMPTY_DRAFT);
        setDraft(EMPTY_DRAFT);
        return;
      }
      setErrorMsg('');
      loadedDishIdRef.current = menuId;
      const details = await loadDishDetails(businessId, menuId, invList, isDemo);
      setBaseline(details);
      setDraft(details);
    },
    [businessId, inventoryItems, demoMode]
  );

  useEffect(() => {
    if (isPhone || loading || !selectedId) return;
    if (loadedDishIdRef.current === selectedId) return;
    fetchSelectedDish(selectedId);
  }, [isPhone, selectedId, loading, fetchSelectedDish]);

  // Warn before browser unload when unsaved changes exist
  useEffect(() => {
    const onBeforeUnload = (e) => {
      if (!dirty) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  const categories = useMemo(() => {
    const set = new Set(menuItems.map((m) => m.category).filter(Boolean));
    return ['ALL', ...Array.from(set)];
  }, [menuItems]);

  const filteredMenu = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menuItems.filter((item) => {
      if (activeCategory !== 'ALL' && item.category !== activeCategory) return false;
      if (q && !String(item.name || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [menuItems, activeCategory, search]);

  const selectedMenuItem = useMemo(
    () => menuItems.find((m) => m.id === selectedId) || null,
    [menuItems, selectedId]
  );

  const selectDish = (id) => {
    if (id === selectedId) {
      setMobileShowEditor(true);
      return;
    }
    if (dirty) {
      setPendingSwitchId(id);
      return;
    }
    setSelectedId(id);
    setMobileShowEditor(true);
    if (!embedded) navigate(`/chef-panel/${id}`, { replace: true });
  };

  const handleSave = async () => {
    if (!selectedMenuItem) return;
    setSaving(true);
    setErrorMsg('');
    try {
      const payload = {
        instructions: draft.instructions,
        yield_percent: draft.yieldPercent,
        visual_prompt_en: draft.visualPromptEn,
        source: draft.source || 'manual',
        ingredients: (draft.ingredients || []).map((ing, idx) => ({
          id: typeof ing.id === 'number' ? ing.id : null,
          inventory_item_id: Number(ing.inventory_item_id),
          qty_base: Number(ing.qty_base ?? ing.quantity ?? 0),
          base_unit: ing.base_unit || 'g',
          yield_percent: ing.yield_percent ?? 100,
          waste_percent: ing.waste_percent ?? 0,
          is_optional: Boolean(ing.is_optional),
          sort_order: idx,
          display_name_he: ing.display_name_he || ing.name,
          prep_note: ing.prep_note || null,
        })),
        steps: (draft.steps || []).map((s, idx) => ({
          phase: s.phase || 'prep',
          step_order: s.step_order || idx + 1,
          title: s.title || '',
          instruction: s.instruction || '',
          quantity_grams: s.quantity_grams ?? null,
          duration_seconds: s.duration_seconds ?? null,
        })),
      };

      await saveDishBom({
        businessId,
        menuItemId: selectedMenuItem.id,
        payload,
        expectedBomVersion: draft.bomVersion ?? 0,
        demoMode,
      });

      loadedDishIdRef.current = null;
      await refreshWorkspace();
      await fetchSelectedDish(selectedMenuItem.id);
    } catch (err) {
      if (err?.code === 'stale_bom' || String(err?.message || '').includes('stale_bom')) {
        setErrorMsg(tr('המתכון עודכן במקום אחר — טען מחדש'));
      } else {
        setErrorMsg(err?.message || tr('שגיאה בשמירת המתכון'));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveConversion = async (invId, baseUnit, factor) => {
    await setInventoryUnitConversion({
      businessId,
      inventoryItemId: invId,
      bomBaseUnit: baseUnit,
      basePerStockUnit: factor,
      demoMode,
    });
    setInventoryItems((prev) =>
      prev.map((it) =>
        Number(it.id) === Number(invId)
          ? { ...it, bom_base_unit: baseUnit, base_per_stock_unit: factor }
          : it
      )
    );
  };

  const handleInventoryCreated = (created) => {
    setInventoryItems((prev) => [...prev, created]);
  };

  return (
    <div className="min-h-screen bg-[#F3EEE6] text-[#1C1917] font-heebo flex flex-col" dir={uiDir()}>
      {!embedded && (
        <UnifiedHeader
          title={tr('פאנל שף ומנהל')}
          subtitle={tr('עץ מוצר (BOM), כמויות בגרמים והמחשה למטבח')}
          showMusicPlayer={false}
        />
      )}

      {demoMode && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs font-bold text-amber-900 flex items-center justify-center gap-2">
          <AlertTriangle size={14} />
          <span>{tr('מצב הדגמה: המיגרציה עוד לא הוחלה')}</span>
        </div>
      )}

      {isPhone ? (
        <div className="flex-1 flex items-center justify-center">
          <TabletOnlyBlock title={tr('פאנל השף זמין רק באייפד או במחשב')} />
        </div>
      ) : (
      <>
      {loadError && !loading && (
        <div
          data-testid="chef-panel-load-error"
          role="alert"
          className="max-w-2xl mx-auto my-8 rounded-2xl bg-red-50 border border-red-200 p-6 text-center space-y-3"
        >
          <div className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-red-100 text-red-700 mx-auto">
            <AlertTriangle size={22} />
          </div>
          <h2 className="text-base font-extrabold text-red-900">{tr('שגיאה בטעינת פאנל השף')}</h2>
          <p className="text-xs text-red-700 font-medium">{loadError}</p>
          <button
            type="button"
            onClick={refreshWorkspace}
            className="min-h-touch px-5 py-2 rounded-xl bg-red-700 text-white text-sm font-bold hover:bg-red-800 transition"
          >
            {tr('נסה שוב')}
          </button>
        </div>
      )}

      {!loadError && (
      <div className="flex-1 max-w-7xl w-full mx-auto p-2 sm:p-3 grid grid-cols-1 xl:grid-cols-[300px_1fr] gap-4 items-start">
        {/* Start Pane: Dish List */}
        <aside className="hidden xl:block rounded-2xl bg-white border border-slate-200/90 shadow-facelift p-3.5 space-y-3">
          <div className="relative">
            <Search size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tr('חיפוש מנה...')}
              className="w-full min-h-touch pr-9 pl-3 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:border-[#F97316]"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`px-3 py-1 rounded-full text-xs font-bold border transition ${
                  activeCategory === cat
                    ? 'bg-[#D5E5DE] text-[#3F5C52] border-[#C9DBD3]'
                    : 'bg-white text-[#6B5344] border-[#E8D5C4] hover:bg-[#F7F1E8]'
                }`}
              >
                {cat === 'ALL' ? tr('הכל') : cat}
              </button>
            ))}
          </div>

          <div className="space-y-1.5 max-h-[68vh] overflow-y-auto">
            {loading ? (
              <div className="p-4 text-center text-xs text-slate-400">{tr('טוען מנות...')}</div>
            ) : (
              filteredMenu.map((item) => {
                const summary = recipeSummaries[item.id];
                const isSelected = item.id === selectedId;
                const noBom = !summary || summary.ingredientCount === 0;
                const noVisual = !summary?.hasKnolling;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectDish(item.id)}
                    className={`w-full min-h-touch text-right p-2.5 rounded-xl border transition flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'bg-[#F7F1E8] border-[#C26A4E]/60 shadow-xs'
                        : 'bg-white border-slate-200/80 hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-[#1C1917] truncate">{item.name}</div>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {noBom && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                            <FileWarning size={10} />
                            {tr('אין עץ מוצר')}
                          </span>
                        )}
                        {noVisual && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                            <ImageOff size={10} />
                            {tr('חסרה תמונה מפורקת')}
                          </span>
                        )}
                      </div>
                    </div>
                    <ChefHat size={16} className="text-slate-400 shrink-0" />
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* End Pane: Dish Editor */}
        <main className="block min-w-0">
          {/* Compact dish switcher for iPad / < 1280px so DishEditor & DeconstructedDishView keep full width >= 768px */}
          {!loading && menuItems.length > 0 && (
            <div className="xl:hidden mb-3 rounded-2xl bg-white border border-slate-200/90 shadow-facelift p-2.5 flex items-center gap-2 overflow-x-auto">
              <span className="text-xs font-extrabold text-slate-500 shrink-0 px-1">{tr('מנה:')}</span>
              {filteredMenu.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectDish(item.id)}
                  className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                    item.id === selectedId
                      ? 'bg-[#F7F1E8] border-[#C26A4E]/60 text-[#1C1917]'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {item.name}
                </button>
              ))}
            </div>
          )}

          <DishEditor
            businessId={businessId}
            menuItem={selectedMenuItem}
            draft={draft}
            inventoryItems={inventoryItems}
            demoMode={demoMode}
            dirty={dirty}
            saving={saving}
            errorMsg={errorMsg}
            onChangeDraft={setDraft}
            onSave={handleSave}
            onCancel={() => {
              setDraft(baseline);
              setErrorMsg('');
            }}
            onReload={() => { loadedDishIdRef.current = null; if (selectedMenuItem) fetchSelectedDish(selectedMenuItem.id); }}
            onSaveConversion={handleSaveConversion}
            onInventoryCreated={handleInventoryCreated}
            visualsSection={
              selectedMenuItem ? (
                <VisualsPanel
                  businessId={businessId}
                  menuItem={selectedMenuItem}
                  draft={draft}
                  demoMode={demoMode}
                  onVisualsUpdated={(kind, visualObj) => {
                    const updater = (prev) => ({
                      ...prev,
                      visuals: { ...(prev.visuals || {}), [kind]: visualObj },
                    });
                    setDraft(updater);
                    setBaseline(updater);
                  }}
                  onMenuPhotoUpdated={(imgUrl) => {
                    setMenuItems((prev) =>
                      prev.map((m) => (m.id === selectedMenuItem.id ? { ...m, image_url: imgUrl } : m))
                    );
                  }}
                />
              ) : null
            }
          />
        </main>
      </div>

      )}
      </>
      )}

      <ConfirmationModal
        isOpen={pendingSwitchId !== null}
        title={tr('שינויים לא שמורים')}
        message={tr('יש שינויים שלא נשמרו במנה הנוכחית. לעבור למנה אחרת ללא שמירה?')}
        confirmText={tr('עבור ללא שמירה')}
        cancelText={tr('הישאר')}
        onConfirm={() => {
          const nextId = pendingSwitchId;
          setPendingSwitchId(null);
          setSelectedId(nextId);
          setMobileShowEditor(true);
          if (!embedded && nextId) navigate(`/chef-panel/${nextId}`, { replace: true });
        }}
        onCancel={() => setPendingSwitchId(null)}
      />
    </div>
  );
}

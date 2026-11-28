import React, { useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { House, Plus, FolderPlus, Loader2, Pencil, X, FileSpreadsheet, ImageIcon } from 'lucide-react';
import ImageEditor from '@/components/menu-image-editor/ImageEditor';
import { health as menuImportHealth } from '@/lib/menuImport/aiClient';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { useMenuItems } from '../menu-ordering-interface/hooks/useMenuItems';
import ModifierModal from '../menu-ordering-interface/components/ModifierModal';
import { supabase } from '@/lib/supabase';
import EditorItemRow, { EditorAddItemRow } from './components/EditorItemRow';
import EditorCategoryRail from './components/EditorCategoryRail';
import EditorCategorySidebar from './components/EditorCategorySidebar';
import TranslationFields from '@/components/menu/TranslationFields';
import { categoryTranslationPayload } from '@/lib/menuTranslations';
import { tr, uiDir } from '@/lib/i18n/tr';

const MobileMenuEditor = () => {
  const { currentUser } = useAuth();
  const { isDarkMode } = useTheme();
  const navigate = useNavigate();

  // ===== Hook for Menu Data =====
  const {
    menuItems,
    menuLoading,
    isHydrated,
    activeCategory,
    filteredItems,
    categories,
    handleCategoryChange,
    fetchMenuItems,
    fetchCategories,
    updateMenuItemLocally
  } = useMenuItems(null, currentUser?.business_id);

  // ===== UI States =====
  const [selectedItemForMod, setSelectedItemForMod] = useState(null);
  const [showModifierModal, setShowModifierModal] = useState(false);
  const [isCreatingNewProduct, setIsCreatingNewProduct] = useState(false);

  // Category Edit States
  const [isCategoryEditMode, setIsCategoryEditMode] = useState(false);
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [editingCategory, setEditingCategory] = useState(null); // null = create, object = edit
  const [categoryName, setCategoryName] = useState('');
  const [categoryNameEn, setCategoryNameEn] = useState('');
  const [categoryNameAr, setCategoryNameAr] = useState('');
  const [isSavingCategory, setIsSavingCategory] = useState(false);

  // Per-item image editor (crop / rotate / adjust / background removal / replace / regenerate with local FLUX)
  const [imageEditItem, setImageEditItem] = useState(null);
  const [aiSvc, setAiSvc] = useState(null);
  const openImageEditor = useCallback((item) => {
    setImageEditItem(item);
    menuImportHealth().then((r) => setAiSvc(r.ok ? r.data : { imageGen: false, bgRemove: false }));
  }, []);
  const saveItemImage = useCallback(async (dataUrl) => {
    const item = imageEditItem;
    if (!item) return;
    const { error } = await supabase.from('menu_items').update({ image_url: dataUrl }).eq('id', item.id);
    if (error) { console.error('❌ [ImageEditor] save failed', error); return; }
    updateMenuItemLocally(item.id, { image_url: dataUrl });
    setImageEditItem(null);
  }, [imageEditItem, updateMenuItemLocally]);

  // Modals Caching (as required by ModifierModal)
  const [modifierOptionsCache, setModifierOptionsCache] = useState({});

  // Background Photo Enhancement State
  const [enhancingItems, setEnhancingItems] = useState({});

  // Start background studio enhancement (ComfyUI Bridge)
  const startBackgroundEnhancement = useCallback(async (itemId, originalFile) => {
    console.log('🎨 [Background Enhance] Starting for item:', itemId);
    setEnhancingItems(prev => ({ ...prev, [itemId]: 'enhancing' }));
    
    try {
      const reader = new FileReader();
      const base64 = await new Promise((resolve, reject) => {
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(originalFile);
      });

      const response = await fetch('/studio/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: 'product on clean white studio background, soft lighting, commercial photo',
          image: base64,
          provider: 'flux'
        })
      });

      if (!response.ok) throw new Error('Studio enhancement request failed');
      const data = await response.json();

      if (data.enhanced_image_url || data.image_url) {
        const publicUrl = data.enhanced_image_url || data.image_url;
        console.log('🎨 [Background Enhance] Completed! New URL:', publicUrl);
        
        await supabase
          .from('menu_items')
          .update({ image_url: publicUrl })
          .eq('id', itemId);

        updateMenuItemLocally(itemId, { image_url: publicUrl });
        setEnhancingItems(prev => ({ ...prev, [itemId]: 'done' }));
      } else {
        throw new Error('No image URL in response');
      }
    } catch (err) {
      console.error('❌ [Background Enhance] Failed:', err);
      setEnhancingItems(prev => {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      });
    }
  }, [updateMenuItemLocally]);

  // ===== Item Actions =====
  const handleEditItemClick = useCallback((item) => {
    setSelectedItemForMod(item);
    setIsCreatingNewProduct(false);
    setShowModifierModal(true);
  }, []);

  const handleAddNewProduct = useCallback((categoryId) => {
    const effectiveCatId = categoryId || activeCategory;
    const cat = categories.find(c => c.id === effectiveCatId);
    
    const blankItem = {
      id: `new-${Date.now()}`,
      name: '',
      price: 0,
      image: null,
      image_url: null,
      category: effectiveCatId,
      db_category: cat?.db_name || cat?.name || '',
      modifiers: [],
      business_id: currentUser?.business_id,
      _isNewProduct: true,
      _categoryId: effectiveCatId,
    };

    setSelectedItemForMod(blankItem);
    setIsCreatingNewProduct(true);
    setShowModifierModal(true);
  }, [categories, currentUser?.business_id, activeCategory]);

  // ===== Category Actions =====
  const handleOpenCategoryModal = useCallback((category = null) => {
    if (category) {
      setEditingCategory(category);
      setCategoryName(category.name_he || category.name || '');
      setCategoryNameEn(category.name_en || '');
      setCategoryNameAr(category.name_ar || '');
    } else {
      setEditingCategory(null);
      setCategoryName('');
      setCategoryNameEn('');
      setCategoryNameAr('');
    }
    setShowCategoryModal(true);
  }, []);

  const handleSaveCategory = useCallback(async () => {
    const trimmed = categoryName.trim();
    if (!trimmed) return;
    setIsSavingCategory(true);

    try {
      const bizId = currentUser?.business_id || localStorage.getItem('businessId');
      
      if (editingCategory) {
        // Update
        const { error } = await supabase
          .from('item_category')
          .update({
            name: trimmed,
            name_he: trimmed,
            ...categoryTranslationPayload({ name_en: categoryNameEn, name_ar: categoryNameAr }),
          })
          .eq('id', editingCategory.id);
        
        if (error) throw error;
        console.log('✅ [UpdateCategory] Category updated:', trimmed);
      } else {
        // Create
        const nextPos = categories.length > 0 ? Math.max(...categories.map(c => c.position || 0)) + 1 : 0;
        const { error } = await supabase
          .from('item_category')
          .insert({
            name: trimmed,
            name_he: trimmed,
            ...categoryTranslationPayload({ name_en: categoryNameEn, name_ar: categoryNameAr }),
            business_id: bizId,
            position: nextPos,
          });
        
        if (error) throw error;
        console.log('✅ [AddCategory] Category created:', trimmed);
      }
      
      setShowCategoryModal(false);
      setCategoryName('');
      setCategoryNameEn('');
      setCategoryNameAr('');
      setEditingCategory(null);
      fetchCategories();
    } catch (err) {
      console.error('❌ [SaveCategory] Failed:', err);
    } finally {
      setIsSavingCategory(false);
    }
  }, [categoryName, categoryNameEn, categoryNameAr, editingCategory, categories, currentUser?.business_id, fetchCategories]);

  const handleReorderCategories = useCallback(async (reorderedCategories) => {
    try {
      const updates = reorderedCategories.map((cat, index) =>
        supabase.from('item_category').update({ position: index }).eq('id', cat.id)
      );
      await Promise.all(updates);
      console.log('✅ [ReorderCategories] Updated positions for', reorderedCategories.length, 'categories');
      fetchCategories();
    } catch (err) {
      console.error('❌ [ReorderCategories] Failed:', err);
      fetchCategories();
    }
  }, [fetchCategories]);

  const handleToggleStock = useCallback(async (item, next) => {
    if (!item?.id || String(item.id).startsWith('new-')) return;
    const prev = item.is_in_stock !== false;
    updateMenuItemLocally(item.id, { is_in_stock: next });
    try {
      const { error } = await supabase
        .from('menu_items')
        .update({ is_in_stock: next })
        .eq('id', item.id);
      if (error) throw error;
    } catch (err) {
      console.error('❌ [ToggleStock] Failed:', err);
      updateMenuItemLocally(item.id, { is_in_stock: prev });
    }
  }, [updateMenuItemLocally]);


  return (
    <div className={`min-h-screen font-heebo md:flex transition-colors duration-300 ${isDarkMode ? 'bg-[#0f172a] text-slate-100' : 'bg-[#F8FAFC] text-slate-800'}`} dir={uiDir()}>

      <EditorCategorySidebar
        categories={categories}
        activeCategory={activeCategory}
        onCategoryChange={handleCategoryChange}
        isEditMode={isCategoryEditMode}
        onToggleEditMode={() => setIsCategoryEditMode(prev => !prev)}
        onEditCategory={handleOpenCategoryModal}
        onAddCategory={() => handleOpenCategoryModal(null)}
        isDarkMode={isDarkMode}
      />

      <div className="flex-1 min-w-0 flex flex-col pb-24 md:pb-8">
        <div className={`sticky top-0 z-30 backdrop-blur-md border-b ${isDarkMode ? 'bg-slate-900/80 border-slate-800' : 'bg-white/80 border-slate-100'} shadow-sm`}>
        <header className="px-3 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/mode-selection')}
              className={`p-2.5 rounded-xl border transition-all active:scale-95 flex items-center justify-center ${isDarkMode ? 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300' : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-600'}`}
            >
              <House size={18} strokeWidth={2.5} />
            </button>
            <h1 className={`text-sm font-black truncate ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>{tr("עריכת תפריט")}</h1>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/menu-import')}
              data-testid="open-menu-import"
              className={`flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold transition-all active:scale-95 border
                ${isDarkMode ? 'bg-slate-800 border-slate-600 text-slate-200 hover:bg-slate-700' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'}`}
            >
              <FileSpreadsheet size={12} />
              <span className="hidden xs:inline sm:inline">{tr("ייבוא")}</span>
            </button>
            <button
              type="button"
              onClick={() => handleAddNewProduct(activeCategory)}
              className={`hidden md:flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold transition-all active:scale-95 ${isDarkMode ? 'bg-slate-100 text-slate-900' : 'bg-slate-900 text-white'}`}
            >
              <Plus size={12} />
              <span>{tr("הוספת מנה")}</span>
            </button>
            <button
              type="button"
              onClick={() => handleOpenCategoryModal(null)}
              className={`md:hidden flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold transition-all active:scale-95 border border-dashed
                ${isDarkMode
                  ? 'bg-slate-800/50 hover:bg-slate-800 border-slate-700 text-slate-300'
                  : 'bg-white hover:bg-slate-50 border-slate-300 text-slate-600'
                }`}
            >
              <Plus size={12} />
              <span>{tr("קטגוריה")}</span>
            </button>
            <button
              type="button"
              onClick={() => setIsCategoryEditMode(prev => !prev)}
              className={`md:hidden flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold transition-all active:scale-95 border
                ${isCategoryEditMode
                  ? (isDarkMode ? 'bg-slate-100 text-slate-900 border-slate-100' : 'bg-slate-900 text-white border-slate-900')
                  : (isDarkMode
                    ? 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300'
                    : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-600')
                }`}
            >
              {isCategoryEditMode ? <X size={12} /> : <Pencil size={10} />}
              <span>{isCategoryEditMode ? tr("סיום") : tr("עריכה")}</span>
            </button>
          </div>
        </header>

        <EditorCategoryRail
          categories={categories}
          activeCategory={activeCategory}
          onCategoryChange={handleCategoryChange}
          isEditMode={isCategoryEditMode}
          onEditCategory={handleOpenCategoryModal}
          isDarkMode={isDarkMode}
        />
        </div>

        <main className="px-3 sm:px-4 py-4 md:px-6 md:py-6 flex-1">
          {menuLoading && !isHydrated ? (
            <div className="flex flex-col items-center justify-center py-20 gap-3">
              <Loader2 size={36} className="animate-spin text-slate-400" />
              <p className="text-sm opacity-60">{tr("טוען את פריטי התפריט...")}</p>
            </div>
          ) : (
            <div className="flex flex-col gap-2 max-w-3xl md:max-w-4xl">
              {filteredItems.map(item => (
                <EditorItemRow
                  key={item.id}
                  item={item}
                  onOpen={handleEditItemClick}
                  onToggleStock={handleToggleStock}
                  onEditImage={openImageEditor}
                  isDarkMode={isDarkMode}
                />
              ))}
              {!menuLoading && (
                <EditorAddItemRow
                  onClick={() => handleAddNewProduct(activeCategory)}
                  isDarkMode={isDarkMode}
                />
              )}
            </div>
          )}

          {!menuLoading && filteredItems.length === 0 && (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <div className={`p-4 rounded-3xl mb-4 ${isDarkMode ? 'bg-slate-800/40 text-slate-500' : 'bg-slate-100 text-slate-400'}`}>
                <FolderPlus size={36} />
              </div>
              <h3 className="font-bold text-base mb-1">{tr("אין פריטים בקטגוריה זו")}</h3>
              <p className="text-xs opacity-60 max-w-[240px] leading-relaxed">
                {tr("הקטגוריה הזו ריקה כרגע. לחץ על כפתור \"הוספת מנה\" כדי ליצור מנה ראשונה בקטגוריה.")}
              </p>
            </div>
          )}
        </main>
      </div>

      {/* Category Create/Edit Modal */}
      <AnimatePresence>
        {showCategoryModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4" onClick={() => setShowCategoryModal(false)}>
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              onClick={e => e.stopPropagation()}
              className={`w-full max-w-md rounded-[2rem] overflow-hidden p-6 border shadow-2xl ${isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-100'}`}
            >
              <h3 className="text-lg font-black mb-1">
                {editingCategory ? tr("עריכת קטגוריה") : tr("הוספת קטגוריה חדשה")}
              </h3>
              <p className="text-xs opacity-60 mb-5">{tr("הזן שם עבור הקטגוריה בתפריט")}</p>

              <input
                autoFocus
                type="text"
                value={categoryName}
                onChange={e => setCategoryName(e.target.value)}
                placeholder={tr("שם הקטגוריה (למשל: סלטים, קינוחים)")}
                onKeyDown={e => {
                  if (e.key === 'Enter' && categoryName.trim() && !isSavingCategory) {
                    handleSaveCategory();
                  }
                }}
                className={`w-full px-4 py-3 rounded-2xl border text-sm font-medium outline-none transition-all mb-3
                  ${isDarkMode
                    ? 'bg-slate-800 border-slate-700 focus:border-slate-400 focus:ring-2 focus:ring-slate-500/20'
                    : 'bg-slate-50 border-slate-200 focus:border-slate-400 focus:ring-2 focus:ring-slate-200'
                  }`}
              />
              <TranslationFields
                idPrefix="cat-name"
                english={categoryNameEn}
                arabic={categoryNameAr}
                onEnglish={setCategoryNameEn}
                onArabic={setCategoryNameAr}
              />

              <div className="flex gap-3 justify-end mt-5">
                <button
                  type="button"
                  onClick={() => setShowCategoryModal(false)}
                  className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${isDarkMode ? 'bg-slate-800 hover:bg-slate-700 text-slate-300' : 'bg-slate-100 hover:bg-slate-200 text-slate-600'}`}
                >
                  {tr("ביטול")}
                </button>
                <button
                  type="button"
                  disabled={!categoryName.trim() || isSavingCategory}
                  onClick={handleSaveCategory}
                  className="px-5 py-2.5 rounded-xl bg-slate-900 text-white hover:bg-slate-800 text-xs font-bold transition-all disabled:opacity-50 flex items-center gap-1.5"
                >
                  {isSavingCategory && <Loader2 size={12} className="animate-spin" />}
                  <span>{tr("שמור")}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {imageEditItem && (
        <ImageEditor
          src={imageEditItem.image_url || imageEditItem.image || ''}
          itemName={imageEditItem.name_he || imageEditItem.name || ''}
          itemMeta={{ nameEn: imageEditItem.english_name, description: imageEditItem.description, category: imageEditItem.db_category || imageEditItem.category }}
          imageGenAvailable={!!aiSvc?.imageGen}
          bgAvailable={!!aiSvc?.bgRemove}
          onClose={() => setImageEditItem(null)}
          onSave={saveItemImage}
        />
      )}

      {/* Modifier Modal - Loaded in Edit Mode directly */}
      {selectedItemForMod && (
        <ModifierModal
          isOpen={showModifierModal}
          selectedItem={isCreatingNewProduct ? selectedItemForMod : (menuItems.find(i => i.id === selectedItemForMod.id) || selectedItemForMod)}
          allowAutoAdd={false}
          businessId={currentUser?.business_id}
          initialEditMode={true}
          onClose={() => {
            setShowModifierModal(false);
            setSelectedItemForMod(null);
            setIsCreatingNewProduct(false);
          }}
          onAddItem={() => {}} // Not adding to cart since this is purely a menu editor!
          optionsCache={modifierOptionsCache}
          onCacheUpdate={setModifierOptionsCache}
          onItemUpdated={updateMenuItemLocally}
          onNewProductCreated={(newId) => {
            console.log('✅ [AddNewProduct] Product created in editor with ID:', newId);
            setIsCreatingNewProduct(false);
            fetchMenuItems();
          }}
          onStartBackgroundEnhancement={startBackgroundEnhancement}
          enhancingItems={enhancingItems}
        />
      )}
      
    </div>
  );
};

export default MobileMenuEditor;

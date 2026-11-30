import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight, Share2, MessageSquare, Image as ImageIcon, PlugZap, Megaphone, X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useConnections } from '@/lib/integrations/useConnections';
import { listHubPosts, createHubPost, approveHubPost, publishHubPost, cancelHubPost, retryHubPost } from '@/lib/social/hubPublishClient';
import IntegrationsPanel from '@/components/integrations/IntegrationsPanel';
import MediaUsagePanel from '@/components/integrations/MediaUsagePanel';
import MediaGeneratorDialog from '@/components/social/MediaGeneratorDialog';
import SocialInbox from '@/pages/social/SocialInbox';
import MediaLibraryTab from '@/pages/social/MediaLibraryTab';
import Composer from '@/pages/social/publish/Composer';
import History from '@/pages/social/publish/History';
import { tr, uiDir } from '@/lib/i18n/tr';

export default function SocialPublishing() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { currentUser } = useAuth();
  const businessId = currentUser?.business_id || '';
  const hub = useConnections(businessId);

  const rawTab = searchParams.get('tab');
  const activeTab = rawTab === 'messages' ? 'messages' : rawTab === 'media' ? 'media' : 'publish';

  const setTab = (id) => {
    const next = new URLSearchParams(searchParams);
    if (id === 'publish') next.delete('tab');
    else next.set('tab', id);
    setSearchParams(next, { replace: true });
  };

  const [posts, setPosts] = useState([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [mediaDialog, setMediaDialog] = useState({ open: false, onPick: null });

  const loadPosts = useCallback(async () => {
    if (!businessId) return;
    const r = await listHubPosts(businessId);
    if (r.ok) setPosts(r.data.posts || []);
  }, [businessId]);

  useEffect(() => {
    loadPosts();
  }, [loadPosts]);

  const openMediaGenerator = (onPick) => {
    setMediaDialog({ open: true, onPick });
  };

  const handleApprovedPublish = async (payload) => {
    setBusy(true);
    setNote(null);
    try {
      const created = await createHubPost(businessId, { ...payload, submitForApproval: true });
      if (!created.ok) {
        setNote({ tone: 'error', text: created.data?.error || tr('יצירת הפוסט נכשלה.') });
        return false;
      }
      const postId = created.data.post.id;
      const approved = await approveHubPost(businessId, postId);
      if (!approved.ok) {
        setNote({ tone: 'error', text: approved.data?.error || tr('אישור המנהל נכשל.') });
        return false;
      }
      const published = await publishHubPost(businessId, postId);
      if (!published.ok) {
        setNote({ tone: 'error', text: published.data?.error || tr('הפרסום נכשל.') });
        await loadPosts();
        return false;
      }
      setNote({
        tone: 'ok',
        text: payload.scheduledAt
          ? tr('הפוסט אושר ותוזמן בהצלחה (מצב הדמיה).')
          : tr('הפוסט אושר ופורסם בהצלחה (מצב הדמיה).'),
      });
      await loadPosts();
      return true;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div dir={uiDir()} className="min-h-screen bg-[#FAF8F5] text-slate-900 font-heebo p-4 md:p-6 overflow-x-hidden">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Light Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 pt-9 md:pt-0">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => navigate('/mode-selection')}
              aria-label={tr('חזרה למסך הבית')}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl bg-white border border-slate-200/90 text-slate-700 hover:bg-slate-50 shadow-facelift"
            >
              <ArrowRight size={20} />
            </button>
            <div className="w-11 h-11 shrink-0 rounded-2xl bg-orange-50 border border-orange-200 text-orange-600 flex items-center justify-center shadow-facelift">
              <Megaphone size={22} />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 leading-tight">{tr('ניהול סושיאל והודעות')}</h1>
              <p className="text-xs text-slate-500">
                {tr('פרסום מרובה-רשתות, תיבת הודעות מאוחדת ויצירת מדיה עם AI')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            data-testid="social-connections-drawer-btn"
            className="min-h-[44px] shrink-0 inline-flex items-center gap-2 px-4 rounded-xl bg-white border border-slate-200/90 shadow-facelift text-xs font-bold text-slate-800 hover:bg-slate-50"
          >
            <PlugZap size={16} className="text-orange-600" />
            {tr('חיבורים')}
          </button>
        </header>

        {/* Light Tabs */}
        <div className="flex flex-wrap gap-2" role="tablist" aria-label={tr('ניהול סושיאל והודעות')}>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'publish'}
            data-testid="social-tab-publish"
            onClick={() => setTab('publish')}
            className={`min-h-[44px] inline-flex items-center gap-2 px-4 rounded-full border text-sm font-bold transition-colors ${
              activeTab === 'publish'
                ? 'bg-orange-50 border-orange-300 text-orange-800 shadow-xs'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Share2 size={16} /> {tr('פרסום לרשתות')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'messages'}
            data-testid="social-tab-messages"
            onClick={() => setTab('messages')}
            className={`min-h-[44px] inline-flex items-center gap-2 px-4 rounded-full border text-sm font-bold transition-colors ${
              activeTab === 'messages'
                ? 'bg-orange-50 border-orange-300 text-orange-800 shadow-xs'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <MessageSquare size={16} /> {tr('הודעות ויתרת SMS')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'media'}
            data-testid="social-tab-media"
            onClick={() => setTab('media')}
            className={`min-h-[44px] inline-flex items-center gap-2 px-4 rounded-full border text-sm font-bold transition-colors ${
              activeTab === 'media'
                ? 'bg-orange-50 border-orange-300 text-orange-800 shadow-xs'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <ImageIcon size={16} /> {tr('ספריית מדיה')}
          </button>
        </div>

        {note ? (
          <div
            className={`rounded-xl border px-4 py-2.5 text-xs font-bold ${
              note.tone === 'error'
                ? 'bg-red-50 border-red-200 text-red-700'
                : 'bg-[#F3F7F4] border-[#C9DBD3] text-[#4F7A6A]'
            }`}
          >
            {note.text}
          </div>
        ) : null}

        {activeTab === 'messages' ? (
          <div data-testid="social-messages-panel">
            <SocialInbox onOpenMediaGenerator={openMediaGenerator} />
          </div>
        ) : activeTab === 'media' ? (
          <MediaLibraryTab
            onOpenGenerator={openMediaGenerator}
            onUseInPost={() => setTab('publish')}
          />
        ) : (
          <div className="space-y-5" data-testid="social-publish-panel">
            <Composer
              connectionsById={hub.byId}
              businessName={currentUser?.business_name || 'קפה שקד'}
              busy={busy}
              onOpenConnectDrawer={() => setDrawerOpen(true)}
              onOpenMediaGenerator={openMediaGenerator}
              onSubmitApprovedPublish={handleApprovedPublish}
            />
            <History
              posts={posts}
              onCancel={async (id) => { await cancelHubPost(businessId, id); loadPosts(); }}
              onRetry={async (id) => { await retryHubPost(businessId, id); loadPosts(); }}
            />
          </div>
        )}
      </div>

      {/* Connections Drawer (uses exact same shared IntegrationsPanel as Settings) */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-50 bg-slate-900/30 backdrop-blur-xs flex justify-end" data-testid="social-connections-drawer">
          <div className="bg-[#FAF8F5] w-full max-w-xl h-full overflow-y-auto p-5 shadow-facelift-lg border-r border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-black text-slate-900">{tr('חיבורי ערוצים וספקי מדיה')}</h2>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label={tr('סגור')}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl bg-white border border-slate-200 text-slate-600"
              >
                <X size={18} />
              </button>
            </div>
            <IntegrationsPanel compact usageSlot={<MediaUsagePanel />} />
          </div>
        </div>
      ) : null}

      <MediaGeneratorDialog
        open={mediaDialog.open}
        onClose={() => setMediaDialog({ open: false, onPick: null })}
        onSelectAsset={(asset) => {
          mediaDialog.onPick?.(asset);
          setMediaDialog({ open: false, onPick: null });
        }}
      />
    </div>
  );
}

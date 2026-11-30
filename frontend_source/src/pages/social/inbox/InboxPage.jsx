import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, AlertTriangle } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useConnections } from '@/lib/integrations/useConnections';
import {
  INBOX_CHANNEL_META,
  getSummary,
  getQuickReplies,
  getTemplates,
  getStaff,
  listConversations,
  getConversation,
  sendReply,
  setConversationStatus,
  assignConversation,
  suggestDraftReply,
} from '@/lib/social/hubClient';
import { sendLocalSms } from '@/services/smsService';
import { addMessage } from '@/db/smsDatabase';
import ConnectCard from '@/components/integrations/ConnectCard';
import ConnectFlowDialog from '@/components/integrations/ConnectFlowDialog';
import ChannelFilter from './ChannelFilter';
import ConversationList from './ConversationList';
import Thread from './Thread';
import Composer from './Composer';
import { tr, uiDir } from '@/lib/i18n/tr';

export default function InboxPage({ onOpenMediaGenerator = null }) {
  const { currentUser } = useAuth();
  const businessId = currentUser?.business_id || '';
  const hub = useConnections(businessId);

  const [channel, setChannel] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [mineOnly, setMineOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [conversations, setConversations] = useState([]);
  const [summary, setSummary] = useState({ totalUnread: 0, byChannel: {} });
  const [quickReplies, setQuickReplies] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [staff, setStaff] = useState([]);

  const [selectedId, setSelectedId] = useState(null);
  const [activeConv, setActiveConv] = useState(null);
  const [messages, setMessages] = useState([]);
  const [sending, setSending] = useState(false);
  const [banner, setBanner] = useState(null);
  const [flow, setFlow] = useState({ open: false, connector: null, payload: null, error: null });

  const loadList = useCallback(async () => {
    if (!businessId) return;
    const [listRes, sumRes, qrRes, tplRes, stRes] = await Promise.all([
      listConversations(businessId, {
        channel,
        status: statusFilter,
        assigneeId: mineOnly ? (currentUser?.id || 'dana') : 'all',
        q: search,
      }),
      getSummary(businessId),
      getQuickReplies(businessId),
      getTemplates(businessId),
      getStaff(businessId),
    ]);
    setConversations(listRes.conversations || []);
    if (sumRes.ok) setSummary(sumRes.data);
    if (qrRes.ok) setQuickReplies(qrRes.data.quickReplies || []);
    if (tplRes.ok) setTemplates(tplRes.data.templates || []);
    if (stRes.ok) setStaff(stRes.data.staff || []);
  }, [businessId, channel, statusFilter, mineOnly, search, currentUser?.id]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const openThread = async (conv) => {
    setSelectedId(conv.id);
    setBanner(null);
    const res = await getConversation(businessId, conv.id, conv.rawPhone);
    if (res.ok) {
      setActiveConv(res.conversation);
      setMessages(res.messages || []);
      setConversations((prev) => prev.map((c) => (c.id === conv.id ? { ...c, unreadCount: 0 } : c)));
    }
  };

  const handleSend = async (payload) => {
    if (!activeConv) return false;
    setSending(true);
    setBanner(null);
    try {
      if (activeConv.source === 'dexie_sms') {
        const res = await sendLocalSms({ phone: activeConv.rawPhone, message: payload.text });
        const status = res.success ? (res.dryRun ? 'dry_run' : (res.outcome || 'accepted')) : 'failed';
        await addMessage({ phone: activeConv.rawPhone, type: 'outgoing', content: payload.text, status });
        await openThread(activeConv);
        await loadList();
        return res.success;
      }
      const res = await sendReply(businessId, activeConv.id, payload);
      if (!res.ok) {
        setBanner(res.data?.error || tr('שליחת ההודעה נכשלה.'));
        return false;
      }
      setActiveConv(res.data.conversation);
      setMessages((prev) => [...prev, res.data.message]);
      await loadList();
      return true;
    } finally {
      setSending(false);
    }
  };

  const handleStatusChange = async (nextStatus) => {
    if (!activeConv) return;
    const res = await setConversationStatus(businessId, activeConv.id, nextStatus);
    if (res.ok) {
      setActiveConv(res.data.conversation);
      loadList();
    }
  };

  const handleAssign = async (assigneeId) => {
    if (!activeConv) return;
    const res = await assignConversation(businessId, activeConv.id, assigneeId);
    if (res.ok) {
      setActiveConv(res.data.conversation);
      if (res.data.systemMessage) setMessages((prev) => [...prev, res.data.systemMessage]);
      loadList();
    }
  };

  const handleSuggest = async () => {
    if (!activeConv || activeConv.source === 'dexie_sms') return null;
    const res = await suggestDraftReply(businessId, activeConv.id);
    return res.ok ? res.data.draft : null;
  };

  const selectedProviderId = INBOX_CHANNEL_META[channel]?.providerId;
  const selectedConnector = selectedProviderId ? hub.byId?.[selectedProviderId] : null;
  const isSelectedDisconnected = Boolean(
    channel !== 'all' && selectedConnector && selectedConnector.connection?.status === 'not_connected',
  );

  const handleInlineConnect = async (connector) => {
    const r = await hub.startConnect(connector.id);
    if (r.ok && r.data?.authType !== 'local') {
      setFlow({ open: true, connector, payload: r.data, error: null });
    } else if (r.ok) {
      hub.reload();
    }
  };

  return (
    <div dir={uiDir()} className="space-y-3" data-testid="unified-inbox-page">
      {banner ? (
        <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2 text-xs font-bold text-red-700 flex items-center gap-2">
          <AlertTriangle size={14} />
          <span>{banner}</span>
        </div>
      ) : null}

      {/* Mobile / tablet horizontal channel pills */}
      <div className="lg:hidden flex items-center gap-2 overflow-x-auto pb-1.5 w-full max-w-full" data-testid="mobile-channel-chips">
        {Object.values(INBOX_CHANNEL_META).map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setChannel(m.id)}
            className={`min-h-[44px] px-3.5 rounded-full border text-xs font-bold shrink-0 whitespace-nowrap inline-flex items-center ${
              channel === m.id
                ? 'bg-orange-50 border-orange-300 text-orange-800'
                : 'bg-white border-slate-200 text-slate-600'
            }`}
          >
            {tr(m.labelHe)}
          </button>
        ))}
      </div>

      {/* 3 panes >=1024px, 2 panes 768-1023px, drill-down <768px */}
      <div className="grid grid-cols-1 md:grid-cols-[300px_1fr] lg:grid-cols-[220px_320px_1fr] gap-4 min-h-[540px]">
        <aside className="hidden lg:block rounded-2xl bg-white border border-slate-200/90 shadow-facelift p-3">
          <div className="flex items-center justify-between mb-2 px-1">
            <span className="text-xs font-black text-slate-700">{tr('ערוצים')}</span>
            <button type="button" onClick={loadList} aria-label={tr('רענן')} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100">
              <RefreshCw size={13} />
            </button>
          </div>
          <ChannelFilter
            selected={channel}
            onSelect={setChannel}
            unreadByChannel={summary.byChannel}
            totalUnread={summary.totalUnread}
            connectionsById={hub.byId}
          />
        </aside>

        {/* Conversation list pane (hidden on mobile when a thread is open) */}
        <section className={`${selectedId ? 'hidden md:block' : 'block'} min-w-0`}>
          {isSelectedDisconnected ? (
            <div className="space-y-3" data-testid="inbox-inline-connect">
              <ConnectCard
                connector={selectedConnector}
                onConnect={handleInlineConnect}
                onCheck={() => hub.check(selectedConnector.id)}
                onDisconnect={() => hub.disconnect(selectedConnector.id)}
              />
            </div>
          ) : (
            <ConversationList
              conversations={conversations}
              selectedId={selectedId}
              onSelect={openThread}
              statusFilter={statusFilter}
              onStatusFilter={setStatusFilter}
              mineOnly={mineOnly}
              onToggleMine={setMineOnly}
              search={search}
              onSearch={setSearch}
            />
          )}
        </section>

        {/* Thread pane (shown on mobile only when selected) */}
        <section className={`${selectedId ? 'block' : 'hidden md:block'} min-w-0`}>
          <Thread
            conversation={activeConv}
            messages={messages}
            staff={staff}
            onBack={() => setSelectedId(null)}
            onStatusChange={handleStatusChange}
            onAssign={handleAssign}
          >
            {activeConv ? (
              <Composer
                channel={activeConv.channel}
                windowClosed={Boolean(activeConv.window && !activeConv.window.open)}
                quickReplies={quickReplies}
                templates={templates}
                sending={sending}
                onSend={handleSend}
                onSuggestDraft={activeConv.source === 'dexie_sms' ? null : handleSuggest}
                onAttachMedia={onOpenMediaGenerator ? () => new Promise((resolve) => onOpenMediaGenerator(resolve)) : null}
              />
            ) : null}
          </Thread>
        </section>
      </div>

      <ConnectFlowDialog
        open={flow.open}
        connector={flow.connector}
        flowPayload={flow.payload}
        error={flow.error}
        onClose={() => setFlow({ open: false, connector: null, payload: null, error: null })}
        onSubmitCredentials={async (vals) => {
          const r = await hub.submitCredentials(flow.connector.id, vals);
          if (r.ok) setFlow({ open: false, connector: null, payload: null, error: null });
          else setFlow((s) => ({ ...s, error: r.data?.error || tr('שגיאה') }));
        }}
        onOpenOAuthPopup={(url) => { if (url) window.open(url, 'icaffeos-hub-oauth', 'width=600,height=720'); }}
      />
    </div>
  );
}

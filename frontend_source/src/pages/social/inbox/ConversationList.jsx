import React from 'react';
import { Search, User, MessageSquare } from 'lucide-react';
import { INBOX_CHANNEL_META } from '@/lib/social/hubClient';
import { CHANNEL_ICONS } from './ChannelFilter';
import { tr, uiLocale } from '@/lib/i18n/tr';

const STATUS_FILTERS = [
  { id: 'all', label: 'הכל' },
  { id: 'open', label: 'פתוח' },
  { id: 'snoozed', label: 'מושהה' },
  { id: 'closed', label: 'סגור' },
];

function fmtTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString(uiLocale(), { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export default function ConversationList({
  conversations = [],
  selectedId = null,
  onSelect,
  statusFilter = 'all',
  onStatusFilter,
  mineOnly = false,
  onToggleMine,
  search = '',
  onSearch,
}) {
  return (
    <div className="rounded-2xl bg-white border border-slate-200/90 shadow-facelift flex flex-col h-full overflow-hidden" data-testid="inbox-conversation-list">
      <div className="p-3 border-b border-slate-100 space-y-2.5">
        <div className="relative">
          <Search size={15} className="absolute top-1/2 -translate-y-1/2 right-3 text-slate-400 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => onSearch?.(e.target.value)}
            placeholder={tr('חיפוש לפי שם, טלפון או תוכן...')}
            aria-label={tr('חיפוש שיחות')}
            data-testid="inbox-search-input"
            className="w-full min-h-[44px] pr-9 pl-3 rounded-xl border border-slate-200 bg-[#FAF8F5] text-xs focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {STATUS_FILTERS.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => onStatusFilter?.(st.id)}
              data-testid={`inbox-status-filter-${st.id}`}
              className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-bold ${
                statusFilter === st.id
                  ? 'bg-orange-50 border-orange-300 text-orange-800'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {tr(st.label)}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onToggleMine?.(!mineOnly)}
            data-testid="inbox-filter-mine"
            aria-pressed={mineOnly}
            className={`min-h-[34px] inline-flex items-center gap-1 px-2.5 rounded-lg border text-xs font-bold ${
              mineOnly
                ? 'bg-[#F3F7F4] border-[#C9DBD3] text-[#4F7A6A]'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            <User size={12} />
            {tr('שלי')}
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
        {conversations.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            {tr('לא נמצאו שיחות התואמות לסינון.')}
          </div>
        ) : (
          conversations.map((conv) => {
            const active = conv.id === selectedId;
            const unread = conv.unreadCount || 0;
            const chMeta = INBOX_CHANNEL_META[conv.channel] || { labelHe: conv.channel };
            const ChIcon = CHANNEL_ICONS[conv.channel] || MessageSquare;

            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => onSelect?.(conv)}
                data-testid={`conversation-row-${conv.id}`}
                className={`w-full text-right p-3.5 transition-colors flex flex-col gap-1.5 ${
                  active ? 'bg-orange-50/70' : 'bg-white hover:bg-slate-50/80'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`text-sm truncate ${unread > 0 ? 'font-black text-slate-900' : 'font-semibold text-slate-800'}`}>
                      {conv.contact?.displayName || tr('לקוח')}
                    </span>
                    {unread > 0 ? (
                      <span
                        data-testid={`unread-badge-${conv.id}`}
                        className="px-1.5 py-0.5 rounded-full bg-[#C26A4E] text-white text-[11px] font-black leading-none"
                      >
                        {unread}
                      </span>
                    ) : null}
                  </div>
                  <span className="text-[11px] text-slate-400 shrink-0">{fmtTime(conv.lastMessageAt)}</span>
                </div>

                <p className={`text-xs truncate ${unread > 0 ? 'font-bold text-slate-800' : 'text-slate-500'}`}>
                  {conv.lastMessagePreview || conv.contact?.phoneMasked || tr('ללא הודעות')}
                </p>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FAF8F5] border border-[#E8DFD2] text-[11px] font-bold text-[#8A7E70]">
                    <ChIcon size={11} />
                    <span>{tr(chMeta.labelHe)}</span>
                  </span>
                  {conv.assignee?.name ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F3F7F4] border border-[#C9DBD3] text-[11px] font-bold text-[#4F7A6A]">
                      <User size={10} />
                      <span>{conv.assignee.name}</span>
                    </span>
                  ) : null}
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

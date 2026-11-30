import React from 'react';
import {
  Inbox, Phone, MessageSquare, Instagram, Facebook, Video, Youtube, Star, Send as SendIcon, Mail,
} from 'lucide-react';
import { INBOX_CHANNEL_META } from '@/lib/social/hubClient';
import { tr } from '@/lib/i18n/tr';

export const CHANNEL_ICONS = {
  all: Inbox,
  sms: Phone,
  whatsapp: MessageSquare,
  messenger: MessageSquare,
  instagram_dm: Instagram,
  facebook_comment: Facebook,
  instagram_comment: Instagram,
  tiktok_comment: Video,
  youtube_comment: Youtube,
  google_review: Star,
  telegram: SendIcon,
  email: Mail,
};

export default function ChannelFilter({
  selected = 'all',
  onSelect,
  unreadByChannel = {},
  totalUnread = 0,
  connectionsById = {},
}) {
  const keys = Object.keys(INBOX_CHANNEL_META);

  return (
    <nav aria-label={tr('סינון ערוצים')} className="space-y-1" data-testid="inbox-channel-filter">
      {keys.map((chId) => {
        const meta = INBOX_CHANNEL_META[chId];
        const Icon = CHANNEL_ICONS[chId] || MessageSquare;
        const active = selected === chId;
        const unread = chId === 'all' ? totalUnread : (unreadByChannel[chId] || 0);
        const conn = meta.providerId ? connectionsById[meta.providerId]?.connection : null;
        const disconnected = Boolean(meta.providerId && conn && conn.status === 'not_connected');

        return (
          <button
            key={chId}
            type="button"
            onClick={() => onSelect?.(chId)}
            data-testid={`channel-filter-${chId}`}
            aria-pressed={active}
            className={`w-full min-h-[44px] flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition-colors ${
              active
                ? 'bg-orange-50 border-orange-300 text-orange-800'
                : 'bg-white border-slate-200/90 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <Icon size={15} className={active ? 'text-orange-600 shrink-0' : 'text-slate-500 shrink-0'} />
              <span className="whitespace-nowrap">{tr(meta.labelHe)}</span>
            </span>
            <span className="flex items-center gap-1.5 shrink-0">
              {disconnected ? (
                <span className="w-2 h-2 rounded-full bg-slate-300" title={tr('לא מחובר')} />
              ) : null}
              {unread > 0 ? (
                <span className="px-1.5 py-0.5 rounded-full bg-[#C26A4E] text-white text-[11px] font-black leading-none">
                  {unread}
                </span>
              ) : null}
            </span>
          </button>
        );
      })}
    </nav>
  );
}

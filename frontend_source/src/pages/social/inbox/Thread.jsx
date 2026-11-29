import React from 'react';
import { ArrowRight, Clock, AlertTriangle, ExternalLink, UserCheck } from 'lucide-react';
import { INBOX_CHANNEL_META, messageStatusLabel } from '@/lib/social/hubClient';
import { tr, uiDir, uiLocale } from '@/lib/i18n/tr';

const PILL_CLS = {
  draft: 'bg-slate-100 text-slate-600 border-slate-200',
  queued: 'bg-amber-50 text-amber-800 border-amber-200',
  dry_run: 'bg-[#FAF8F5] text-[#8A7E70] border-[#E8DFD2]',
  accepted: 'bg-sky-50 text-sky-700 border-sky-200',
  sent: 'bg-[#F3F7F4] text-[#4F7A6A] border-[#C9DBD3]',
  delivered: 'bg-[#F3F7F4] text-[#4F7A6A] border-[#C9DBD3]',
  read: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  failed: 'bg-red-50 text-red-700 border-red-200',
  received: 'bg-slate-50 text-slate-600 border-slate-200',
};

function fmtDay(iso) {
  try {
    return new Date(iso).toLocaleDateString(uiLocale(), { dateStyle: 'medium' });
  } catch {
    return '';
  }
}

function fmtTime(iso) {
  try {
    return new Date(iso).toLocaleTimeString(uiLocale(), { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function groupByDay(messages = []) {
  const groups = [];
  for (const m of messages) {
    const day = fmtDay(m.at || m.created_at);
    const last = groups[groups.length - 1];
    if (!last || last.day !== day) {
      groups.push({ day, items: [m] });
    } else {
      last.items.push(m);
    }
  }
  return groups;
}

export default function Thread({
  conversation,
  messages = [],
  staff = [],
  isManager = true,
  onBack,
  onStatusChange,
  onAssign,
  children,
}) {
  if (!conversation) {
    return (
      <div
        dir={uiDir()}
        className="rounded-2xl bg-white border border-slate-200/90 shadow-facelift h-full min-h-[420px] flex items-center justify-center p-8 text-center text-sm text-slate-400"
        data-testid="inbox-thread-empty"
      >
        {tr('בחרו שיחה מהרשימה כדי לצפות בהודעות ולהשיב.')}
      </div>
    );
  }

  const chMeta = INBOX_CHANNEL_META[conversation.channel] || { labelHe: conversation.channel };
  const windowClosed = Boolean(conversation.window && !conversation.window.open);
  const grouped = groupByDay(messages);

  return (
    <div
      dir={uiDir()}
      className="rounded-2xl bg-white border border-slate-200/90 shadow-facelift flex flex-col h-full min-h-[480px] overflow-hidden"
      data-testid="inbox-thread"
    >
      {/* Header */}
      <div className="p-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-[#FAF8F5]/60">
        <div className="flex items-center gap-2.5 min-w-0">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              aria-label={tr('חזרה לרשימה')}
              data-testid="inbox-thread-back"
              className="md:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700"
            >
              <ArrowRight size={18} />
            </button>
          ) : null}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="font-black text-base text-slate-900 truncate">{conversation.contact?.displayName || tr('לקוח')}</h3>
              <span className="px-2 py-0.5 rounded-md bg-white border border-[#E8DFD2] text-[11px] font-bold text-[#8A7E70]">
                {tr(chMeta.labelHe)}
              </span>
            </div>
            <p className="text-xs text-slate-500 truncate">
              {conversation.contact?.phoneMasked || conversation.contact?.handle || ''}
              {conversation.post?.caption ? ` · ${conversation.post.caption}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isManager && conversation.source !== 'dexie_sms' ? (
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <UserCheck size={14} className="text-slate-400" />
              <select
                aria-label={tr('שיוך לנציג')}
                value={conversation.assignee?.id || ''}
                onChange={(e) => onAssign?.(e.target.value || null)}
                data-testid="inbox-assign-select"
                className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-700"
              >
                <option value="">{tr('ללא שיוך')}</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </label>
          ) : null}

          {conversation.source !== 'dexie_sms' ? (
            <select
              aria-label={tr('סטטוס שיחה')}
              value={conversation.status || 'open'}
              onChange={(e) => onStatusChange?.(e.target.value)}
              data-testid="inbox-status-select"
              className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-700"
            >
              <option value="open">{tr('פתוח')}</option>
              <option value="snoozed">{tr('מושהה')}</option>
              <option value="closed">{tr('סגור')}</option>
            </select>
          ) : null}
        </div>
      </div>

      {/* 24h window banner */}
      {windowClosed ? (
        <div
          data-testid="inbox-window-closed-banner"
          className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 text-xs font-bold text-amber-900 flex items-center gap-2"
        >
          <Clock size={15} className="shrink-0" />
          <span>{tr('חלון המענה נסגר — אפשר לשלוח רק תבנית מאושרת')}</span>
        </div>
      ) : null}

      {/* TikTok honest DM limitation banner */}
      {conversation.channel === 'tiktok_comment' ? (
        <div className="px-4 py-2 bg-[#FAF8F5] border-b border-[#E8DFD2] text-xs text-[#8A7E70] flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle size={14} />
            {tr('הודעות DM בטיקטוק אינן זמינות ב-API. למענה פרטי פתחו ישירות באפליקציה.')}
          </span>
          <a
            href="https://www.tiktok.com/"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-bold text-orange-700 hover:underline shrink-0"
          >
            {tr('פתח בטיקטוק')}
            <ExternalLink size={12} />
          </a>
        </div>
      ) : null}

      {/* Messages grouped by day */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5 bg-[#FAF8F5]/40">
        {grouped.map((grp) => (
          <div key={grp.day} className="space-y-2.5">
            <div className="flex justify-center">
              <span className="px-3 py-0.5 rounded-full bg-white border border-slate-200 text-[11px] font-bold text-slate-500">
                {grp.day}
              </span>
            </div>

            {grp.items.map((msg) => {
              if (msg.direction === 'system') {
                return (
                  <div key={msg.id} className="text-center text-[11px] text-slate-500 py-1">
                    {msg.text}
                  </div>
                );
              }

              const isOut = msg.direction === 'out';
              const pillCls = PILL_CLS[msg.status] || PILL_CLS.sent;
              return (
                <div
                  key={msg.id}
                  data-testid={`message-bubble-${msg.id}`}
                  className={`flex flex-col ${isOut ? 'items-start' : 'items-end'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm shadow-xs border ${
                      isOut
                        ? 'bg-orange-50/80 border-orange-200/80 text-slate-900'
                        : 'bg-white border-slate-200/90 text-slate-900'
                    }`}
                  >
                    {msg.author ? (
                      <div className="text-[11px] font-bold text-slate-500 mb-0.5">{msg.author}</div>
                    ) : null}
                    <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                    {Array.isArray(msg.attachments) && msg.attachments.length > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {msg.attachments.map((att, idx) => (
                          <span key={idx} className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs text-slate-600">
                            {att.kind === 'video' ? tr('וידאו מצורף') : tr('תמונה מצורפת')}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400 px-1">
                    <span>{fmtTime(msg.at || msg.created_at)}</span>
                    {isOut && msg.status ? (
                      <span
                        data-testid={`message-status-${msg.id}`}
                        title={msg.providerCode || msg.provider_code || msg.status}
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${pillCls}`}
                      >
                        {messageStatusLabel(msg.status)}
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {/* Composer slot */}
      <div className="border-t border-slate-100 bg-white">{children}</div>
    </div>
  );
}

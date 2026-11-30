import React, { useState } from 'react';
import { Send, Sparkles, Paperclip, Smile, Loader2, Zap } from 'lucide-react';
import { INBOX_CHANNEL_META } from '@/lib/social/hubClient';
import { tr, uiDir } from '@/lib/i18n/tr';

const EMOJIS = ['☕', '🥐', '🎉', '🙏', '💛', '👍'];

export default function Composer({
  channel = 'whatsapp',
  windowClosed = false,
  quickReplies = [],
  templates = [],
  sending = false,
  onSend,
  onSuggestDraft,
  onAttachMedia,
}) {
  const [text, setText] = useState('');
  const [templateId, setTemplateId] = useState(templates[0]?.id || 'greeting');
  const [attachments, setAttachments] = useState([]);
  const [showEmoji, setShowEmoji] = useState(false);
  const [showQuick, setShowQuick] = useState(false);
  const [suggesting, setSuggesting] = useState(false);

  const maxChars = INBOX_CHANNEL_META[channel]?.maxChars || 2000;
  const overLimit = text.length > maxChars;
  const canSend = !sending && (windowClosed ? Boolean(templateId) : (Boolean(text.trim()) || attachments.length > 0) && !overLimit);

  const submit = async () => {
    if (!canSend) return;
    if (windowClosed) {
      const ok = await onSend?.({ templateId, confirm: true });
      if (ok !== false) setAttachments([]);
      return;
    }
    const ok = await onSend?.({ text: text.trim(), attachments, confirm: true });
    if (ok !== false) {
      setText('');
      setAttachments([]);
    }
  };

  const handleKeyDown = (e) => {
    // Send ONLY on explicit Cmd/Ctrl+Enter, never on plain Enter
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      submit();
    }
  };

  const handleSuggest = async () => {
    if (!onSuggestDraft || suggesting) return;
    setSuggesting(true);
    try {
      const draft = await onSuggestDraft();
      if (draft) setText(draft);
    } finally {
      setSuggesting(false);
    }
  };

  const handleAttach = async () => {
    if (!onAttachMedia) return;
    const asset = await onAttachMedia();
    if (asset) setAttachments((prev) => [...prev, asset]);
  };

  return (
    <div dir={uiDir()} className="p-3 space-y-2.5" data-testid="inbox-composer">
      {windowClosed ? (
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={templateId}
            onChange={(e) => setTemplateId(e.target.value)}
            aria-label={tr('בחירת תבנית מאושרת')}
            data-testid="inbox-template-select"
            className="flex-1 min-h-[44px] rounded-xl border border-slate-200 px-3 text-xs font-bold bg-[#FAF8F5]"
          >
            {templates.map((t) => (
              <option key={t.id} value={t.id}>{t.title} — {t.text}</option>
            ))}
          </select>
          <button
            type="button"
            disabled={!canSend}
            onClick={submit}
            data-testid="inbox-send-btn"
            className="min-h-[44px] inline-flex items-center gap-2 px-4 rounded-xl bg-[#F97316] text-white text-xs font-bold disabled:opacity-40"
          >
            {sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
            {tr('שלח תבנית')}
          </button>
        </div>
      ) : (
        <>
          {showQuick && quickReplies.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 pb-1">
              {quickReplies.map((qr) => (
                <button
                  key={qr.id}
                  type="button"
                  onClick={() => { setText((t) => (t ? `${t} ${qr.text}` : qr.text)); setShowQuick(false); }}
                  className="px-2.5 py-1 rounded-full bg-[#FAF8F5] border border-[#E8DFD2] text-xs text-slate-700 hover:bg-orange-50"
                >
                  {qr.text}
                </button>
              ))}
            </div>
          ) : null}

          {showEmoji ? (
            <div className="flex gap-1.5 pb-1">
              {EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => { setText((t) => `${t}${em}`); setShowEmoji(false); }}
                  className="w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-base"
                >
                  {em}
                </button>
              ))}
            </div>
          ) : null}

          {attachments.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {attachments.map((att, idx) => (
                <span key={idx} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F3F7F4] border border-[#C9DBD3] text-xs font-bold text-[#4F7A6A]">
                  {att.kind === 'video' ? tr('וידאו') : tr('תמונה')}
                  <button
                    type="button"
                    onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-slate-500 hover:text-red-600"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          <textarea
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={sending}
            placeholder={tr('כתבו תשובה... (לחיצה על שלח או Ctrl/Cmd+Enter)')}
            aria-label={tr('תוכן ההודעה')}
            data-testid="inbox-composer-input"
            className="w-full rounded-xl border border-slate-200 bg-[#FAF8F5]/60 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 resize-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowEmoji((v) => !v)}
                aria-label={tr('אימוג׳י')}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              >
                <Smile size={16} />
              </button>
              <button
                type="button"
                onClick={() => setShowQuick((v) => !v)}
                className="min-h-[44px] inline-flex items-center gap-1 px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <Zap size={14} />
                {tr('תשובות מהירות')}
              </button>
              {onAttachMedia ? (
                <button
                  type="button"
                  onClick={handleAttach}
                  data-testid="inbox-attach-media"
                  className="min-h-[44px] inline-flex items-center gap-1 px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  <Paperclip size={14} />
                  {tr('מדיה / AI')}
                </button>
              ) : null}
              {onSuggestDraft ? (
                <button
                  type="button"
                  disabled={suggesting}
                  onClick={handleSuggest}
                  data-testid="inbox-maya-suggest"
                  className="min-h-[44px] inline-flex items-center gap-1 px-3 rounded-xl border border-[#E8DFD2] bg-[#FAF8F5] text-xs font-bold text-[#8A7E70] hover:bg-orange-50"
                >
                  {suggesting ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                  {tr('הצע תשובה')}
                </button>
              ) : null}
            </div>

            <div className="flex items-center gap-3">
              <span
                data-testid="inbox-char-counter"
                className={`text-xs font-mono ${overLimit ? 'text-red-600 font-bold' : 'text-slate-400'}`}
              >
                {text.length}/{maxChars}
              </span>
              <button
                type="button"
                disabled={!canSend}
                onClick={submit}
                data-testid="inbox-send-btn"
                className="min-h-[44px] inline-flex items-center gap-2 px-4 rounded-xl bg-[#F97316] text-white text-xs font-bold hover:bg-orange-600 disabled:opacity-40"
              >
                {sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
                {tr('שלח')}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

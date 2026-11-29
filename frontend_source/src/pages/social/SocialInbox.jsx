import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Instagram, MessageCircle, MessageSquare, Phone, Send, Share2, ShieldAlert } from 'lucide-react';
import { tr, uiDir } from '@/lib/i18n/tr';
import { getContacts, getMessages, addMessage, updateMessageStatus, createOrUpdateContact, normalizePhone } from '@/db/smsDatabase';
import { CHANNELS, getInboxConnections, sendLocalSms } from '@/lib/social/socialInboxClient';
import SmsBalanceWidget from '@/components/SmsBalanceWidget';

const CHANNEL_META = {
  sms: { icon: Phone, tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  whatsapp: { icon: MessageCircle, tone: 'bg-green-50 text-green-700 border-green-200' },
  messenger: { icon: Share2, tone: 'bg-blue-50 text-blue-700 border-blue-200' },
  instagram: { icon: Instagram, tone: 'bg-pink-50 text-pink-700 border-pink-200' },
};

function formatTime(iso) {
  try {
    return new Date(iso).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function ConnectionCard({ channel, info }) {
  const meta = CHANNEL_META[channel] || CHANNEL_META.sms;
  const Icon = meta.icon;
  const connected = !!info?.connected && (info?.ready !== false);
  return (
    <div className={`rounded-2xl border p-3 ${connected ? 'bg-white border-slate-200' : 'bg-amber-50/80 border-amber-200'}`}>
      <div className="flex items-center gap-2 mb-1">
        <span className={`inline-flex items-center justify-center w-8 h-8 rounded-xl border ${meta.tone}`}>
          <Icon size={16} />
        </span>
        <div className="min-w-0">
          <div className="text-sm font-black text-slate-900">{info?.title || CHANNELS.find((c) => c.id === channel)?.labelHe}</div>
          <div className={`text-[11px] font-bold ${connected ? 'text-emerald-700' : 'text-amber-800'}`}>
            {connected ? (info?.dryRun ? tr('מחובר · מצב בדיקה (לא נשלח לספק)') : tr('מחובר')) : tr('לא מחובר')}
          </div>
        </div>
      </div>
      {!connected && Array.isArray(info?.missing) && info.missing.length ? (
        <ul className="mt-2 text-[11px] text-slate-600 space-y-0.5 list-disc ps-4">
          {info.missing.map((m) => <li key={m}>{m}</li>)}
        </ul>
      ) : null}
    </div>
  );
}

export default function SocialInbox() {
  const [channel, setChannel] = useState('all');
  const [connections, setConnections] = useState(null);
  const [contacts, setContacts] = useState([]);
  const [selectedPhone, setSelectedPhone] = useState(null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [composerError, setComposerError] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  const [newName, setNewName] = useState('');

  const loadConnections = useCallback(async () => {
    setConnections(await getInboxConnections());
  }, []);

  const loadContacts = useCallback(async () => {
    setContacts(await getContacts());
  }, []);

  const loadThread = useCallback(async (phone) => {
    if (!phone) { setMessages([]); return; }
    setMessages(await getMessages(phone));
  }, []);

  useEffect(() => { loadConnections(); loadContacts(); }, [loadConnections, loadContacts]);
  useEffect(() => { loadThread(selectedPhone); }, [selectedPhone, loadThread]);

  const visibleContacts = useMemo(() => {
    if (channel === 'all' || channel === 'sms') return contacts;
    return [];
  }, [channel, contacts]);

  const selected = contacts.find((c) => c.phone === selectedPhone) || null;
  const canComposeSms = (channel === 'all' || channel === 'sms') && selectedPhone;

  const handleSend = async (event) => {
    event?.preventDefault();
    if (!canComposeSms || !draft.trim() || sending) return;
    setSending(true);
    setComposerError('');
    const text = draft.trim();
    setDraft('');
    let messageId = null;
    try {
      messageId = await addMessage({
        phone: selectedPhone,
        type: 'outgoing',
        content: text,
        timestamp: new Date().toISOString(),
        status: 'sending',
      });
      await loadThread(selectedPhone);
      await loadContacts();
      // dryRun omitted — server stays in dry-run unless SMS_DRY_RUN=0 and body.dryRun=false.
      // Tests never flip that flag. A later approved real test would pass dryRun: false.
      const result = await sendLocalSms({ phone: selectedPhone, message: text });
      if (messageId) {
        await updateMessageStatus(messageId, result.success ? (result.dryRun ? 'dry_run' : 'sent') : 'failed');
      }
      if (!result.success) setComposerError(result.error === 'cooldown' ? tr('יש להמתין לפני שליחה נוספת לאותו מספר.') : tr('השליחה נכשלה: {0}', result.error || ''));
      await loadThread(selectedPhone);
      await loadContacts();
    } catch (err) {
      if (messageId) await updateMessageStatus(messageId, 'failed');
      setComposerError(tr('השליחה נכשלה.'));
    } finally {
      setSending(false);
    }
  };

  const startNewSms = async (event) => {
    event?.preventDefault();
    const phone = normalizePhone(newPhone);
    if (!phone) return;
    await createOrUpdateContact(phone, newName.trim() || null);
    setSelectedPhone(phone);
    setChannel('sms');
    setNewOpen(false);
    setNewPhone('');
    setNewName('');
    await loadContacts();
  };

  const showNotConnectedList = channel !== 'all' && channel !== 'sms';
  const channelInfo = connections?.[channel];

  return (
    <div className="space-y-4" data-testid="social-inbox" dir={uiDir()}>
      <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-black text-lg text-slate-900">{tr('תיבת הודעות')}</h2>
          <p className="text-sm text-slate-500">{tr('SMS, וואטסאפ, Messenger ואינסטגרם — באותו מסך')}</p>
        </div>
        <SmsBalanceWidget variant="light" label={tr('יתרת הודעות')} />
      </div>

      {connections ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <ConnectionCard channel="sms" info={connections.sms} />
          <ConnectionCard channel="whatsapp" info={connections.whatsapp} />
          <ConnectionCard channel="messenger" info={connections.messenger} />
          <ConnectionCard channel="instagram" info={connections.instagram} />
        </div>
      ) : (
        <div className="h-16 rounded-2xl bg-slate-100 animate-pulse" />
      )}

      {connections?.sms?.dryRun ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-bold text-amber-900 flex items-center gap-2">
          <ShieldAlert size={16} />
          {tr('SMS במצב בדיקה: לחיצה על «שלח» עוברת דרך הווק המקומי ולא נשלחת לספק עד שרן יאשר ניסוי אמיתי.')}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2" role="tablist" aria-label={tr('סינון ערוץ')}>
        {CHANNELS.map((c) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={channel === c.id}
            data-testid={`inbox-filter-${c.id}`}
            onClick={() => setChannel(c.id)}
            className={`px-3 py-1.5 rounded-full border text-sm font-bold ${channel === c.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
          >
            {c.labelHe}
          </button>
        ))}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden min-h-[70vh] grid lg:grid-cols-[300px_1fr]">
        <aside className="border-b lg:border-b-0 lg:border-e border-slate-200 flex flex-col bg-slate-50/60">
          <div className="p-3 border-b border-slate-200 flex items-center justify-between gap-2">
            <h3 className="font-black text-slate-900 text-sm">{tr('שיחות')}</h3>
            <button
              type="button"
              data-testid="inbox-new-sms"
              onClick={() => setNewOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold"
            >
              <MessageSquare size={14} /> {tr('שיחה חדשה')}
            </button>
          </div>
          <div className="flex-1 overflow-y-auto">
            {showNotConnectedList ? (
              <div className="p-4 text-sm text-slate-500">{tr('אין שיחות להצגה כל עוד הערוץ לא מחובר.')}</div>
            ) : visibleContacts.length ? visibleContacts.map((c) => (
              <button
                key={c.phone}
                type="button"
                onClick={() => setSelectedPhone(c.phone)}
                className={`w-full text-start px-4 py-3 border-b border-slate-100 hover:bg-white ${selectedPhone === c.phone ? 'bg-white' : ''}`}
              >
                <div className="font-bold text-slate-900 truncate">{c.name || c.phone}</div>
                <div className="text-[11px] text-slate-400" dir="ltr">{c.phone}</div>
              </button>
            )) : (
              <div className="p-4 text-sm text-slate-500">{tr('אין שיחות SMS עדיין.')}</div>
            )}
          </div>
        </aside>

        <section className="flex flex-col min-h-[50vh] bg-white">
          {canComposeSms && selected ? (
            <>
              <header className="px-4 py-3 border-b border-slate-200">
                <div className="font-black text-slate-900">{selected.name || selected.phone}</div>
                <div className="text-[11px] text-slate-400" dir="ltr">{selected.phone}</div>
              </header>
              <div className="flex-1 overflow-y-auto p-4 space-y-2 bg-[#F8FAFC]">
                {messages.map((m) => {
                  const outgoing = m.type === 'outgoing';
                  const statusLabel = m.status === 'dry_run' ? tr('בדיקה · לא נשלח') : m.status === 'failed' ? tr('נכשל') : m.status === 'sending' ? tr('שולח…') : m.status === 'sent' ? tr('נשלח') : '';
                  return (
                    <div key={m.id} className={`flex ${outgoing ? 'justify-start' : 'justify-end'}`}>
                      <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm ${outgoing ? 'bg-slate-900 text-white rounded-br-sm' : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm'}`}>
                        <div className="whitespace-pre-wrap">{m.content}</div>
                        <div className={`text-[10px] mt-1 ${outgoing ? 'text-white/70' : 'text-slate-400'}`}>
                          {formatTime(m.timestamp)} {statusLabel ? `· ${statusLabel}` : ''}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <form onSubmit={handleSend} className="p-3 border-t border-slate-200 flex items-end gap-2 bg-white">
                <textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  rows={2}
                  data-testid="inbox-sms-draft"
                  placeholder={tr('כתבו הודעה…')}
                  className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 resize-none"
                />
                <button
                  type="submit"
                  data-testid="inbox-sms-send"
                  disabled={sending || !draft.trim()}
                  className="inline-flex items-center gap-2 h-11 px-4 rounded-xl bg-slate-900 text-white font-bold disabled:opacity-40"
                >
                  <Send size={16} /> {tr('שלח')}
                </button>
              </form>
              {composerError ? <div className="px-4 pb-3 text-xs font-bold text-rose-600">{composerError}</div> : null}
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center p-8 text-center text-slate-500 text-sm">
              {channelInfo && !channelInfo.connected && channel !== 'all' && channel !== 'sms'
                ? tr('הערוץ לא מחובר. הפרטים למעלה מסבירים מה חסר.')
                : tr('בחרו שיחה או התחילו שיחה חדשה.')}
            </div>
          )}
        </section>
      </div>

      {newOpen ? (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" role="dialog">
          <form onSubmit={startNewSms} className="bg-white rounded-2xl w-full max-w-md p-5 space-y-3 border border-slate-200" dir={uiDir()}>
            <h3 className="font-black text-lg text-slate-900">{tr('שיחה חדשה ב-SMS')}</h3>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={tr('שם (רשות)')} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
            <input value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="05…" inputMode="tel" dir="ltr" data-testid="inbox-new-phone" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setNewOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 font-bold">{tr('ביטול')}</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-slate-900 text-white font-bold">{tr('פתיחה')}</button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}

import React, { useMemo, useState } from 'react';
import { KeyRound, Loader2, RefreshCw, ShieldAlert, BarChart3, PlugZap } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useConnections } from '@/lib/integrations/useConnections';
import ConnectCard from './ConnectCard';
import ConnectFlowDialog from './ConnectFlowDialog';
import { tr, uiDir } from '@/lib/i18n/tr';

const GROUPS = [
  { id: 'messaging', label: 'הודעות' },
  { id: 'publishing', label: 'פרסום' },
  { id: 'reviews', label: 'ביקורות' },
  { id: 'media', label: 'יצירת מדיה' },
];

export default function IntegrationsPanel({
  businessId: businessIdProp = null,
  filterGroup = null,
  compact = false,
  usageSlot = null,
}) {
  const { currentUser } = useAuth();
  const businessId = businessIdProp || currentUser?.business_id || '';
  const hub = useConnections(businessId);

  const [pin, setPin] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [flowState, setFlowState] = useState({ open: false, connector: null, payload: null, error: null });
  const [banner, setBanner] = useState(null);
  const [showUsage, setShowUsage] = useState(false);

  const grouped = useMemo(() => {
    const groups = filterGroup ? GROUPS.filter((g) => g.id === filterGroup) : GROUPS;
    return groups.map((g) => ({
      ...g,
      items: (hub.connections || []).filter((c) => c.group === g.id),
    })).filter((g) => g.items.length > 0);
  }, [hub.connections, filterGroup]);

  const handlePinSubmit = async (e) => {
    e.preventDefault();
    if (pin.length < 4) return;
    setBusyId('__pin__');
    setBanner(null);
    const r = await hub.unlockSession(pin);
    setBusyId(null);
    setPin('');
    if (!r.ok) {
      setBanner({ tone: 'error', text: r.data?.error || tr('קוד מנהל שגוי.') });
    }
  };

  const handleConnect = async (connector) => {
    setBusyId(connector.id);
    setBanner(null);
    const r = await hub.startConnect(connector.id);
    setBusyId(null);
    if (!r.ok) {
      setBanner({ tone: 'error', text: r.data?.error || tr('לא ניתן להתחיל חיבור.') });
      return;
    }
    if (r.data?.authType === 'local') {
      await hub.reload();
      setBanner({ tone: 'ok', text: tr('המחבר המקומי הופעל.') });
      return;
    }
    setFlowState({ open: true, connector, payload: r.data, error: null });
  };

  const handleSubmitCredentials = async (values) => {
    if (!flowState.connector) return;
    setBusyId(flowState.connector.id);
    const r = await hub.submitCredentials(flowState.connector.id, values);
    setBusyId(null);
    if (!r.ok) {
      setFlowState((s) => ({ ...s, error: r.data?.error || tr('שמירת החיבור נכשלה.') }));
      return;
    }
    setFlowState({ open: false, connector: null, payload: null, error: null });
    setBanner({ tone: 'ok', text: tr('החיבור נשמר בהצלחה.') });
  };

  const handleOpenOAuthPopup = (authUrl) => {
    if (!authUrl) return;
    const win = window.open(authUrl, 'icaffeos-hub-oauth', 'width=600,height=720');
    if (!win) {
      setFlowState((s) => ({ ...s, error: tr('הדפדפן חסם את החלון הקופץ. אפשרו חלונות קופצים ונסו שוב.') }));
    }
  };

  const handleCheck = async (connector) => {
    setBusyId(connector.id);
    const r = await hub.check(connector.id);
    setBusyId(null);
    setBanner(r.ok ? { tone: 'ok', text: tr('בדיקת החיבור הושלמה.') } : { tone: 'error', text: r.data?.error || tr('הבדיקה נכשלה.') });
  };

  const handleDisconnect = async (connector) => {
    if (typeof window !== 'undefined' && !window.confirm(tr('לנתק את החיבור "{0}"? המפתחות יימחקו מהשרת.', connector.labelHe))) {
      return;
    }
    setBusyId(connector.id);
    const r = await hub.disconnect(connector.id);
    setBusyId(null);
    setBanner(r.ok ? { tone: 'ok', text: tr('החיבור נותק.') } : { tone: 'error', text: r.data?.error || tr('הניתוק נכשל.') });
  };

  const handleSetDefault = async (connector) => {
    setBusyId(connector.id);
    const r = await hub.setDefault(connector.id);
    setBusyId(null);
    if (r.ok) setBanner({ tone: 'ok', text: tr('ברירת המחדל עודכנה.') });
  };

  return (
    <div dir={uiDir()} className="space-y-4" data-testid="integrations-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-xl bg-orange-50 border border-orange-200 text-orange-600 flex items-center justify-center">
            <PlugZap size={18} />
          </div>
          <div>
            <h3 className="text-lg font-black text-slate-900">{tr('אינטגרציות וחיבורים')}</h3>
            <p className="text-xs text-slate-500">
              {hub.mode === 'mock'
                ? tr('מצב הדמיה מקומי (Mock) — לא נשלחות הודעות או בקשות לספקים חיצוניים.')
                : tr('ניהול חיבורים מוצפנים בשרת המקומי בלבד.')}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {usageSlot ? (
            <button
              type="button"
              onClick={() => setShowUsage((v) => !v)}
              data-testid="integrations-usage-toggle"
              className={`min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-xl border text-xs font-bold ${
                showUsage ? 'bg-orange-50 border-orange-200 text-orange-700' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <BarChart3 size={14} />
              {tr('שימוש')}
            </button>
          ) : null}
          <button
            type="button"
            onClick={hub.reload}
            disabled={hub.loading}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw size={14} className={hub.loading ? 'animate-spin' : ''} />
            {tr('רענן')}
          </button>
        </div>
      </div>

      {banner ? (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs font-bold ${
            banner.tone === 'error'
              ? 'bg-red-50 border-red-200 text-red-700'
              : 'bg-[#F3F7F4] border-[#C9DBD3] text-[#4F7A6A]'
          }`}
        >
          {banner.text}
        </div>
      ) : null}

      {showUsage && usageSlot ? <div>{usageSlot}</div> : null}

      {hub.state === 'pin_required' ? (
        <div className="rounded-2xl bg-[#FAF8F5] border border-[#E8DFD2] p-4 flex flex-wrap items-center justify-between gap-3" data-testid="hub-pin-gate">
          <div className="text-sm">
            <div className="font-extrabold text-slate-900">{tr('נדרש קוד מנהל לפתיחת החיבורים')}</div>
            <div className="text-xs text-slate-500">{tr('הסשן של שער החיבורים (127.0.0.1:8796) דורש קוד מנהל.')}</div>
          </div>
          <form onSubmit={handlePinSubmit} className="flex items-center gap-2">
            <input
              type="password"
              inputMode="numeric"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
              placeholder={tr('קוד מנהל')}
              aria-label={tr('קוד מנהל')}
              dir="ltr"
              data-testid="hub-pin-input"
              className="w-36 min-h-[44px] rounded-xl border border-slate-200 px-3 text-center tracking-[0.35em] bg-white text-sm"
            />
            <button
              type="submit"
              disabled={busyId === '__pin__' || pin.length < 4}
              data-testid="hub-pin-submit"
              className="min-h-[44px] inline-flex items-center gap-1.5 px-4 rounded-xl bg-[#F97316] text-white text-xs font-bold disabled:opacity-40"
            >
              {busyId === '__pin__' ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />}
              {tr('פתח')}
            </button>
          </form>
        </div>
      ) : null}

      {hub.state === 'unavailable' ? (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 flex items-center gap-3 text-xs text-amber-900">
          <ShieldAlert size={18} className="shrink-0" />
          <span>{tr('שער החיבורים המקומי (services/social-meta) אינו זמין כרגע. ודאו שהשירות רץ ב-127.0.0.1:8796.')}</span>
        </div>
      ) : null}

      {grouped.map((g) => (
        <section key={g.id} className="space-y-3" data-testid={`integrations-group-${g.id}`}>
          <h4 className="text-sm font-black text-slate-700">{tr(g.label)}</h4>
          <div className={`grid gap-3 ${compact ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2'}`}>
            {g.items.map((c) => (
              <ConnectCard
                key={c.id}
                connector={c}
                compact={compact}
                busy={busyId === c.id}
                onConnect={handleConnect}
                onCheck={handleCheck}
                onDisconnect={handleDisconnect}
                onSetDefault={handleSetDefault}
              />
            ))}
          </div>
        </section>
      ))}

      <ConnectFlowDialog
        open={flowState.open}
        connector={flowState.connector}
        flowPayload={flowState.payload}
        busy={Boolean(flowState.connector && busyId === flowState.connector.id)}
        error={flowState.error}
        onClose={() => setFlowState({ open: false, connector: null, payload: null, error: null })}
        onSubmitCredentials={handleSubmitCredentials}
        onOpenOAuthPopup={handleOpenOAuthPopup}
      />
    </div>
  );
}

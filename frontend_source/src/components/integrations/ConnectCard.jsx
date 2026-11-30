import React, { useState } from 'react';
import {
  MessageSquare, Phone, Send as SendIcon, Mail, Share2, Instagram, Facebook, Video, Youtube,
  Star, Sparkles, Cpu, RefreshCw, Unplug, PlugZap, CheckCircle2, Info, ChevronDown, ChevronUp,
  AtSign,
} from 'lucide-react';
import ConnectionStatusBadge from './ConnectionStatusBadge';
import { tr, uiDir, uiLocale } from '@/lib/i18n/tr';

const PROVIDER_ICON = {
  sms_itnewsletter: Phone,
  whatsapp_waha: MessageSquare,
  whatsapp_cloud: MessageSquare,
  meta_messenger: MessageSquare,
  telegram: SendIcon,
  email_imap_smtp: Mail,
  email_gmail: Mail,
  email_outlook: Mail,
  meta_facebook_page: Facebook,
  meta_instagram: Instagram,
  tiktok: Video,
  x: AtSign,
  youtube: Youtube,
  google_business_profile: Star,
  media_xai: Sparkles,
  media_openai: Sparkles,
  media_google: Sparkles,
  media_local_flux: Cpu,
};

function fmtExpiry(iso) {
  if (!iso) return null;
  try {
    return new Date(iso).toLocaleDateString(uiLocale(), { dateStyle: 'short' });
  } catch {
    return null;
  }
}

export default function ConnectCard({
  connector,
  busy = false,
  compact = false,
  onConnect,
  onCheck,
  onDisconnect,
  onSetDefault,
}) {
  const [showLimits, setShowLimits] = useState(!compact);
  if (!connector) return null;

  const conn = connector.connection || { status: 'not_connected' };
  const status = conn.status || 'not_connected';
  const Icon = PROVIDER_ICON[connector.id] || Share2;
  const caps = connector.capabilities || {};
  const isConnected = status === 'connected';
  const needsReauth = status === 'reauth_required' || status === 'error';
  const isDefault = Boolean(conn.isDefault);
  const exp = fmtExpiry(conn.expiresAt);

  const capabilityChips = [];
  if (connector.group === 'media') {
    capabilityChips.push({ label: tr('תמונות'), ok: Boolean(caps.publish?.image) });
    capabilityChips.push({ label: tr('וידאו'), ok: Boolean(caps.publish?.video) });
  } else {
    if (caps.inbox !== 'none') capabilityChips.push({ label: caps.inbox === 'limited' ? tr('תיבה מוגבלת') : tr('תיבה מלאה'), ok: true });
    if (caps.dm !== undefined) capabilityChips.push({ label: caps.dm ? tr('הודעות DM') : tr('ללא DM'), ok: Boolean(caps.dm) });
    if (caps.comments) capabilityChips.push({ label: tr('תגובות'), ok: true });
    if (caps.reviews) capabilityChips.push({ label: tr('ביקורות'), ok: true });
    if (caps.publish?.image || caps.publish?.video || caps.publish?.text) {
      capabilityChips.push({ label: tr('פרסום'), ok: true });
    } else if (connector.group === 'publishing') {
      capabilityChips.push({ label: tr('פרסום דורש שדרוג'), ok: false });
    }
  }

  return (
    <div
      dir={uiDir()}
      data-testid={`connect-card-${connector.id}`}
      className="rounded-2xl bg-white border border-slate-200/90 shadow-facelift p-4 space-y-3"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#FAF8F5] border border-[#E8DFD2] text-[#8A7E70] flex items-center justify-center shrink-0">
            <Icon size={20} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-extrabold text-sm text-slate-900 truncate">{tr(connector.labelHe)}</h4>
              {isDefault ? (
                <span className="px-2 py-0.5 rounded-full bg-orange-50 border border-orange-200 text-orange-700 text-[11px] font-bold">
                  {tr('ברירת מחדל')}
                </span>
              ) : null}
            </div>
            {conn.accountName ? (
              <p className="text-xs text-slate-600 mt-0.5 truncate">{conn.accountName}</p>
            ) : (
              <p className="text-xs text-slate-400 mt-0.5">{tr('טרם חובר')}</p>
            )}
          </div>
        </div>
        <ConnectionStatusBadge status={status} />
      </div>

      {/* Capability chips */}
      {capabilityChips.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {capabilityChips.map((chip) => (
            <span
              key={chip.label}
              className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                chip.ok
                  ? 'bg-[#F3F7F4] border-[#C9DBD3] text-[#4F7A6A]'
                  : 'bg-slate-50 border-slate-200 text-slate-500'
              }`}
            >
              {chip.label}
            </span>
          ))}
          {exp ? (
            <span className="px-2 py-0.5 rounded-md text-[11px] bg-slate-50 border border-slate-200 text-slate-500">
              {tr('תוקף עד {0}', exp)}
            </span>
          ) : null}
        </div>
      ) : null}

      {/* Scopes */}
      {Array.isArray(conn.scopes) && conn.scopes.length > 0 ? (
        <div className="flex flex-wrap gap-1" dir="ltr">
          {conn.scopes.map((sc) => (
            <span key={sc} className="px-1.5 py-0.5 rounded bg-slate-50 border border-slate-200 text-[10px] font-mono text-slate-500">
              {sc}
            </span>
          ))}
        </div>
      ) : null}

      {/* Honest limits */}
      {Array.isArray(connector.limitsHe) && connector.limitsHe.length > 0 ? (
        <div className="rounded-xl bg-[#FAF8F5] border border-[#E8DFD2] p-2.5 text-xs text-slate-600">
          <button
            type="button"
            onClick={() => setShowLimits((v) => !v)}
            className="w-full flex items-center justify-between font-bold text-[#8A7E70]"
          >
            <span className="inline-flex items-center gap-1.5">
              <Info size={13} />
              {tr('מה אפשר ומה לא')}
            </span>
            {showLimits ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
          {showLimits ? (
            <ul className="mt-1.5 space-y-1 list-disc list-inside text-slate-600">
              {connector.limitsHe.map((line, i) => (
                <li key={i}>{tr(line)}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {!isConnected || needsReauth ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => onConnect?.(connector)}
            data-testid={`connect-btn-${connector.id}`}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-[#F97316] text-white text-xs font-bold hover:bg-orange-600 disabled:opacity-50"
          >
            <PlugZap size={14} />
            {needsReauth ? tr('התחבר מחדש') : tr('חבר')}
          </button>
        ) : (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => onCheck?.(connector)}
              data-testid={`check-btn-${connector.id}`}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-bold hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw size={13} />
              {tr('בדוק')}
            </button>
            {connector.group === 'media' && !isDefault && onSetDefault ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => onSetDefault?.(connector)}
                data-testid={`default-btn-${connector.id}`}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-xl border border-orange-200 bg-orange-50 text-orange-700 text-xs font-bold hover:bg-orange-100 disabled:opacity-50"
              >
                <CheckCircle2 size={13} />
                {tr('קבע כברירת מחדל')}
              </button>
            ) : null}
            <button
              type="button"
              disabled={busy}
              onClick={() => onDisconnect?.(connector)}
              data-testid={`disconnect-btn-${connector.id}`}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-xl border border-red-200 bg-white text-red-600 text-xs font-bold hover:bg-red-50 disabled:opacity-50"
            >
              <Unplug size={13} />
              {tr('נתק')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

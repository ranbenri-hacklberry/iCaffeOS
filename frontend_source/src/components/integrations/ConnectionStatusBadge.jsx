import React from 'react';
import { CheckCircle2, AlertTriangle, RefreshCw, XCircle, CircleSlash, Loader2, ShieldAlert } from 'lucide-react';
import { tr } from '@/lib/i18n/tr';

const TONES = {
  connected: {
    label: 'מחובר',
    cls: 'bg-[#F3F7F4] border-[#C9DBD3] text-[#4F7A6A]',
    Icon: CheckCircle2,
  },
  connecting: {
    label: 'מתחבר...',
    cls: 'bg-amber-50 border-amber-200 text-amber-800',
    Icon: Loader2,
  },
  not_connected: {
    label: 'לא מחובר',
    cls: 'bg-slate-50 border-slate-200 text-slate-600',
    Icon: CircleSlash,
  },
  limited: {
    label: 'מוגבל',
    cls: 'bg-amber-50 border-amber-200 text-amber-800',
    Icon: AlertTriangle,
  },
  reauth_required: {
    label: 'דורש חיבור מחדש',
    cls: 'bg-orange-50 border-orange-200 text-orange-800',
    Icon: RefreshCw,
  },
  error: {
    label: 'שגיאה',
    cls: 'bg-red-50 border-red-200 text-red-700',
    Icon: XCircle,
  },
  disabled: {
    label: 'מושבת',
    cls: 'bg-slate-100 border-slate-200 text-slate-500',
    Icon: ShieldAlert,
  },
};

export default function ConnectionStatusBadge({ status = 'not_connected', className = '' }) {
  const cfg = TONES[status] || TONES.not_connected;
  const Icon = cfg.Icon;
  return (
    <span
      data-testid={`connection-status-${status}`}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-bold ${cfg.cls} ${className}`}
    >
      <Icon size={13} className={status === 'connecting' ? 'animate-spin' : ''} />
      <span>{tr(cfg.label)}</span>
    </span>
  );
}

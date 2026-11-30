import React from 'react';
import { Facebook, Instagram, Video, Youtube, Star, AtSign, PlugZap } from 'lucide-react';
import { NETWORK_SPECS } from '@/lib/social/composerRules';
import { tr } from '@/lib/i18n/tr';

const ICONS = {
  facebook: Facebook,
  instagram: Instagram,
  tiktok: Video,
  youtube_shorts: Youtube,
  google_business_profile: Star,
  x: AtSign,
};

export default function TargetPicker({
  targets = [],
  onToggle,
  connectionsById = {},
  onOpenConnect,
  showX = false,
}) {
  const keys = Object.keys(NETWORK_SPECS).filter((k) => k !== 'x' || showX);

  return (
    <div className="space-y-2" data-testid="publish-target-picker">
      <div className="flex flex-wrap gap-2">
        {keys.map((net) => {
          const spec = NETWORK_SPECS[net];
          const Icon = ICONS[net] || Facebook;
          const active = targets.includes(net);
          const conn = connectionsById[spec.providerId]?.connection;
          const isDisconnected = Boolean(conn && conn.status === 'not_connected');

          return (
            <button
              key={net}
              type="button"
              onClick={() => onToggle?.(net)}
              data-testid={`target-toggle-${net}`}
              aria-pressed={active}
              className={`min-h-[44px] inline-flex items-center gap-2 px-3.5 rounded-xl border text-xs font-bold transition-colors ${
                active
                  ? 'bg-orange-50 border-orange-300 text-orange-800'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon size={15} className={active ? 'text-orange-600' : 'text-slate-400'} />
              <span>{tr(spec.labelHe)}</span>
              {isDisconnected ? (
                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] text-slate-500">
                  {tr('לא מחובר')}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {targets.some((net) => connectionsById[NETWORK_SPECS[net]?.providerId]?.connection?.status === 'not_connected') && onOpenConnect ? (
        <div className="rounded-xl bg-[#FAF8F5] border border-[#E8DFD2] px-3 py-2 flex items-center justify-between gap-2 text-xs text-[#8A7E70]">
          <span>{tr('חלק מהרשתות שנבחרו עדיין לא מחוברות (אפשר לבדוק/לחבר מיד).')}</span>
          <button
            type="button"
            onClick={onOpenConnect}
            className="inline-flex items-center gap-1 font-bold text-orange-700 hover:underline shrink-0"
          >
            <PlugZap size={13} /> {tr('חבר עכשיו')}
          </button>
        </div>
      ) : null}
    </div>
  );
}

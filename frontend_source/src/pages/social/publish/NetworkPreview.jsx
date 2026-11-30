import React from 'react';
import { Facebook, Instagram, Video, Youtube, Star, Lock } from 'lucide-react';
import { NETWORK_SPECS } from '@/lib/social/composerRules';
import { tr, uiDir } from '@/lib/i18n/tr';

const ICONS = {
  facebook: Facebook,
  instagram: Instagram,
  tiktok: Video,
  youtube_shorts: Youtube,
  google_business_profile: Star,
};

export default function NetworkPreview({
  targets = [],
  body = '',
  link = '',
  variants = {},
  mediaAssets = [],
  businessName = 'קפה שקד',
}) {
  if (!targets.length) {
    return (
      <div className="rounded-2xl bg-white border border-slate-200/90 shadow-facelift p-6 text-center text-xs text-slate-400">
        {tr('בחרו רשת אחת לפחות כדי לראות תצוגה מקדימה.')}
      </div>
    );
  }

  const firstMedia = mediaAssets[0] || null;

  return (
    <div dir={uiDir()} className="space-y-3" data-testid="publish-network-previews">
      <h3 className="text-xs font-black text-slate-500 uppercase tracking-wider">{tr('תצוגה מקדימה לפי רשת')}</h3>
      {targets.map((net) => {
        const spec = NETWORK_SPECS[net] || { labelHe: net };
        const Icon = ICONS[net] || Facebook;
        const variant = variants[net] || {};
        const caption = String(variant.captionOverride ?? body ?? '').trim();
        const isVertical = net === 'tiktok' || net === 'youtube_shorts';

        return (
          <div
            key={net}
            data-testid={`network-preview-${net}`}
            className="rounded-2xl bg-white border border-slate-200/90 shadow-facelift overflow-hidden"
          >
            <div className="px-3.5 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2 bg-[#FAF8F5]/70">
              <div className="flex items-center gap-2">
                <Icon size={15} className="text-orange-600" />
                <span className="text-xs font-black text-slate-800">{tr(spec.labelHe)}</span>
              </div>
              {net === 'tiktok' ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[10px] font-bold text-amber-800">
                  <Lock size={10} /> {variant.privacyLevel === 'PUBLIC_TO_EVERYONE' ? tr('ציבורי') : tr('פרטי (SELF_ONLY)')}
                </span>
              ) : null}
              {net === 'youtube_shorts' ? (
                <span className="px-2 py-0.5 rounded-full bg-red-50 border border-red-200 text-[10px] font-bold text-red-700">
                  #Shorts
                </span>
              ) : null}
            </div>

            <div className="p-3.5 space-y-2.5">
              <div className="text-xs font-bold text-slate-700">{businessName}</div>

              {firstMedia ? (
                <div className={`rounded-xl bg-[#FAF8F5] border border-slate-200 overflow-hidden flex items-center justify-center ${isVertical ? 'aspect-[9/16] max-h-56 mx-auto' : 'aspect-video max-h-48'}`}>
                  {firstMedia.kind === 'video' ? (
                    <video src={firstMedia.url} className="w-full h-full object-cover" />
                  ) : (
                    <img src={firstMedia.url} alt="preview" className="w-full h-full object-cover" />
                  )}
                </div>
              ) : null}

              {net === 'youtube_shorts' && variant.title ? (
                <div className="text-sm font-black text-slate-900">{variant.title}</div>
              ) : null}

              <p className="text-xs text-slate-800 whitespace-pre-wrap break-words leading-relaxed">
                {caption || tr('הטקסט שלך יופיע כאן...')}
              </p>

              {link ? (
                <div className="text-[11px] text-orange-700 underline truncate" dir="ltr">{link}</div>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

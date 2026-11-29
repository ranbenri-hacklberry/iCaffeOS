import React, { useCallback, useEffect, useState } from 'react';
import { Sparkles, Image as ImageIcon, Video, RefreshCw } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { listMediaAssets } from '@/lib/social/mediaHubClient';
import { tr, uiDir } from '@/lib/i18n/tr';

export default function MediaLibraryTab({ onOpenGenerator, onUseInPost }) {
  const { currentUser } = useAuth();
  const businessId = currentUser?.business_id || '';
  const [assets, setAssets] = useState([]);
  const [source, setSource] = useState('all');
  const [provider, setProvider] = useState('all');
  const [kind, setKind] = useState('all');

  const load = useCallback(async () => {
    if (!businessId) return;
    const r = await listMediaAssets(businessId, { source, provider, kind });
    if (r.ok) setAssets(r.data.assets || []);
  }, [businessId, source, provider, kind]);

  useEffect(() => { load(); }, [load]);

  return (
    <div dir={uiDir()} className="space-y-4" data-testid="social-media-library">
      <div className="rounded-2xl bg-white border border-slate-200/90 shadow-facelift p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select value={source} onChange={(e) => setSource(e.target.value)} aria-label={tr('מקור')}
            className="min-h-[40px] rounded-xl border border-slate-200 px-3 text-xs font-bold bg-[#FAF8F5]">
            <option value="all">{tr('כל המקורות')}</option>
            <option value="generated">{tr('נוצר ב-AI')}</option>
            <option value="upload">{tr('הועלה')}</option>
            <option value="menu">{tr('תפריט')}</option>
          </select>
          <select value={provider} onChange={(e) => setProvider(e.target.value)} aria-label={tr('ספק')}
            className="min-h-[40px] rounded-xl border border-slate-200 px-3 text-xs font-bold bg-[#FAF8F5]">
            <option value="all">{tr('כל הספקים')}</option>
            <option value="xai">xAI Grok</option>
            <option value="openai">OpenAI</option>
            <option value="google">Google</option>
            <option value="local_flux">FLUX מקומי</option>
          </select>
          <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label={tr('סוג')}
            className="min-h-[40px] rounded-xl border border-slate-200 px-3 text-xs font-bold bg-[#FAF8F5]">
            <option value="all">{tr('תמונות ווידאו')}</option>
            <option value="image">{tr('תמונות')}</option>
            <option value="video">{tr('וידאו')}</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={load} className="min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600 inline-flex items-center gap-1.5">
            <RefreshCw size={14} /> {tr('רענן')}
          </button>
          {onOpenGenerator ? (
            <button type="button" onClick={() => onOpenGenerator((asset) => { load(); onUseInPost?.(asset); })}
              data-testid="media-library-generate-btn"
              className="min-h-[44px] px-4 rounded-xl bg-[#F97316] text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-orange-600">
              <Sparkles size={15} /> {tr('צור עם AI')}
            </button>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {assets.map((asset) => (
          <div key={asset.id} className="rounded-2xl bg-white border border-slate-200/90 shadow-facelift overflow-hidden flex flex-col">
            <div className="aspect-square bg-[#FAF8F5] flex items-center justify-center overflow-hidden">
              {asset.kind === 'video' ? (
                <video src={asset.url} controls className="w-full h-full object-cover" />
              ) : (
                <img src={asset.url} alt={asset.prompt || 'media'} className="w-full h-full object-cover" />
              )}
            </div>
            <div className="p-3.5 space-y-2 flex-1 flex flex-col justify-between">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    {asset.kind === 'video' ? <Video size={12} /> : <ImageIcon size={12} />}
                    {asset.provider || asset.source}
                  </span>
                  {asset.model ? <span className="font-mono">{asset.model}</span> : null}
                </div>
                {asset.prompt ? <p className="text-xs text-slate-800 line-clamp-2">{asset.prompt}</p> : null}
              </div>
              {onUseInPost ? (
                <button type="button" onClick={() => onUseInPost(asset)}
                  className="w-full min-h-[40px] rounded-xl border border-orange-200 bg-orange-50 text-orange-700 text-xs font-bold hover:bg-orange-100">
                  {tr('השתמש בפוסט')}
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

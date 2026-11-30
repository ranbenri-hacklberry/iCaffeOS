import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, Save, Loader2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { getMediaUsage, updateMediaLimits } from '@/lib/social/mediaHubClient';
import { tr, uiDir } from '@/lib/i18n/tr';

export default function MediaUsagePanel({ businessId: businessIdProp = null } = {}) {
  const { currentUser } = useAuth();
  const businessId = businessIdProp || currentUser?.business_id || '';
  const [usage, setUsage] = useState(null);
  const [limits, setLimits] = useState({ dailyUsdCap: 3, monthlyUsdCap: 30, maxVideoSeconds: 10, maxImagesPerDay: 20 });
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');

  const load = useCallback(async () => {
    if (!businessId) return;
    const r = await getMediaUsage(businessId);
    if (r.ok) {
      setUsage(r.data);
      if (r.data.limits) setLimits(r.data.limits);
    }
  }, [businessId]);

  useEffect(() => { load(); }, [load]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg('');
    const r = await updateMediaLimits(businessId, limits);
    setSaving(false);
    if (r.ok) {
      setSavedMsg(tr('התקרות נשמרו.'));
      load();
    }
  };

  return (
    <div dir={uiDir()} className="rounded-2xl bg-[#FAF8F5] border border-[#E8DFD2] p-4 space-y-4" data-testid="media-usage-panel">
      <div className="flex items-center gap-2">
        <BarChart3 size={18} className="text-orange-600" />
        <h4 className="font-black text-sm text-slate-900">{tr('שימוש ותקרות יצירת מדיה (AI)')}</h4>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-xl bg-white border border-slate-200/90 p-3">
          <div className="text-xs text-slate-500">{tr('הוצאה היום')}</div>
          <div className="text-lg font-black text-slate-900 font-mono">
            ${Number(usage?.today?.usd || 0).toFixed(2)} / ${Number(limits.dailyUsdCap).toFixed(2)}
          </div>
        </div>
        <div className="rounded-xl bg-white border border-slate-200/90 p-3">
          <div className="text-xs text-slate-500">{tr('הוצאה החודש')}</div>
          <div className="text-lg font-black text-slate-900 font-mono">
            ${Number(usage?.month?.usd || 0).toFixed(2)} / ${Number(limits.monthlyUsdCap).toFixed(2)}
          </div>
        </div>
        <div className="rounded-xl bg-white border border-slate-200/90 p-3">
          <div className="text-xs text-slate-500">{tr('תמונות היום')}</div>
          <div className="text-lg font-black text-slate-900 font-mono">
            {usage?.today?.images || 0} / {limits.maxImagesPerDay}
          </div>
        </div>
      </div>

      <form onSubmit={handleSave} className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
        <label className="space-y-1 text-xs font-bold text-slate-700">
          <span>{tr('תקרה יומית ($)')}</span>
          <input
            type="number"
            step="0.5"
            min="0"
            value={limits.dailyUsdCap}
            onChange={(e) => setLimits((l) => ({ ...l, dailyUsdCap: Number(e.target.value) }))}
            className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-white px-2.5 text-sm font-mono"
          />
        </label>
        <label className="space-y-1 text-xs font-bold text-slate-700">
          <span>{tr('תקרה חודשית ($)')}</span>
          <input
            type="number"
            step="1"
            min="0"
            value={limits.monthlyUsdCap}
            onChange={(e) => setLimits((l) => ({ ...l, monthlyUsdCap: Number(e.target.value) }))}
            className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-white px-2.5 text-sm font-mono"
          />
        </label>
        <label className="space-y-1 text-xs font-bold text-slate-700">
          <span>{tr('מקס׳ שניות וידאו')}</span>
          <input
            type="number"
            min="1"
            max="30"
            value={limits.maxVideoSeconds}
            onChange={(e) => setLimits((l) => ({ ...l, maxVideoSeconds: Number(e.target.value) }))}
            className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-white px-2.5 text-sm font-mono"
          />
        </label>
        <button
          type="submit"
          disabled={saving}
          data-testid="media-limits-save"
          className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 rounded-xl bg-[#F97316] text-white text-xs font-bold hover:bg-orange-600 disabled:opacity-50"
        >
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
          {tr('שמור תקרות')}
        </button>
      </form>
      {savedMsg ? <div className="text-xs font-bold text-[#4F7A6A]">{savedMsg}</div> : null}
    </div>
  );
}

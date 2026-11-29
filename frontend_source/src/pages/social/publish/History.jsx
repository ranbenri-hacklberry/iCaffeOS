import React from 'react';
import { ExternalLink, XCircle, RotateCcw, CheckCircle2, Clock } from 'lucide-react';
import { resultLabel, NETWORK_SPECS } from '@/lib/social/composerRules';
import { tr, uiDir, uiLocale } from '@/lib/i18n/tr';

const PILL = {
  published: 'bg-[#F3F7F4] border-[#C9DBD3] text-[#4F7A6A]',
  partially_published: 'bg-amber-50 border-amber-200 text-amber-800',
  scheduled: 'bg-sky-50 border-sky-200 text-sky-700',
  approved: 'bg-orange-50 border-orange-200 text-orange-800',
  pending_approval: 'bg-amber-50 border-amber-200 text-amber-800',
  failed: 'bg-red-50 border-red-200 text-red-700',
  cancelled: 'bg-slate-100 border-slate-200 text-slate-500',
  draft: 'bg-slate-50 border-slate-200 text-slate-600',
};

function fmt(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString(uiLocale(), { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Jerusalem' });
  } catch {
    return iso;
  }
}

export default function History({ posts = [], onCancel, onRetry }) {
  return (
    <div dir={uiDir()} className="rounded-2xl bg-white border border-slate-200/90 shadow-facelift p-4 space-y-3" data-testid="publish-history">
      <h3 className="font-black text-base text-slate-900">{tr('היסטוריית פוסטים ותזמונים')}</h3>

      {posts.length === 0 ? (
        <p className="text-xs text-slate-400 py-4 text-center">{tr('עדיין לא נוצרו פוסטים.')}</p>
      ) : (
        <div className="space-y-3">
          {posts.map((post) => (
            <div key={post.id} data-testid={`history-post-${post.id}`} className="rounded-xl border border-slate-200/90 bg-[#FAF8F5]/50 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${PILL[post.status] || PILL.draft}`}>
                  {resultLabel(post.status)}
                </span>
                <span className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                  {post.scheduledAt ? <><Clock size={12} /> {fmt(post.scheduledAt)}</> : fmt(post.createdAt)}
                  {post.approvedBy ? <span className="text-[#4F7A6A] font-bold mr-2 inline-flex items-center gap-0.5"><CheckCircle2 size={11} /> {post.approvedBy}</span> : null}
                </span>
              </div>

              <p className="text-xs text-slate-800 whitespace-pre-wrap break-words">{post.body || tr('(ללא טקסט)')}</p>

              <div className="flex flex-wrap gap-1.5">
                {(post.targets || []).map((t) => (
                  <div key={t.id} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px]">
                    <span className="font-bold text-slate-700">{tr(NETWORK_SPECS[t.network]?.labelHe || t.network)}</span>
                    <span className={`px-1.5 py-0.2 rounded border text-[10px] font-bold ${PILL[t.status] || PILL.draft}`}>
                      {resultLabel(t.status)}
                    </span>
                    {t.errorCode ? <span className="text-red-600 font-mono">{t.errorCode}</span> : null}
                    {t.permalink ? (
                      <a href={t.permalink} target="_blank" rel="noreferrer" className="text-orange-600 hover:underline inline-flex items-center gap-0.5">
                        <ExternalLink size={11} />
                      </a>
                    ) : null}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-2">
                {['scheduled', 'pending_approval', 'approved'].includes(post.status) && onCancel ? (
                  <button
                    type="button"
                    onClick={() => onCancel(post.id)}
                    data-testid={`history-cancel-${post.id}`}
                    className="min-h-[36px] inline-flex items-center gap-1 px-3 rounded-lg border border-red-200 bg-white text-red-600 text-xs font-bold hover:bg-red-50"
                  >
                    <XCircle size={13} /> {tr('בטל')}
                  </button>
                ) : null}
                {['failed', 'partially_published'].includes(post.status) && onRetry ? (
                  <button
                    type="button"
                    onClick={() => onRetry(post.id)}
                    data-testid={`history-retry-${post.id}`}
                    className="min-h-[36px] inline-flex items-center gap-1 px-3 rounded-lg border border-orange-200 bg-white text-orange-700 text-xs font-bold hover:bg-orange-50"
                  >
                    <RotateCcw size={13} /> {tr('נסה שוב')}
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
EOF'
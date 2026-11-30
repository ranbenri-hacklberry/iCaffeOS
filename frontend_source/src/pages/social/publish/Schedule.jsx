import React from 'react';
import { CalendarClock, Send } from 'lucide-react';
import { tr } from '@/lib/i18n/tr';

export default function Schedule({
  scheduleMode = 'now',
  onModeChange,
  scheduledAt = '',
  onScheduledAtChange,
}) {
  return (
    <div className="rounded-xl bg-[#FAF8F5] border border-[#E8DFD2] p-3 space-y-2.5" data-testid="publish-schedule">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onModeChange?.('now')}
          data-testid="schedule-mode-now"
          className={`min-h-[40px] inline-flex items-center gap-1.5 px-3 rounded-xl border text-xs font-bold ${
            scheduleMode === 'now' ? 'bg-white border-orange-300 text-orange-800' : 'bg-transparent border-transparent text-slate-600'
          }`}
        >
          <Send size={14} /> {tr('פרסום מיד (לאחר אישור)')}
        </button>
        <button
          type="button"
          onClick={() => onModeChange?.('later')}
          data-testid="schedule-mode-later"
          className={`min-h-[40px] inline-flex items-center gap-1.5 px-3 rounded-xl border text-xs font-bold ${
            scheduleMode === 'later' ? 'bg-white border-orange-300 text-orange-800' : 'bg-transparent border-transparent text-slate-600'
          }`}
        >
          <CalendarClock size={14} /> {tr('תזמון למועד עתידי')}
        </button>
      </div>

      {scheduleMode === 'later' ? (
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="datetime-local"
            value={scheduledAt}
            onChange={(e) => onScheduledAtChange?.(e.target.value)}
            aria-label={tr('מועד פרסום')}
            data-testid="schedule-datetime-input"
            dir="ltr"
            className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-mono"
          />
          <span className="text-[11px] text-slate-500">
            {tr('אזור זמן: Asia/Jerusalem · בפייסבוק לפחות 11 דקות קדימה')}
          </span>
        </div>
      ) : null}
    </div>
  );
}

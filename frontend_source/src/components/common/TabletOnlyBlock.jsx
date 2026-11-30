import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Tablet, ArrowRight } from 'lucide-react';
import { tr, uiDir } from '@/lib/i18n/tr';

/**
 * Friendly gate rendered on phones (< 768px) for tablet/desktop-only views
 * (Chef Panel and KDS Visual Assembly Card).
 */
export default function TabletOnlyBlock({
  title,
  explanation,
  onBack,
  backLabel,
  fallbackRoute = '/mode-selection',
  testId = 'tablet-only-block',
}) {
  const navigate = useNavigate();

  const handleBack = () => {
    if (typeof onBack === 'function') {
      onBack();
      return;
    }
    if (typeof window !== 'undefined' && window.history.length > 1) {
      navigate(-1);
    } else {
      navigate(fallbackRoute, { replace: true });
    }
  };

  return (
    <div
      data-testid={testId}
      dir={uiDir()}
      className="min-h-[60vh] w-full flex items-center justify-center p-6 font-heebo"
    >
      <div className="max-w-sm w-full rounded-2xl bg-white border border-slate-200/90 shadow-facelift p-6 text-center space-y-4">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-[#F7F1E8] border border-[#E8D5C4] text-[#C26A4E] flex items-center justify-center">
          <Tablet size={28} />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-lg font-extrabold text-[#1C1917]">
            {title || tr('פאנל השף זמין רק באייפד או במחשב')}
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            {explanation || tr('תצוגת העריכה והרכבת המנה דורשת מסך רחב של אייפד או מחשב.')}
          </p>
        </div>
        <button
          type="button"
          onClick={handleBack}
          data-testid="tablet-only-back-btn"
          className="w-full min-h-touch px-5 py-2.5 rounded-xl bg-[#1C1917] text-white text-sm font-bold hover:bg-[#292524] transition inline-flex items-center justify-center gap-2"
        >
          <ArrowRight size={16} />
          <span>{backLabel || tr('חזרה')}</span>
        </button>
      </div>
    </div>
  );
}

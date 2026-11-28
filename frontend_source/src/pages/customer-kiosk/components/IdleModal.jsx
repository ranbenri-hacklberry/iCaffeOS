import React, { useEffect, useState } from 'react';

/** "Still there?" prompt; resets the session when the countdown ends. */
const IdleModal = ({ t, seconds = 15, onContinue, onReset }) => {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    const id = setInterval(() => setLeft((s) => s - 1), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => { if (left <= 0) onReset(); }, [left, onReset]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-6" data-kiosk-idle-ignore>
      <div className="w-full max-w-[460px] rounded-3xl bg-white p-8 text-center" role="alertdialog" aria-modal="true">
        <h2 className="text-[26px] font-extrabold text-slate-900">{t('stillThere')}</h2>
        <p className="mt-2 text-[17px] font-medium text-slate-500">{t('stillThereSub', { n: Math.max(left, 0) })}</p>
        <div className="mt-6 grid grid-cols-2 gap-3">
          <button type="button" onClick={onReset} className="h-14 rounded-2xl bg-slate-100 text-[16px] font-extrabold text-slate-800 active:bg-slate-200">{t('startOver')}</button>
          <button type="button" onClick={onContinue} className="h-14 rounded-2xl bg-orange-500 text-[16px] font-extrabold text-white active:bg-orange-600">{t('continue')}</button>
        </div>
      </div>
    </div>
  );
};

export default IdleModal;

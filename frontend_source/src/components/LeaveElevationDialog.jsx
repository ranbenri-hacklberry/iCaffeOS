import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { tr, uiDir } from '@/lib/i18n/tr';

/**
 * Confirmation shown before entering the POS (cashier) screen while elevated.
 * Confirm ends manager elevation on this station; cancel stays elevated.
 */
const LeaveElevationDialog = ({ isOpen, onConfirm, onCancel, busy = false }) => {
    if (!isOpen) return null;
    return (
        <div
            className="fixed inset-0 z-[10050] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
            dir={uiDir()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="leave-elevation-title"
        >
            <div className="bg-white rounded-3xl shadow-2xl p-6 max-w-md w-full">
                <div className="flex items-center gap-3 mb-3">
                    <div className="w-10 h-10 bg-amber-100 rounded-xl flex items-center justify-center">
                        <AlertTriangle size={20} className="text-amber-600" />
                    </div>
                    <h2 id="leave-elevation-title" className="text-lg font-black text-slate-900">
                        {tr('מעבר לקופה')}
                    </h2>
                </div>
                <p className="text-sm text-slate-600 font-medium leading-relaxed mb-6">
                    {tr('המעבר לקופה (מסך הקופאי) יסיר את הרשאות המנהל מעמדת זו. להמשיך?')}
                </p>
                <div className="flex gap-3">
                    <button
                        type="button"
                        onClick={onCancel}
                        disabled={busy}
                        className="flex-1 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold disabled:opacity-40"
                    >
                        {tr('ביטול')}
                    </button>
                    <button
                        type="button"
                        onClick={onConfirm}
                        disabled={busy}
                        className="flex-1 py-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold disabled:opacity-40"
                    >
                        {tr('הסר הרשאות ועבור לקופה')}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default LeaveElevationDialog;

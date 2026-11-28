import React from 'react';
import { Minus, Plus } from 'lucide-react';

const QtyStepper = ({ value, onChange, min = 1, max = 20, size = 'md', label }) => {
  const s = size === 'sm' ? 'h-10 w-10' : 'h-12 w-12';
  return (
    <div className="inline-flex items-center gap-1 rounded-2xl bg-slate-100 p-1" aria-label={label}>
      <button type="button" aria-label="-" disabled={value <= min} onClick={() => onChange(value - 1)}
        className={`${s} flex items-center justify-center rounded-xl bg-white text-slate-800 shadow-sm disabled:opacity-40`}>
        <Minus size={18} strokeWidth={2.6} />
      </button>
      <span className="min-w-[2.2rem] text-center text-lg font-extrabold tabular-nums text-slate-900">{value}</span>
      <button type="button" aria-label="+" disabled={value >= max} onClick={() => onChange(value + 1)}
        className={`${s} flex items-center justify-center rounded-xl bg-white text-slate-800 shadow-sm disabled:opacity-40`}>
        <Plus size={18} strokeWidth={2.6} />
      </button>
    </div>
  );
};

export default QtyStepper;

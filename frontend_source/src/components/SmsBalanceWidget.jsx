import React, { useState, useEffect } from 'react';
import { MessageSquare, ExternalLink } from 'lucide-react';
import { getSmsBalance } from '@/services/smsService';
import { tr, trJsx } from '@/lib/i18n/tr';

const SmsBalanceWidget = ({ variant = 'dark', label = 'יתרת הודעות', compact = false }) => {
    const [balance, setBalance] = useState(null);
    const [loading, setLoading] = useState(true);
    const light = variant === 'light';

    useEffect(() => {
        // Initial Fetch
        getSmsBalance().then(bal => {
            setBalance(bal);
            setLoading(false);
        });

        // Listen for live updates
        const handleUpdate = (e) => setBalance(e.detail);
        window.addEventListener('sms-balance-updated', handleUpdate);
        return () => window.removeEventListener('sms-balance-updated', handleUpdate);
    }, []);

    if (loading) return <div className={`h-6 w-24 rounded-full animate-pulse ${compact ? '' : 'mx-auto mb-3'} ${light ? 'bg-slate-200' : 'bg-white/5'}`} />;

    return (
        <a
            href="https://itnewsletter.itnewsletter.co.il/app/login.html"
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center gap-2 rounded-full transition-all group border shrink-0 ${compact ? 'px-2 py-1 text-[11px]' : 'px-3 py-1.5 text-sm mb-3'} ${
                light
                    ? 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    : 'bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white border-white/5 hover:border-white/20'
            }`}
        >
            <MessageSquare size={14} className={balance < 50 ? "text-red-400" : (light ? "text-emerald-600" : "text-emerald-400")} />
            <span className="font-medium">{trJsx("יתרת הודעות: {0}", <span className={balance < 50 ? "text-red-500 font-bold" : (light ? "text-emerald-700 font-bold" : "text-emerald-400 font-bold")}>{balance !== null ? balance : '---'}</span>)}</span>
            <ExternalLink size={12} className="opacity-50 group-hover:opacity-100 transition-opacity" />
        </a>
    );
};

export default SmsBalanceWidget;

import React, { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export const STATION_TONES = {
    pos: {
        fallback: 'linear-gradient(160deg, #F6EDE4 0%, #E8D5C4 100%)',
        footer: 'bg-[#FBF7F3]',
        iconBg: 'bg-[#F3E0D0]',
        iconFg: 'text-[#B67A52]',
        chip: 'bg-white text-[#6B5344] border-[#E8D5C4]',
    },
    kds: {
        fallback: 'linear-gradient(160deg, #E7F0EC 0%, #C9DBD3 100%)',
        footer: 'bg-[#F5F9F7]',
        iconBg: 'bg-[#D5E5DE]',
        iconFg: 'text-[#4F7A6A]',
        chip: 'bg-white text-[#3F5C52] border-[#C9DBD3]',
    },
    music: {
        fallback: 'linear-gradient(160deg, #EEEAF4 0%, #D9D3E6 100%)',
        footer: 'bg-[#F7F5FA]',
        iconBg: 'bg-[#E3DDEC]',
        iconFg: 'text-[#6E6488]',
        chip: 'bg-white text-[#4F4860] border-[#D9D3E6]',
    },
    cockpit: {
        fallback: 'linear-gradient(160deg, #F3EFE6 0%, #E4D9C6 100%)',
        footer: 'bg-[#FBF9F4]',
        iconBg: 'bg-[#EDE4D2]',
        iconFg: 'text-[#9A7B4F]',
        chip: 'bg-white text-[#5C4E38] border-[#E4D9C6]',
    },
};



/** Physical iPad chassis around a live miniature or fallback image. */
export const IpadDeviceFrame = ({ children, className = '', compact = false }) => {
    return (
        <div
            className={`relative flex items-center justify-center ${className}`}
            data-testid="ipad-device-frame"
        >
            <div
                className={`relative bg-gradient-to-br from-[#3A3A3C] via-[#1C1C1E] to-[#0B0B0D] shadow-[0_12px_28px_rgba(15,23,42,0.28),0_2px_0_rgba(255,255,255,0.12)_inset] ${
                    compact ? 'rounded-[1.15rem] p-[7px]' : 'rounded-[1.85rem] p-[10px] sm:p-[12px]'
                }`}
                style={{
                    boxShadow: compact
                        ? '0 8px 18px rgba(15,23,42,.22), inset 0 0 0 1px rgba(255,255,255,.16)'
                        : '0 16px 36px rgba(15,23,42,.28), inset 0 0 0 1px rgba(255,255,255,.18)',
                }}
            >
                {/* camera */}
                <div className={`absolute left-1/2 -translate-x-1/2 z-10 rounded-full bg-[#0A0A0A] shadow-inner ${compact ? 'top-[3px] w-1 h-1' : 'top-[5px] w-1.5 h-1.5 sm:w-2 sm:h-2'}`} />
                <div
                    className={`relative overflow-hidden bg-white ${compact ? 'rounded-[0.8rem]' : 'rounded-[1.25rem] sm:rounded-[1.35rem]'}`}
                    style={{ aspectRatio: '4 / 3' }}
                >
                    {children}
                </div>
                {/* home indicator */}
                <div className={`mx-auto rounded-full bg-white/25 ${compact ? 'mt-[4px] mb-[1px] h-[2px] w-8' : 'mt-[6px] mb-[1px] h-[3px] w-12 sm:w-16'}`} />
            </div>
        </div>
    );
};

const PREVIEW_LOAD_TIMEOUT_MS = 8000;

const LiveScreenMiniature = ({ src, title = '', onReady, onFallback, visible = true }) => {
    const hostRef = useRef(null);
    const iframeRef = useRef(null);
    const [scale, setScale] = useState(0.2);
    const vw = 1024;
    const vh = 768;

    useEffect(() => {
        const el = hostRef.current;
        if (!el || typeof ResizeObserver === 'undefined') return undefined;
        const update = () => {
            const w = el.clientWidth || 1;
            const h = el.clientHeight || 1;
            setScale(Math.max(0.05, Math.min(w / vw, h / vh)));
        };
        update();
        const ro = new ResizeObserver(update);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    const handleLoad = () => {
        try {
            const href = iframeRef.current?.contentWindow?.location?.href || '';
            if (/\/login(?:[/?#]|$)/.test(href)) {
                onFallback?.();
                return;
            }
        } catch {
            // Same-origin is expected; a cross-origin wall still counts as a painted frame.
        }
        onReady?.();
    };

    if (!src) return null;
    return (
        <div
            ref={hostRef}
            className="absolute inset-0 overflow-hidden pointer-events-none"
            aria-hidden="true"
            dir="ltr"
            data-testid="live-screen-miniature"
            data-live-state={visible ? 'ready' : 'pending'}
            style={{ direction: 'ltr', opacity: visible ? 1 : 0, zIndex: visible ? 1 : 0, backgroundColor: '#ffffff' }}
        >
            <iframe
                ref={iframeRef}
                src={src}
                title={title}
                tabIndex={-1}
                loading="eager"
                onLoad={handleLoad}
                onError={() => onFallback?.()}
                className="border-0 bg-white"
                style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: vw,
                    height: vh,
                    transform: `scale(${scale})`,
                    transformOrigin: 'top left',
                    backgroundColor: '#ffffff',
                }}
            />
        </div>
    );
};

const StationPreviewLayers = ({ imageUrl, previewSrc, title }) => {
    const [liveState, setLiveState] = useState(previewSrc ? 'loading' : 'fallback');

    useEffect(() => {
        if (!previewSrc) {
            setLiveState('fallback');
            return undefined;
        }
        setLiveState('loading');
        const timer = setTimeout(() => {
            setLiveState((current) => (current === 'ready' ? current : 'fallback'));
        }, PREVIEW_LOAD_TIMEOUT_MS);
        return () => clearTimeout(timer);
    }, [previewSrc]);

    const showFallback = liveState !== 'ready';
    return (
        <>
            {showFallback ? <PreviewImage src={imageUrl} alt={title} /> : null}
            <LiveScreenMiniature
                src={previewSrc}
                title={title}
                visible={liveState === 'ready'}
                onReady={() => setLiveState('ready')}
                onFallback={() => setLiveState('fallback')}
            />
        </>
    );
};

const PreviewImage = ({ src, alt = '' }) => {
    const [failed, setFailed] = useState(false);
    if (!src || failed) return null;
    return (
        <img
            src={src}
            alt={alt}
            className="absolute inset-0 w-full h-full object-cover object-top"
            onError={() => setFailed(true)}
        />
    );
};

const HomeStationTile = ({
    title,
    subtitle,
    icon: Icon,
    stats,
    onClick,
    onMouseEnter,
    onFocus,
    imageUrl,
    previewSrc,
    tone = 'pos',
    delay = 0,
    dir = 'rtl',
    layout = 'desktop',
}) => {
    const palette = STATION_TONES[tone] || STATION_TONES.pos;
    const Chevron = dir === 'rtl' ? ChevronLeft : ChevronRight;

    if (layout === 'mobile') {
        return (
            <motion.button
                type="button"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.3, delay }}
                whileTap={{ scale: 0.98 }}
                onClick={onClick}
                onMouseEnter={onMouseEnter}
                onFocus={onFocus}
                className="w-full min-w-0 flex items-stretch gap-3 p-2 rounded-2xl bg-white border border-slate-200/90
                    shadow-[0_1px_2px_rgba(15,23,42,.05)] text-start overflow-hidden"
            >
                <div className="relative w-[42%] max-w-[160px] shrink-0">
                    <IpadDeviceFrame compact>
                        <div className="absolute inset-0" style={{ background: palette.fallback }}>
                            <StationPreviewLayers imageUrl={imageUrl} previewSrc={previewSrc} title={title} />
                        </div>
                    </IpadDeviceFrame>
                </div>
                <div className="flex-1 min-w-0 py-1 flex flex-col justify-center" dir={dir}>
                    <div className="flex items-center gap-2">
                        {Icon ? (
                            <span className={`shrink-0 w-8 h-8 rounded-lg ${palette.iconBg} ${palette.iconFg} flex items-center justify-center`}>
                                <Icon className="w-4 h-4" strokeWidth={2.25} />
                            </span>
                        ) : null}
                        <h2 className="text-[1.15rem] font-extrabold text-slate-900 leading-tight truncate">{title}</h2>
                    </div>
                    {subtitle ? (
                        <p className="text-[13px] font-medium text-slate-600 mt-0.5 truncate">{subtitle}</p>
                    ) : null}
                    {stats ? (
                        <span className={`mt-1.5 self-start px-2.5 py-0.5 rounded-full border text-[11px] font-bold inline-flex items-center gap-1.5 ${palette.chip}`}>
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            {stats}
                        </span>
                    ) : null}
                </div>
                <Chevron className="w-5 h-5 text-slate-400 shrink-0 self-center" strokeWidth={2.25} />
            </motion.button>
        );
    }

    return (
        <motion.div
            role="button"
            tabIndex={0}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.35, delay }}
            whileTap={{ scale: 0.98 }}
            onClick={onClick}
            onMouseEnter={onMouseEnter}
            onFocus={onFocus}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick?.(e); } }}
            className="relative w-full overflow-hidden rounded-[1.75rem] text-start flex flex-col cursor-pointer
                border border-slate-200/80 bg-white
                shadow-[0_1px_2px_rgba(15,23,42,.05),0_10px_28px_rgba(15,23,42,.06)]"
        >
            <div
                className="relative px-5 sm:px-8 pt-5 sm:pt-7 pb-2 flex items-center justify-center"
                style={{ background: 'linear-gradient(180deg, #F4F1EC 0%, #E8E4DC 100%)' }}
                data-testid={`home-tile-preview-${tone}`}
            >
                <IpadDeviceFrame className="w-full max-w-[340px]">
                    <div className="absolute inset-0" style={{ background: palette.fallback }}>
                        <StationPreviewLayers imageUrl={imageUrl} previewSrc={previewSrc} title={title} />
                    </div>
                </IpadDeviceFrame>
            </div>
            <div className={`relative z-10 ${palette.footer} px-5 py-3.5 border-t border-slate-200/70 flex items-start justify-between gap-3`} dir={dir}>
                <div className="min-w-0 flex items-start gap-3">
                    {Icon ? (
                        <div className={`p-2.5 ${palette.iconBg} ${palette.iconFg} rounded-2xl shrink-0`}>
                            <Icon className="w-5 h-5" strokeWidth={2.25} />
                        </div>
                    ) : null}
                    <div className="min-w-0">
                        <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 leading-tight truncate">{title}</h2>
                        {subtitle ? (
                            <p className="text-sm sm:text-base font-medium text-slate-600 mt-0.5 truncate">{subtitle}</p>
                        ) : null}
                    </div>
                </div>
                {stats ? (
                    <span className={`shrink-0 px-3 py-1 rounded-full border text-[11px] font-bold inline-flex items-center gap-1.5 ${palette.chip}`}>
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        {stats}
                    </span>
                ) : null}
            </div>
        </motion.div>
    );
};

export const HomeActionCard = ({
    title,
    subtitle,
    icon: Icon,
    onClick,
    tone = 'pos',
    badge,
    lock,
    dir = 'rtl',
}) => {
    const palette = STATION_TONES[tone] || STATION_TONES.pos;

    return (
        <motion.button
            type="button"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            whileTap={{ scale: 0.98 }}
            onClick={onClick}
            className="relative p-5 min-h-[132px] rounded-3xl overflow-hidden text-start
                bg-white border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,.05)]"
        >
            <div className="relative z-10" dir={dir}>
                <div className="flex items-start justify-between mb-3">
                    <div className={`w-11 h-11 ${palette.iconBg} ${palette.iconFg} rounded-2xl flex items-center justify-center`}>
                        {Icon ? <Icon size={22} strokeWidth={2.25} /> : null}
                    </div>
                    {badge ? (
                        <span className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-800 text-white text-xs font-bold">
                            {badge}
                        </span>
                    ) : null}
                    {lock ? (
                        <span className="w-6 h-6 rounded-full bg-[#F3E0D0] text-[#B67A52] flex items-center justify-center">
                            {lock}
                        </span>
                    ) : null}
                </div>
                <h3 className="text-lg font-extrabold text-slate-800">{title}</h3>
                {subtitle ? <p className="text-[12px] font-medium text-slate-500 mt-1">{subtitle}</p> : null}
            </div>
        </motion.button>
    );
};

export const HomeAdminRow = ({
    title,
    subtitle,
    icon: Icon,
    onClick,
    tone = 'pos',
    badge,
    lock,
    dir = 'rtl',
}) => {
    const palette = STATION_TONES[tone] || STATION_TONES.pos;
    const Chevron = dir === 'rtl' ? ChevronLeft : ChevronRight;

    return (
        <motion.button
            type="button"
            whileTap={{ scale: 0.99 }}
            onClick={onClick}
            className="w-full min-w-0 min-h-[56px] flex items-center gap-3 px-3 py-2.5 text-start
                bg-white border-b border-slate-100 last:border-b-0"
        >
            <div className={`w-10 h-10 shrink-0 ${palette.iconBg} ${palette.iconFg} rounded-xl flex items-center justify-center`}>
                {Icon ? <Icon size={20} strokeWidth={2.25} /> : null}
            </div>
            <div className="flex-1 min-w-0" dir={dir}>
                <div className="text-[15px] font-extrabold text-slate-800 truncate">{title}</div>
                {subtitle ? <div className="text-xs font-medium text-slate-500 truncate">{subtitle}</div> : null}
            </div>
            {badge ? (
                <span className="shrink-0 flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-800 text-white text-[11px] font-bold">
                    {badge}
                </span>
            ) : null}
            {lock ? (
                <span className="w-6 h-6 shrink-0 rounded-full bg-[#F3E0D0] text-[#B67A52] flex items-center justify-center">
                    {lock}
                </span>
            ) : null}
            <Chevron className="w-4 h-4 text-slate-400 shrink-0" strokeWidth={2.25} />
        </motion.button>
    );
};

export default HomeStationTile;

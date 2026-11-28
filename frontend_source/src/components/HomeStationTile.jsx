import React, { useState } from 'react';
import { motion } from 'framer-motion';

export const STATION_TONES = {
    pos: {
        fallback: 'linear-gradient(160deg, #F6EDE4 0%, #E8D5C4 100%)',
        wash: 'bg-gradient-to-t from-[#FBF7F3]/90 via-[#F6EDE4]/55 to-[#F6EDE4]/20',
        iconBg: 'bg-[#F3E0D0]',
        iconFg: 'text-[#B67A52]',
        chip: 'bg-white/80 text-[#6B5344] border-[#E8D5C4]',
    },
    kds: {
        fallback: 'linear-gradient(160deg, #E7F0EC 0%, #C9DBD3 100%)',
        wash: 'bg-gradient-to-t from-[#F5F9F7]/90 via-[#E7F0EC]/55 to-[#E7F0EC]/20',
        iconBg: 'bg-[#D5E5DE]',
        iconFg: 'text-[#4F7A6A]',
        chip: 'bg-white/80 text-[#3F5C52] border-[#C9DBD3]',
    },
    music: {
        fallback: 'linear-gradient(160deg, #EEEAF4 0%, #D9D3E6 100%)',
        wash: 'bg-gradient-to-t from-[#F7F5FA]/90 via-[#EEEAF4]/55 to-[#EEEAF4]/20',
        iconBg: 'bg-[#E3DDEC]',
        iconFg: 'text-[#6E6488]',
        chip: 'bg-white/80 text-[#4F4860] border-[#D9D3E6]',
    },
    cockpit: {
        fallback: 'linear-gradient(160deg, #F3EFE6 0%, #E4D9C6 100%)',
        wash: 'bg-gradient-to-t from-[#FBF9F4]/90 via-[#F3EFE6]/55 to-[#F3EFE6]/20',
        iconBg: 'bg-[#EDE4D2]',
        iconFg: 'text-[#9A7B4F]',
        chip: 'bg-white/80 text-[#5C4E38] border-[#E4D9C6]',
    },
};

const HomeStationTile = ({
    title,
    subtitle,
    icon: Icon,
    stats,
    onClick,
    compact = false,
    imageUrl,
    tone = 'pos',
    delay = 0,
    dir = 'rtl',
}) => {
    const [imgFailed, setImgFailed] = useState(false);
    const palette = STATION_TONES[tone] || STATION_TONES.pos;
    const showPhoto = Boolean(imageUrl) && !imgFailed;

    return (
        <motion.button
            type="button"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.35, delay }}
            whileTap={{ scale: 0.98 }}
            onClick={onClick}
            className={`relative ${compact ? 'h-32 sm:h-40' : 'h-56 sm:h-72'} w-full rounded-[1.75rem] overflow-hidden cursor-pointer text-start
                border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,.05),0_10px_28px_rgba(15,23,42,.06)]`}
        >
            {showPhoto ? (
                <img
                    src={imageUrl}
                    alt=""
                    className="absolute inset-0 w-full h-full object-cover scale-125 blur-[10px] brightness-105 saturation-75"
                    style={{ filter: 'blur(10px) brightness(1.05) saturate(0.75)' }}
                    onError={() => setImgFailed(true)}
                />
            ) : (
                <div className="absolute inset-0" style={{ background: palette.fallback }} />
            )}
            <div className={`absolute inset-0 ${palette.wash}`} />
            <div className="absolute inset-0 bg-gradient-to-t from-white/80 via-white/25 to-white/5" />

            <div className={`relative z-10 h-full ${compact ? 'p-4' : 'p-6'} flex flex-col justify-between`} dir={dir}>
                <div className="flex justify-between items-start gap-2">
                    <div className={`p-3 ${palette.iconBg} ${palette.iconFg} rounded-2xl`}>
                        {Icon ? <Icon className={compact ? 'w-5 h-5' : 'w-6 h-6'} strokeWidth={2.25} /> : null}
                    </div>
                    {stats ? (
                        <span className={`px-3 py-1 rounded-full border text-[11px] font-bold flex items-center gap-1.5 ${palette.chip}`}>
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            {stats}
                        </span>
                    ) : null}
                </div>
                <div>
                    <h2 className={`${compact ? 'text-xl sm:text-2xl' : 'text-3xl sm:text-4xl'} font-extrabold text-slate-900 leading-tight`}>
                        {title}
                    </h2>
                    {subtitle ? (
                        <p className={`${compact ? 'text-sm' : 'text-base sm:text-lg'} font-medium text-slate-600 mt-1`}>
                            {subtitle}
                        </p>
                    ) : null}
                </div>
            </div>
        </motion.button>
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
    compact = false,
    imageUrl,
}) => {
    const [imgFailed, setImgFailed] = useState(false);
    const palette = STATION_TONES[tone] || STATION_TONES.pos;
    const showPhoto = Boolean(imageUrl) && !imgFailed;

    return (
        <motion.button
            type="button"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            whileTap={{ scale: 0.98 }}
            onClick={onClick}
            className={`relative ${compact ? 'p-4 min-h-[90px]' : 'p-5 min-h-[132px]'} rounded-3xl overflow-hidden text-start
                bg-white border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,.05)]`}
        >
            {showPhoto && (
                <>
                    <img
                        src={imageUrl}
                        alt=""
                        className="absolute inset-0 w-full h-full object-cover scale-125 opacity-30"
                        style={{ filter: 'blur(14px) saturate(0.7)' }}
                        onError={() => setImgFailed(true)}
                    />
                    <div className="absolute inset-0 bg-white/70" />
                </>
            )}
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
                <h3 className={`${compact ? 'text-base' : 'text-lg'} font-extrabold text-slate-800`}>{title}</h3>
                {subtitle ? <p className="text-[12px] font-medium text-slate-500 mt-1">{subtitle}</p> : null}
            </div>
        </motion.button>
    );
};

export default HomeStationTile;

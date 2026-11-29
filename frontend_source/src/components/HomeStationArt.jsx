import React from 'react';

/** Stylized pastel POS / KDS / iMusic miniatures for the home iPad frames. */

const POS_ITEMS = [
    ['8₪', '16₪', '22₪', '14₪'],
    ['12₪', '18₪', '9₪', '20₪'],
    ['7₪', '15₪', '24₪', '11₪'],
    ['10₪', '8₪', '16₪', '19₪'],
];

const POS_TONES = ['#F6E7D8', '#F3D9C6', '#EEDCC8', '#F8EFE4', '#E8D5C4', '#F1E4D4'];

export function PosStationArt() {
    return (
        <div className="absolute inset-0 bg-[#F6EFE6] flex font-heebo" dir="ltr" data-testid="home-art-pos">
            <aside className="w-[30%] h-full bg-[#F8F4EE] border-r border-[#E8DCCF] flex flex-col px-1.5 py-1.5 gap-1">
                <div className="text-[5px] font-bold text-[#8A7260] mb-0.5">הזמנה פתוחה</div>
                {['הפוך גדול', 'קרואסון', 'סלט'].map((name, i) => (
                    <div key={name} className="flex items-center justify-between text-[5px] text-[#5C4A3A] bg-white/80 rounded px-1 py-0.5">
                        <span className="truncate">{name}</span>
                        <span className="font-bold tabular-nums">{['18', '14', '28'][i]}₪</span>
                    </div>
                ))}
                <div className="mt-auto h-3 rounded bg-[#E8D5C4]" />
            </aside>
            <div className="flex-1 min-w-0 p-1.5 flex flex-col">
                <div className="flex gap-0.5 mb-1">
                    {['הכל', 'קפה', 'מאפים', 'כריכים'].map((c, i) => (
                        <span key={c} className={`text-[4.5px] px-1 py-0.5 rounded-full ${i === 0 ? 'bg-[#E8D5C4] text-[#5C4A3A] font-bold' : 'bg-white/70 text-[#8A7260]'}`}>{c}</span>
                    ))}
                </div>
                <div className="grid grid-cols-4 gap-[3px] flex-1">
                    {POS_ITEMS.flat().map((price, i) => (
                        <div
                            key={i}
                            className="rounded-[4px] flex flex-col justify-between p-[3px]"
                            style={{ background: POS_TONES[i % POS_TONES.length] }}
                        >
                            {i % 5 === 0 ? <span className="text-[6px] text-[#7A5C45] leading-none">✓</span> : <span />}
                            <span className="text-[5px] font-bold text-[#6B5344] self-end tabular-nums">{price}</span>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

const KDS_TICKETS = [
    { num: '104', time: '09:15', tone: 'ok', lines: 2 },
    { num: '105', time: '06:45', tone: 'warn', lines: 2 },
    { num: '105', time: '06:45', tone: 'ok', lines: 3 },
    { num: '103', time: '06:45', tone: 'warn', lines: 2 },
];

export function KdsStationArt() {
    return (
        <div className="absolute inset-0 bg-[#E7EEE9] flex flex-col font-heebo" dir="rtl" data-testid="home-art-kds">
            <div className="text-[7px] font-extrabold text-[#4F6A5E] px-2 pt-1.5 pb-1">כרטיסיות מטבח</div>
            <div className="flex-1 min-h-0 flex gap-1 px-1.5 pb-1.5">
                <div className="w-[22%] flex flex-col gap-1">
                    {[0, 1, 2].map((i) => (
                        <div key={i} className="flex-1 rounded-md bg-white/80 border border-[#D5E0DA]" />
                    ))}
                </div>
                <div className="flex-1 grid grid-cols-2 gap-1">
                    {KDS_TICKETS.map((ticket, i) => {
                        const warn = ticket.tone === 'warn';
                        return (
                            <div
                                key={i}
                                className={`rounded-md p-1 flex flex-col ${warn ? 'bg-[#F8E6DE] border border-[#E8C4B4]' : 'bg-[#F3F7F4] border border-[#C9DBD3]'}`}
                            >
                                <div className="flex items-baseline justify-between">
                                    <span className="text-[6px] font-extrabold text-[#3F5C52]">#{ticket.num}</span>
                                    <span className={`text-[5px] font-bold tabular-nums ${warn ? 'text-[#C26A4E]' : 'text-[#4F7A6A]'}`}>{ticket.time}</span>
                                </div>
                                <div className="mt-0.5 space-y-[2px]">
                                    {Array.from({ length: ticket.lines }).map((_, li) => (
                                        <div key={li} className={`h-[3px] rounded-full ${warn ? 'bg-[#E8C4B4]' : 'bg-[#C9DBD3]'}`} style={{ width: `${70 - li * 15}%` }} />
                                    ))}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}

const ALBUMS = ['#C9B8C9', '#D7C4B8', '#C5C9B8', '#B9B3C9', '#D2C2B0', '#A8B5A8', '#C4B7A4', '#B8A8B8', '#C9C2B0', '#9EA898', '#D8D0C6', '#B0A4B8'];

export function MusicStationArt() {
    return (
        <div className="absolute inset-0 bg-[#F4F1F7] flex font-heebo" dir="ltr" data-testid="home-art-music">
            <div className="flex-1 min-w-0 p-1.5">
                <div className="text-[5px] font-bold text-[#6E6488] mb-1">פלייליסטים</div>
                <div className="grid grid-cols-4 gap-[3px]">
                    {ALBUMS.map((color, i) => (
                        <div key={i} className="aspect-square rounded-[3px]" style={{ background: color }} />
                    ))}
                </div>
            </div>
            <aside className="w-[38%] h-full bg-[#EDE8F2] border-l border-[#DDD6E8] flex flex-col items-center px-1.5 py-2">
                <div className="w-[70%] aspect-square rounded-lg bg-[#D9D1E4] flex items-center justify-center text-[#6E6488] text-[18px] leading-none">♪</div>
                <div className="w-8 h-[3px] rounded-full bg-[#C4BCD4] mt-1.5" />
                <div className="flex items-center gap-1 mt-1">
                    <span className="text-[6px] text-[#6E6488]">⏮</span>
                    <span className="w-3.5 h-3.5 rounded-full bg-[#6E6488] text-white text-[6px] flex items-center justify-center">▶</span>
                    <span className="text-[6px] text-[#6E6488]">⏭</span>
                </div>
                <div className="mt-auto w-full space-y-[2px] pb-0.5">
                    {['00:42', '03:15', '02:08'].map((t) => (
                        <div key={t} className="h-[6px] rounded bg-white/70 flex items-center justify-between px-1">
                            <span className="w-4 h-[2px] rounded bg-[#C4BCD4]" />
                            <span className="text-[4px] text-[#6E6488] tabular-nums">{t}</span>
                        </div>
                    ))}
                </div>
            </aside>
        </div>
    );
}

export function HomeStationArt({ tone }) {
    if (tone === 'kds') return <KdsStationArt />;
    if (tone === 'music') return <MusicStationArt />;
    return <PosStationArt />;
}

export default HomeStationArt;

import React from 'react';
import { tr, uiDir } from '@/lib/i18n/tr';
import { Pause, SkipBack, SkipForward, ListMusic } from 'lucide-react';

const QUEUE = [
  { title: 'כל השבוע', artist: 'עידן רייכל', active: true },
  { title: 'ילדים של החורף', artist: 'שלמה ארצי', active: false },
  { title: 'יש בי אהבה', artist: 'רמי קלינשטיין', active: false },
  { title: 'באתי היום', artist: 'אהוד בנאי', active: false },
  { title: 'גן של שושנים', artist: 'מתי כספי', active: false },
];

export default function MusicDesktopPreview() {
  return (
    <div className="h-screen w-screen bg-[#F7F5FA] flex flex-col font-heebo overflow-hidden" dir={uiDir()} data-testid="music-desktop-preview">
      <header className="h-16 shrink-0 bg-white border-b border-[#E8E4F0] flex items-center justify-between px-5">
        <div className="text-sm font-bold text-slate-500">iMusic</div>
        <div className="text-lg font-black text-slate-900">{tr('מתנגן עכשיו')}</div>
        <div className="text-sm font-medium text-slate-500">{tr('פלייליסטים')}</div>
      </header>
      <div className="flex-1 min-h-0 flex gap-5 p-5">
        <section className="flex-1 bg-white border border-[#E8E4F0] rounded-3xl p-6 flex flex-col items-center justify-center shadow-[0_1px_2px_rgba(15,23,42,.04)]">
          <div className="w-48 h-48 rounded-3xl bg-gradient-to-br from-[#E3DDEC] to-[#6E6488] shadow-lg mb-5" />
          <h2 className="text-2xl font-black text-slate-900">כל השבוע</h2>
          <p className="text-sm font-medium text-slate-500 mt-1">עידן רייכל</p>
          <div className="w-full max-w-sm mt-6">
            <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
              <div className="h-full w-1/3 bg-[#6E6488] rounded-full" />
            </div>
            <div className="flex justify-between text-[11px] font-bold text-slate-400 mt-1">
              <span>1:12</span>
              <span>3:48</span>
            </div>
          </div>
          <div className="flex items-center gap-6 mt-5 text-slate-800">
            <SkipForward size={22} className="rotate-180" />
            <div className="w-14 h-14 rounded-full bg-slate-900 text-white flex items-center justify-center">
              <Pause size={22} fill="currentColor" />
            </div>
            <SkipBack size={22} className="rotate-180" />
          </div>
        </section>
        <aside className="w-[340px] shrink-0 bg-white border border-[#E8E4F0] rounded-3xl p-4 flex flex-col">
          <div className="flex items-center gap-2 mb-3">
            <ListMusic size={18} className="text-slate-500" />
            <h3 className="text-lg font-black text-slate-900">{tr('תור השמעה')}</h3>
          </div>
          <div className="space-y-2">
            {QUEUE.map((song) => (
              <div
                key={song.title}
                className={`rounded-2xl px-3 py-2.5 ${song.active ? 'bg-[#EEEAF4] border border-[#D9D3E6]' : 'bg-[#FAFAFC] border border-transparent'}`}
              >
                <div className="font-bold text-slate-900">{song.title}</div>
                <div className="text-xs text-slate-500">{song.artist}</div>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}

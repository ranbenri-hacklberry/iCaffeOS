import React from 'react';
import { Pause, Play, SkipBack, SkipForward, ListMusic } from 'lucide-react';
import { tr, uiDir } from '@/lib/i18n/tr';
import { useMusic } from '@/context/MusicContext';

function formatTime(seconds) {
    const value = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
    return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
}

function songTitle(song) {
    return song?.title || song?.name || song?.song_title || '';
}

function songArtist(song) {
    return song?.artist || song?.artist_name || song?.album_artist || '';
}

function songArt(song) {
    return song?.cover_url || song?.artwork_url || song?.album_art || song?.image_url || song?.thumbnail || null;
}

export default function MusicLivePreview() {
    const { currentSong, isPlaying, currentTime, duration, playlist, playlistIndex } = useMusic();
    const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
    const queue = (playlist && playlist.length ? playlist : (currentSong ? [currentSong] : [])).slice(0, 6);

    return (
        <div className="h-full w-full bg-[#F7F5FA] flex flex-col font-heebo overflow-hidden" dir={uiDir()} data-testid="music-live-preview">
            <header className="h-16 shrink-0 bg-white border-b border-[#E8E4F0] flex items-center justify-between px-5">
                <div className="text-sm font-bold text-slate-500">iMusic</div>
                <div className="text-lg font-black text-slate-900">{tr('מתנגן עכשיו')}</div>
                <div className="text-sm font-medium text-slate-500">{tr('פלייליסטים')}</div>
            </header>
            <div className="flex-1 min-h-0 flex gap-5 p-5">
                <section className="flex-1 bg-white border border-[#E8E4F0] rounded-3xl p-6 flex flex-col items-center justify-center shadow-[0_1px_2px_rgba(15,23,42,.04)]">
                    {songArt(currentSong) ? (
                        <img src={songArt(currentSong)} alt="" className="w-48 h-48 rounded-3xl object-cover shadow-lg mb-5" />
                    ) : (
                        <div className="w-48 h-48 rounded-3xl bg-gradient-to-br from-[#E3DDEC] to-[#6E6488] shadow-lg mb-5" />
                    )}
                    <h2 className="text-2xl font-black text-slate-900 text-center">
                        {songTitle(currentSong) || tr('אין מוזיקה פעילה')}
                    </h2>
                    <p className="text-sm font-medium text-slate-500 mt-1">{songArtist(currentSong) || 'iMusic'}</p>
                    <div className="w-full max-w-sm mt-6">
                        <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                            <div className="h-full bg-[#6E6488] rounded-full" style={{ width: `${progress}%` }} />
                        </div>
                        <div className="flex justify-between text-[11px] font-bold text-slate-400 mt-1">
                            <span>{formatTime(currentTime)}</span>
                            <span>{formatTime(duration)}</span>
                        </div>
                    </div>
                    <div className="flex items-center gap-6 mt-5 text-slate-800">
                        <SkipForward size={22} className="rotate-180" />
                        <div className="w-14 h-14 rounded-full bg-slate-900 text-white flex items-center justify-center">
                            {isPlaying ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" className="ms-0.5" />}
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
                        {queue.length === 0 ? (
                            <div className="text-sm font-medium text-slate-400 px-1 py-6">{tr('התור ריק')}</div>
                        ) : queue.map((song, index) => {
                            const active = currentSong && (String(song.id) === String(currentSong.id) || index === playlistIndex);
                            return (
                                <div
                                    key={song.id || `${songTitle(song)}-${index}`}
                                    className={`rounded-2xl px-3 py-2.5 ${active ? 'bg-[#EEEAF4] border border-[#D9D3E6]' : 'bg-[#FAFAFC] border border-transparent'}`}
                                >
                                    <div className="font-bold text-slate-900 truncate">{songTitle(song) || '—'}</div>
                                    <div className="text-xs text-slate-500 truncate">{songArtist(song)}</div>
                                </div>
                            );
                        })}
                    </div>
                </aside>
            </div>
        </div>
    );
}

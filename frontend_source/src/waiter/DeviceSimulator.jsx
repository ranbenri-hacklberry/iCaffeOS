/**
 * Device simulator for the waiter screen. When /waiter is opened on a screen LARGER than the target tablet
 * (an 11" iPad, a laptop), the real waiter app is rendered inside a device frame at the target's exact CSS
 * viewport. It is an <iframe> of the same route, so media queries, `vh` and the POS phone layout all see the
 * frame size, not the big screen. On the real target (or on any small screen) nothing is wrapped.
 *
 *   ?sim=agm-p3 | ipad-mini | off      choose (remembered in localStorage)      ?rot=1 landscape, ?rot=0 portrait
 *
 * Presets are CSS sizes; the device pixel ratio cannot be changed inside a page, so `dpr` is informational.
 * AGM PAD P3 (Blackview-class Android 8.68", 800x1340 panel): 534x893 CSS is an ASSUMPTION (panel / 1.5).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { tr } from '@/lib/i18n/tr';

export const SIM_PRESETS = {
  'agm-p3': { id: 'agm-p3', label: 'AGM PAD P3', detail: '8.68″ · panel 800×1340 · CSS 534×893 @1.5 (assumed)', w: 534, h: 893, dpr: 1.5 },
  'ipad-mini': { id: 'ipad-mini', label: 'iPad mini', detail: 'CSS 744×1133 @2', w: 744, h: 1133, dpr: 2 },
};
export const DEFAULT_SIM = 'agm-p3';
export const SIM_KEY = 'icaffeos.waiter.sim.v1';

const keyFor = (scope) => `${SIM_KEY}.${scope}`;
const read = (scope) => { try { return JSON.parse(localStorage.getItem(keyFor(scope)) || '{}') || {}; } catch { return {}; } };
const write = (scope, v) => { try { localStorage.setItem(keyFor(scope), JSON.stringify(v)); } catch { /* ignore */ } };

/** Pure: which preset/orientation applies, from the URL + remembered choice. */
export function resolveSim(search, stored = {}, fallback = DEFAULT_SIM) {
  const p = new URLSearchParams(search);
  const q = p.get('sim');
  const preset = q === 'off' || SIM_PRESETS[q] ? q : (stored.preset === 'off' || SIM_PRESETS[stored.preset] ? stored.preset : fallback);
  const rot = p.get('rot');
  const landscape = rot === '1' ? true : rot === '0' ? false : !!stored.landscape;
  return { preset, landscape };
}

/** Pure: should the frame be drawn at this viewport? (never inside a frame, never on the real target size) */
export function shouldSimulate({ preset, viewportW, embedded }) {
  if (embedded || preset === 'off' || !SIM_PRESETS[preset]) return false;
  if (viewportW < 700) return false;
  const { w, h } = SIM_PRESETS[preset];
  const near = (a, b) => Math.abs(a - b) <= 30;
  return !(near(viewportW, w) || near(viewportW, h)); // already the target's size (either orientation)
}

const BEZEL = 14; const TOOLBAR = 132; // top space also keeps the global business/status badge clear of the buttons

/** scope 'waiter' defaults to the AGM frame; scope 'host' defaults to OFF (a host usually works on the iPad itself). */
export default function DeviceSimulator({ children, scope = 'waiter' }) {
  const fallback = scope === 'host' ? 'off' : DEFAULT_SIM;
  const { search, pathname } = useLocation();
  const embedded = useMemo(() => { try { return window.self !== window.top || new URLSearchParams(search).has('simframe'); } catch { return true; } }, [search]);
  const [choice, setChoice] = useState(() => resolveSim(search, read(scope), fallback));
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });

  useEffect(() => { setChoice(resolveSim(search, read(scope), fallback)); }, [search]);
  useEffect(() => { if (!embedded) write(scope, choice); }, [choice, embedded, scope]);
  useEffect(() => {
    const on = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', on); window.addEventListener('orientationchange', on);
    return () => { window.removeEventListener('resize', on); window.removeEventListener('orientationchange', on); };
  }, []);

  if (!shouldSimulate({ preset: choice.preset, viewportW: vp.w, embedded })) {
    // Off / real device: render the app, keep a tiny "show simulator" switch only on big screens.
    return (
      <>
        {!embedded && vp.w >= 700 && choice.preset === 'off' && (
          <button type="button" data-testid="sim-on" onClick={() => setChoice({ ...choice, preset: scope === 'host' ? 'ipad-mini' : DEFAULT_SIM })}
            className="fixed bottom-3 start-3 z-[10000] rounded-full bg-slate-900/80 px-3 py-1.5 text-xs font-bold text-white">{tr('הצג סימולטור מכשיר')}</button>
        )}
        {children}
      </>
    );
  }

  const base = SIM_PRESETS[choice.preset];
  const fw = choice.landscape ? base.h : base.w;
  const fh = choice.landscape ? base.w : base.h;
  const scale = Math.min(1, (vp.w - 24) / (fw + BEZEL * 2), (vp.h - TOOLBAR - 16) / (fh + BEZEL * 2));
  const set = (patch) => setChoice((c) => ({ ...c, ...patch }));

  return (
    <div className="flex min-h-screen flex-col items-center bg-slate-200 font-heebo" data-testid="sim-root" data-preset={choice.preset} data-landscape={choice.landscape ? '1' : '0'}>
      <div className="flex w-full flex-col items-center gap-2 px-3 pt-12" style={{ minHeight: TOOLBAR }}>
        <div className="flex flex-wrap items-center justify-center gap-2" role="toolbar" aria-label={tr('סימולטור מכשיר')}>
          {Object.values(SIM_PRESETS).map((p) => (
            <button key={p.id} type="button" data-testid={`sim-${p.id}`} aria-pressed={choice.preset === p.id} onClick={() => set({ preset: p.id })}
              className={`h-10 rounded-full px-4 text-sm font-extrabold ${choice.preset === p.id ? 'bg-slate-900 text-white' : 'bg-white text-slate-700'}`}>{p.label}</button>
          ))}
          <button type="button" data-testid="sim-rotate" onClick={() => set({ landscape: !choice.landscape })} className="h-10 rounded-full bg-white px-4 text-sm font-extrabold text-slate-700">⟳ {tr('סיבוב')}</button>
          <button type="button" data-testid="sim-off" onClick={() => set({ preset: 'off' })} className="h-10 rounded-full bg-white px-4 text-sm font-extrabold text-slate-700">{tr('כבוי')}</button>
        </div>
        <p className="text-center text-xs font-semibold text-slate-600" data-testid="sim-info" dir="ltr">{base.label} · {base.detail} · {fw}×{fh} {choice.landscape ? 'landscape' : 'portrait'}{scale < 1 ? ` · scaled ${Math.round(scale * 100)}%` : ''}</p>
      </div>
      <div style={{ width: (fw + BEZEL * 2) * scale, height: (fh + BEZEL * 2) * scale }}>
        <div style={{ width: fw + BEZEL * 2, height: fh + BEZEL * 2, transform: `scale(${scale})`, transformOrigin: 'top left' }}
          className="rounded-[34px] bg-slate-900 shadow-2xl" >
          <iframe title="waiter-device" data-testid="sim-frame" src={`${pathname}?simframe=1`} width={fw} height={fh}
            style={{ margin: BEZEL, border: 0, borderRadius: 22, background: '#fff', display: 'block' }} />
        </div>
      </div>
    </div>
  );
}

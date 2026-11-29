import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { usePageVisible } from './usePageVisible';

const VIEW_W = 1180;
const VIEW_H = 885; // 4:3, matches the iPad screen aspect-ratio

const PREVIEWS = {
    pos: lazy(() => import('./PosLivePreview')),
    kds: lazy(() => import('./KdsLivePreview')),
    music: lazy(() => import('./MusicLivePreview')),
};

export default function ScaledLiveStation({ tone = 'pos', title = '', delayMs = 0, fallback = null }) {
    const hostRef = useRef(null);
    const [scale, setScale] = useState(0.2);
    const [inView, setInView] = useState(false);
    const [armed, setArmed] = useState(delayMs <= 0);
    const pageVisible = usePageVisible();

    useEffect(() => {
        const el = hostRef.current;
        if (!el || typeof ResizeObserver === 'undefined') return undefined;
        const update = () => {
            const w = el.clientWidth || 1;
            const h = el.clientHeight || 1;
            setScale(Math.max(0.05, Math.min(w / VIEW_W, h / VIEW_H)));
        };
        update();
        const ro = new ResizeObserver(update);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    useEffect(() => {
        const el = hostRef.current;
        if (!el || typeof IntersectionObserver === 'undefined') {
            setInView(true);
            return undefined;
        }
        const io = new IntersectionObserver(
            ([entry]) => setInView(!!entry?.isIntersecting),
            { root: null, rootMargin: '80px', threshold: 0.05 },
        );
        io.observe(el);
        return () => io.disconnect();
    }, []);

    useEffect(() => {
        if (delayMs <= 0) {
            setArmed(true);
            return undefined;
        }
        const id = setTimeout(() => setArmed(true), delayMs);
        return () => clearTimeout(id);
    }, [delayMs]);

    const [mounted, setMounted] = useState(false);
    useEffect(() => {
        if (armed && inView) setMounted(true);
    }, [armed, inView]);

    const Preview = PREVIEWS[tone];
    const shouldMount = mounted && Preview;
    const paused = !pageVisible || !inView;

    return (
        <div
            ref={hostRef}
            className="absolute inset-0 overflow-hidden pointer-events-none bg-white"
            aria-hidden="true"
            data-testid={`scaled-live-station-${tone}`}
            data-live-paused={paused ? 'true' : 'false'}
        >
            {fallback}
            {shouldMount ? (
                <Suspense fallback={null}>
                    <div
                        style={{
                            position: 'absolute',
                            top: 0,
                            left: 0,
                            width: VIEW_W,
                            height: VIEW_H,
                            transform: `scale(${scale})`,
                            transformOrigin: 'top left',
                            pointerEvents: 'none',
                        }}
                    >
                        <Preview paused={paused} enabled={pageVisible} />
                    </div>
                </Suspense>
            ) : null}
        </div>
    );
}

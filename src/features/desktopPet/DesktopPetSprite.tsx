import React, { useEffect, useRef, useState } from 'react';
import type { CodexAtlas } from './desktopPetFormat';
import { PLAYER_MAX_DT_MS, PLAYER_MAX_STEPS, advanceFrame, nextIdleRestMs, type PetPresentation } from './desktopPetRuntime';

export function DesktopPetSprite({
    src,
    atlas,
    presentation,
    scale,
    className,
    paused = false,
    restBetweenLoops = false,
    onTransientEnd,
}: {
    src: string;
    atlas: CodexAtlas;
    presentation: PetPresentation;
    scale: number;
    className?: string;
    paused?: boolean;
    restBetweenLoops?: boolean;
    onTransientEnd?: () => void;
}) {
    const [frame, setFrame] = useState(0);
    const [visible, setVisible] = useState(() => !document.hidden);
    const frameRef = useRef(0);
    const accRef = useRef(0);
    const lastTsRef = useRef(0);
    const restUntilRef = useRef(0);
    const presentationKey = `${presentation.action}:${presentation.row}:${presentation.frames}`;
    useEffect(() => {
        const update = () => setVisible(!document.hidden);
        document.addEventListener('visibilitychange', update);
        return () => document.removeEventListener('visibilitychange', update);
    }, []);

    useEffect(() => {
        frameRef.current = 0;
        accRef.current = 0;
        lastTsRef.current = 0;
        restUntilRef.current = 0;
        setFrame(0);
    }, [presentationKey, src]);

    useEffect(() => {
        if (!paused) return;
        frameRef.current = 0;
        accRef.current = 0;
        lastTsRef.current = 0;
        restUntilRef.current = 0;
        setFrame(0);
    }, [paused]);

    useEffect(() => {
        if (paused || !visible || presentation.frames <= 1) return;
        lastTsRef.current = 0;
        let raf = 0;
        const tick = (ts: number) => {
            if (restBetweenLoops && ts < restUntilRef.current) {
                lastTsRef.current = 0;
                raf = window.requestAnimationFrame(tick);
                return;
            }
            const last = lastTsRef.current;
            lastTsRef.current = ts;
            const dt = last ? Math.min(ts - last, PLAYER_MAX_DT_MS) : 0;
            accRef.current += dt;
            const step = 1000 / Math.max(1, presentation.fps);
            let guard = 0;
            let nextFrame = frameRef.current;
            let done = false;
            while (accRef.current >= step && guard < PLAYER_MAX_STEPS) {
                accRef.current -= step;
                const advanced = advanceFrame(nextFrame, presentation.frames, presentation.loop);
                if (restBetweenLoops && presentation.loop && advanced.frame < nextFrame) {
                    nextFrame = 0;
                    restUntilRef.current = ts + nextIdleRestMs();
                    accRef.current = 0;
                    break;
                }
                nextFrame = advanced.frame;
                done = advanced.done;
                guard += 1;
                if (done) break;
            }
            if (nextFrame !== frameRef.current) {
                frameRef.current = nextFrame;
                setFrame(nextFrame);
            }
            if (done) {
                onTransientEnd?.();
                return;
            }
            raf = window.requestAnimationFrame(tick);
        };
        raf = window.requestAnimationFrame(tick);
        return () => window.cancelAnimationFrame(raf);
    }, [paused, visible, restBetweenLoops, presentation.frames, presentation.fps, presentation.loop, presentationKey, onTransientEnd]);

    const col = presentation.action === 'look' ? presentation.col : frame;
    const width = atlas.cellW * scale;
    const height = atlas.cellH * scale;
    return (
        <div className={className} style={{ width, height, overflow: 'hidden' }}>
            <img
                src={src}
                alt=""
                draggable={false}
                style={{
                    display: 'block',
                    width: atlas.width * scale,
                    height: atlas.height * scale,
                    maxWidth: 'none',
                    transform: `translate(${-col * atlas.cellW * scale}px, ${-presentation.row * atlas.cellH * scale}px)`,
                    pointerEvents: 'none',
                    userSelect: 'none',
                }}
            />
        </div>
    );
}

export function DesktopPetFilmstrip({
    src,
    atlas,
    row,
    frames,
    scale = 0.28,
}: {
    src: string;
    atlas: CodexAtlas;
    row: number;
    frames: number;
    scale?: number;
}) {
    const width = atlas.cellW * scale;
    const height = atlas.cellH * scale;
    return (
        <div className="desktop-pet-filmstrip">
            {Array.from({ length: Math.max(1, frames) }, (_, index) => (
                <div key={`${row}-${index}`} className="desktop-pet-filmstrip__cell" style={{ width, height }}>
                    <img
                        src={src}
                        alt=""
                        draggable={false}
                        style={{
                            width: atlas.width * scale,
                            height: atlas.height * scale,
                            maxWidth: 'none',
                            transform: `translate(${-index * atlas.cellW * scale}px, ${-row * atlas.cellH * scale}px)`,
                        }}
                    />
                </div>
            ))}
        </div>
    );
}

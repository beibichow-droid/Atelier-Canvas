import { useCallback, useEffect, useRef } from 'react';
import { useStudioContentTheme } from './studioContentTheme';
import { useSettingsOpen } from '../../utils/settingsStorageModalStore';
import { CANVAS_WINDOW_RESIZE_SETTLE_MS } from '../../utils/canvasWindowResize';

const CROSS_GAP = 26;
const CROSS_ARM_BASE = 1.9;
const GLOW_RADIUS = 280;
const MAX_DPR = 2;
const BASE_CROSS_DARK = { r: 255, g: 255, b: 255, a: 0.055 };
const GLOW_CROSS_DARK = { r: 196, g: 218, b: 255, a: 0.24 };
const BASE_CROSS_LIGHT = { r: 24, g: 26, b: 32, a: 0.075 };
const GLOW_CROSS_LIGHT = { r: 62, g: 82, b: 168, a: 0.18 };

export function HomeDotBackground({ emphasizePointer = false }: { emphasizePointer?: boolean }) {
    const { isDark } = useStudioContentTheme();
    const settingsOpen = useSettingsOpen();
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const pointerRef = useRef<{ cx: number; cy: number; movedAt: number } | null>(null);
    const motionRef = useRef<{ cx: number; cy: number; strength: number; time: number } | null>(null);
    const reducedMotionRef = useRef(false);
    const rafRef = useRef(0);
    const resizeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const isDarkRef = useRef(isDark);
    isDarkRef.current = isDark;

    const draw = useCallback((time: number) => {
        const container = containerRef.current;
        const canvas = canvasRef.current;
        if (!container || !canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const width = container.clientWidth;
        const height = container.clientHeight;
        if (width <= 0 || height <= 0) return;

        const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
        const pixelWidth = Math.max(1, Math.floor(width * dpr));
        const pixelHeight = Math.max(1, Math.floor(height * dpr));
        if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
        if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.scale(dpr, dpr);

        let cx = Number.NEGATIVE_INFINITY;
        let cy = Number.NEGATIVE_INFINITY;
        const pointer = pointerRef.current;
        const animate = emphasizePointer && !reducedMotionRef.current;
        let strength = 0;
        if (pointer) {
            if (animate) {
                const motion = motionRef.current ?? { cx: pointer.cx, cy: pointer.cy, strength: 0, time: time - 16 };
                const dt = Math.min(64, Math.max(0, time - motion.time));
                const follow = 1 - Math.exp(-dt / 85);
                motion.cx += (pointer.cx - motion.cx) * follow;
                motion.cy += (pointer.cy - motion.cy) * follow;
                // A short wake settles after movement; an idle homepage does not keep drawing.
                const remaining = Math.max(0, 1 - (time - pointer.movedAt) / 1600);
                motion.strength = remaining > 0
                    ? motion.strength + (remaining * remaining - motion.strength) * (1 - Math.exp(-dt / 120))
                    : 0;
                motion.time = time;
                motionRef.current = motion;
                strength = motion.strength;
                if (!strength) { motion.cx = pointer.cx; motion.cy = pointer.cy; }
            }
            const rect = container.getBoundingClientRect();
            const center = animate ? motionRef.current! : pointer;
            const x = center.cx - rect.left;
            const y = center.cy - rect.top;
            if (x >= 0 && y >= 0 && x <= width && y <= height) {
                cx = x;
                cy = y;
            }
        }

        const base = isDarkRef.current ? BASE_CROSS_DARK : BASE_CROSS_LIGHT;
        const glow = isDarkRef.current ? GLOW_CROSS_DARK : GLOW_CROSS_LIGHT;
        const glowAlpha = emphasizePointer ? (isDarkRef.current ? 0.44 : 0.3) : glow.a;
        const sigma2 = (GLOW_RADIUS * GLOW_RADIUS) / 3.8;
        const halfW = width * 0.5;
        const halfH = height * 0.45;
        const invEdgeX = 1 / Math.max(1, width * 0.68);
        const invEdgeY = 1 / Math.max(1, height * 0.78);
        ctx.lineWidth = 1;
        ctx.lineCap = 'round';
        for (let y = CROSS_GAP * 0.5; y < height; y += CROSS_GAP) {
            const normY = (y - halfH) * invEdgeY;
            for (let x = CROSS_GAP * 0.5; x < width; x += CROSS_GAP) {
                const dx = x - cx;
                const dy = y - cy;
                const k = Math.exp(-((dx * dx + dy * dy) / (2 * sigma2)));
                const normX = (x - halfW) * invEdgeX;
                const edgeFade = Math.max(0.24, 1 - Math.hypot(normX, normY) * 0.58);
                const r = base.r + (glow.r - base.r) * k;
                const g = base.g + (glow.g - base.g) * k;
                const b = base.b + (glow.b - base.b) * k;
                const a = (base.a + (glowAlpha - base.a) * k) * edgeFade;
                const distance = strength > 0 && k > 0.002 ? Math.hypot(dx, dy) : 0;
                const wave = strength > 0 && k > 0.002
                    ? Math.sin(distance / 32 - time / 210) * k * strength
                    : 0;
                const shiftX = wave ? (dx / Math.max(1, distance)) * wave * 2.5 : 0;
                const px = x + shiftX;
                const py = y + wave * 9.5;
                const arm = CROSS_ARM_BASE + (animate ? k * 0.75 + Math.max(0, wave) * 0.65 : 0);
                const alpha = Math.min(1, a * (1 + wave * 0.22));
                ctx.strokeStyle = `rgba(${r.toFixed(0)}, ${g.toFixed(0)}, ${b.toFixed(0)}, ${alpha.toFixed(3)})`;
                ctx.beginPath();
                ctx.moveTo(px - arm, py);
                ctx.lineTo(px + arm, py);
                ctx.moveTo(px, py - arm);
                ctx.lineTo(px, py + arm);
                ctx.stroke();
            }
        }
        return strength > 0;
    }, [isDark, emphasizePointer]);

    const schedule = useCallback(() => {
        if (rafRef.current || document.hidden || resizeTimerRef.current !== null) return;
        const tick = (time: number) => {
            rafRef.current = 0;
            if (!document.hidden && draw(time)) rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
    }, [draw]);

    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;
        pointerRef.current = null;
        motionRef.current = null;
        if (settingsOpen) {
            draw(performance.now());
            return;
        }
        const surface = container.parentElement;
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        reducedMotionRef.current = reducedMotion.matches;
        const reset = () => {
            pointerRef.current = null;
            motionRef.current = null;
            if (rafRef.current) cancelAnimationFrame(rafRef.current);
            rafRef.current = 0;
            schedule();
        };
        const onMotionChange = () => {
            reducedMotionRef.current = reducedMotion.matches;
            motionRef.current = null;
            schedule();
        };
        const onResize = () => {
            // Keep scaling the existing bitmap while the window changes size.
            // Reallocating and repainting thousands of dots competes with live layout.
            if (rafRef.current) cancelAnimationFrame(rafRef.current);
            rafRef.current = 0;
            pointerRef.current = null;
            motionRef.current = null;
            if (resizeTimerRef.current !== null) clearTimeout(resizeTimerRef.current);
            resizeTimerRef.current = setTimeout(() => {
                resizeTimerRef.current = null;
                schedule();
            }, CANVAS_WINDOW_RESIZE_SETTLE_MS);
        };
        const ro = new ResizeObserver(onResize);
        ro.observe(container);
        schedule();

        const onMouseMove = (event: MouseEvent) => {
            if (resizeTimerRef.current !== null) return;
            const rect = container.getBoundingClientRect();
            const x = event.clientX - rect.left;
            const y = event.clientY - rect.top;
            if (x < 0 || y < 0 || x > rect.width || y > rect.height) {
                if (pointerRef.current) reset();
                return;
            }
            const previous = pointerRef.current;
            if (previous?.cx === event.clientX && previous.cy === event.clientY) return;
            const movedAt = performance.now();
            if (!previous || movedAt - previous.movedAt >= 1600) motionRef.current = null;
            pointerRef.current = { cx: event.clientX, cy: event.clientY, movedAt };
            schedule();
        };

        surface?.addEventListener('mousemove', onMouseMove, { passive: true });
        surface?.addEventListener('mouseleave', reset);
        window.addEventListener('scroll', schedule, { passive: true, capture: true });
        window.addEventListener('resize', onResize, { passive: true });
        window.addEventListener('blur', reset);
        document.addEventListener('visibilitychange', reset);
        document.documentElement.addEventListener('mouseleave', reset);
        reducedMotion.addEventListener('change', onMotionChange);
        return () => {
            ro.disconnect();
            if (resizeTimerRef.current !== null) clearTimeout(resizeTimerRef.current);
            resizeTimerRef.current = null;
            if (rafRef.current) cancelAnimationFrame(rafRef.current);
            rafRef.current = 0;
            surface?.removeEventListener('mousemove', onMouseMove);
            surface?.removeEventListener('mouseleave', reset);
            window.removeEventListener('scroll', schedule, true);
            window.removeEventListener('resize', onResize);
            window.removeEventListener('blur', reset);
            document.removeEventListener('visibilitychange', reset);
            document.documentElement.removeEventListener('mouseleave', reset);
            reducedMotion.removeEventListener('change', onMotionChange);
        };
    }, [schedule, draw, settingsOpen]);

    return (
        <div
            ref={containerRef}
            aria-hidden
            className="studio-dot-bg"
        >
            <canvas ref={canvasRef} />
        </div>
    );
}

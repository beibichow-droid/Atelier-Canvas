import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { ArrowUp, Footprints, Pause, RotateCw, Sparkles, Unlock } from 'lucide-react';
import { tUi } from '../../i18n/uiLanguage';
import {
    classifyActionMotion,
    frameDisplayLabel,
    SPRITE_HOP_FRAME_KEYS,
    type SpriteHopFrameKey,
    type SpriteHopFrameMode,
    type SpriteHopStageBackdrop,
    type SpriteHopView,
} from './spriteHop';
import {
    createInitialStageState,
    FIXED_DT,
    renderStageFrame,
    screenToWorld,
    stepStageState,
    triggerStageAction,
    type StageInputState,
    type StageSpriteImages,
} from './testStageEngine';

const BACKDROPS: ReadonlyArray<{ id: SpriteHopStageBackdrop; label: string }> = [
    { id: 'studio', label: '工作室' },
    { id: 'checker', label: '透明棋盘' },
    { id: 'dark', label: '深色' },
];

export function SpriteHopStage({
    active,
    view,
    frameMode,
    actionLabel,
    pixelated,
    backdrop,
    onBackdropChange,
    frameUrls,
    tweenWalkUrls,
    pinnedFrame,
    onUnpinFrame,
    hasGeneratedFrames,
}: {
    active: boolean;
    view: SpriteHopView;
    frameMode: SpriteHopFrameMode;
    actionLabel: string;
    pixelated: boolean;
    backdrop: SpriteHopStageBackdrop;
    onBackdropChange: (value: SpriteHopStageBackdrop) => void;
    frameUrls: Partial<Record<SpriteHopFrameKey, string>>;
    tweenWalkUrls?: string[];
    pinnedFrame: SpriteHopFrameKey | null;
    onUnpinFrame: () => void;
    hasGeneratedFrames: boolean;
}) {
    const wrapRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const stateRef = useRef(createInitialStageState(view, backdrop, classifyActionMotion(actionLabel), pixelated, frameMode));
    const inputRef = useRef<StageInputState>({ left: false, right: false, up: false, down: false });
    const spritesRef = useRef<StageSpriteImages>({});
    const [autoWalk, setAutoWalk] = useState(true);

    const actionMotion = classifyActionMotion(actionLabel);

    useEffect(() => {
        const s = stateRef.current;
        if (s.view !== view) {
            s.view = view;
            s.x = 0;
            s.y = 0;
            s.vx = 0;
            s.vy = 0;
            s.clickTarget = null;
        }
        s.frameMode = frameMode;
        s.backdrop = backdrop;
        s.actionMotion = actionMotion;
        s.pixelated = pixelated;
        s.pinnedFrame = pinnedFrame;
    }, [view, frameMode, backdrop, actionMotion, pixelated, pinnedFrame]);

    useEffect(() => {
        let cancelled = false;
        const entries = SPRITE_HOP_FRAME_KEYS.filter(k => Boolean(frameUrls[k]));
        if (!entries.length) {
            spritesRef.current = { tweenWalk: spritesRef.current.tweenWalk };
            return;
        }
        const loaded: Partial<Record<SpriteHopFrameKey, HTMLImageElement>> = {};
        for (const key of entries) {
            const url = frameUrls[key]!;
            const img = new Image();
            img.decoding = 'async';
            img.onload = () => {
                if (cancelled) return;
                loaded[key] = img;
                spritesRef.current = { ...spritesRef.current, ...loaded };
            };
            img.src = url;
        }
        return () => { cancelled = true; };
    }, [frameUrls.idle, frameUrls.walk1, frameUrls.walk2, frameUrls.walk3, frameUrls.walk4, frameUrls.action]);

    useEffect(() => {
        let cancelled = false;
        if (!tweenWalkUrls || !tweenWalkUrls.length) {
            spritesRef.current = { ...spritesRef.current, tweenWalk: undefined };
            return;
        }
        const imgs: Array<HTMLImageElement | null> = Array.from({ length: tweenWalkUrls.length }, () => null);
        let ready = 0;
        tweenWalkUrls.forEach((url, idx) => {
            const img = new Image();
            img.decoding = 'async';
            img.onload = () => {
                if (cancelled) return;
                imgs[idx] = img;
                ready++;
                if (ready === tweenWalkUrls.length) {
                    spritesRef.current = { ...spritesRef.current, tweenWalk: imgs.filter((v): v is HTMLImageElement => Boolean(v)) };
                }
            };
            img.src = url;
        });
        return () => { cancelled = true; };
    }, [tweenWalkUrls]);

    useEffect(() => {
        if (!active) return;
        const onKeyDown = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)) return;
            const key = event.key.toLowerCase();
            if (key === 'arrowleft' || key === 'a') { inputRef.current.left = true; setAutoWalk(false); }
            else if (key === 'arrowright' || key === 'd') { inputRef.current.right = true; setAutoWalk(false); }
            else if (key === 'arrowup' || key === 'w') { inputRef.current.up = true; setAutoWalk(false); }
            else if (key === 'arrowdown' || key === 's') { inputRef.current.down = true; setAutoWalk(false); }
            else if (event.code === 'Space') {
                event.preventDefault();
                if (stateRef.current.pinnedFrame) onUnpinFrame();
                triggerStageAction(stateRef.current);
            }
        };
        const onKeyUp = (event: KeyboardEvent) => {
            const key = event.key.toLowerCase();
            if (key === 'arrowleft' || key === 'a') inputRef.current.left = false;
            else if (key === 'arrowright' || key === 'd') inputRef.current.right = false;
            else if (key === 'arrowup' || key === 'w') inputRef.current.up = false;
            else if (key === 'arrowdown' || key === 's') inputRef.current.down = false;
        };
        const clearKeys = () => {
            inputRef.current = { left: false, right: false, up: false, down: false };
        };
        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('keyup', onKeyUp);
        window.addEventListener('blur', clearKeys);
        return () => {
            window.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('keyup', onKeyUp);
            window.removeEventListener('blur', clearKeys);
        };
    }, [active, onUnpinFrame]);

    useEffect(() => {
        if (!active) return;
        const wrap = wrapRef.current;
        const canvas = canvasRef.current;
        if (!wrap || !canvas) return;

        let width = Math.max(300, wrap.clientWidth);
        let height = Math.max(260, wrap.clientHeight);
        const resize = () => {
            width = Math.max(300, wrap.clientWidth);
            height = Math.max(260, wrap.clientHeight);
            const dpr = Math.min(2, window.devicePixelRatio || 1);
            canvas.width = Math.round(width * dpr);
            canvas.height = Math.round(height * dpr);
            const ctx = canvas.getContext('2d');
            if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        };
        resize();
        const observer = new ResizeObserver(resize);
        observer.observe(wrap);

        let raf = 0;
        let lastTime = performance.now();
        let accumulator = 0;
        const tick = (now: number) => {
            const elapsed = Math.min(0.08, Math.max(0, (now - lastTime) / 1000));
            lastTime = now;
            accumulator += elapsed;
            while (accumulator >= FIXED_DT) {
                stepStageState(stateRef.current, inputRef.current, FIXED_DT);
                accumulator -= FIXED_DT;
            }
            const ctx = canvas.getContext('2d');
            if (ctx) {
                renderStageFrame(ctx, stateRef.current, spritesRef.current, width, height);
            }
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => {
            cancelAnimationFrame(raf);
            observer.disconnect();
        };
    }, [active]);

    const handleStagePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const sx = event.clientX - rect.left;
        const sy = event.clientY - rect.top;
        const world = screenToWorld(stateRef.current.view, sx, sy, rect.width, rect.height);
        if (stateRef.current.pinnedFrame) onUnpinFrame();
        stateRef.current.autoWalk = false;
        setAutoWalk(false);
        stateRef.current.clickTarget = world;
        stateRef.current.targetMarker = { x: world.x, y: world.y, age: 0 };
    };

    const toggleAutoWalk = () => {
        if (stateRef.current.pinnedFrame) onUnpinFrame();
        const next = !stateRef.current.autoWalk;
        stateRef.current.autoWalk = next;
        stateRef.current.clickTarget = null;
        setAutoWalk(next);
    };

    const runAction = () => {
        if (stateRef.current.pinnedFrame) onUnpinFrame();
        triggerStageAction(stateRef.current);
    };

    const ActionIcon = actionMotion === 'spin' ? RotateCw : actionMotion === 'jump' ? ArrowUp : Sparkles;

    return (
        <div ref={wrapRef} className={`sh-stage-shell is-backdrop-${backdrop}`}>
            <canvas
                ref={canvasRef}
                className="sh-stage-canvas"
                aria-label={tUi('涂鸦精灵 60fps 互动试玩舞台')}
                onPointerDown={handleStagePointerDown}
            />

            <div className="sh-stage-top">
                {!hasGeneratedFrames && (
                    <span className="sh-stage-badge">{tUi('示例预览 · 上传或涂鸦后生成你的角色')}</span>
                )}
                {hasGeneratedFrames && tweenWalkUrls && tweenWalkUrls.length > 0 && !pinnedFrame && (
                    <span className="sh-stage-badge is-tween">
                        {tUi('光流补帧已启用 · {0} 帧丝滑走路', tweenWalkUrls.length)}
                    </span>
                )}
                {pinnedFrame && (
                    <button type="button" className="sh-stage-pill" onClick={onUnpinFrame}>
                        <Unlock size={12} />
                        {tUi('正在定格查看：{0}（点此恢复试玩）', frameDisplayLabel(pinnedFrame, actionLabel, frameMode))}
                    </button>
                )}
                <div className="sh-backdrop-switch" role="group" aria-label={tUi('舞台背景切换')}>
                    {BACKDROPS.map(item => (
                        <button
                            key={item.id}
                            type="button"
                            aria-pressed={backdrop === item.id}
                            onClick={() => onBackdropChange(item.id)}
                        >
                            {tUi(item.label)}
                        </button>
                    ))}
                </div>
            </div>

            <div className="sh-stage-controls">
                <button
                    type="button"
                    className={`sh-control-btn${autoWalk && !pinnedFrame ? ' is-active' : ''}`}
                    onClick={toggleAutoWalk}
                >
                    {autoWalk && !pinnedFrame ? <Pause size={13} /> : <Footprints size={13} />}
                    {tUi(autoWalk && !pinnedFrame ? '暂停巡逻' : '自动行走')}
                </button>
                <button type="button" className="sh-control-btn is-action" onClick={runAction}>
                    <ActionIcon size={13} />
                    {actionLabel}
                </button>
                <span className="sh-stage-keys">{tUi('WASD / 方向键移动 · 点击地面寻路 · 空格动作')}</span>
            </div>
        </div>
    );
}

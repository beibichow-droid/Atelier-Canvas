import {
    walkCycleKeysForMode,
    type SpriteHopActionMotion,
    type SpriteHopFrameKey,
    type SpriteHopFrameMode,
    type SpriteHopStageBackdrop,
    type SpriteHopView,
} from './spriteHop';

export const FIXED_DT = 1 / 60;

/** Original Sprite Hop 4-beat walk cycle: uses `idle` as the passing pose between stride A and stride B. */
export const WALK_SEQUENCE: readonly SpriteHopFrameKey[] = ['walk1', 'idle', 'walk2', 'idle'] as const;
export const WALK_CADENCE = 7.4;

export type StageSpriteImages = Partial<Record<SpriteHopFrameKey, HTMLImageElement | HTMLCanvasElement>> & {
    tweenWalk?: Array<HTMLImageElement | HTMLCanvasElement>;
};

export type StageInputState = {
    left: boolean;
    right: boolean;
    up: boolean;
    down: boolean;
};

export type StageTargetMarker = {
    x: number;
    y: number;
    age: number;
};

export type StageState = {
    view: SpriteHopView;
    frameMode: SpriteHopFrameMode;
    backdrop: SpriteHopStageBackdrop;
    actionMotion: SpriteHopActionMotion;
    pixelated: boolean;
    /** World coordinates: platformer uses x in [-1,1], isometric x/y in [-0.84,0.84], top-down x/y in [-1,1]. */
    x: number;
    y: number;
    vx: number;
    vy: number;
    facing: 1 | -1;
    walkPhase: number;
    autoWalk: boolean;
    patrolDir: 1 | -1;
    patrolTimer: number;
    patrolPause: number;
    clickTarget: { x: number; y: number } | null;
    targetMarker: StageTargetMarker | null;
    /** Action physics */
    actionTimer: number;
    actionDuration: number;
    hopZ: number;
    spinAngle: number;
    scaleY: number;
    scaleYVel: number;
    /** When non-null, stage freezes onto this exact frame for inspection. */
    pinnedFrame: SpriteHopFrameKey | null;
    /** Idle breathing clock */
    clock: number;
};

export function createInitialStageState(
    view: SpriteHopView = 'platformer',
    backdrop: SpriteHopStageBackdrop = 'studio',
    actionMotion: SpriteHopActionMotion = 'jump',
    pixelated = false,
    frameMode: SpriteHopFrameMode = '4',
): StageState {
    return {
        view,
        frameMode,
        backdrop,
        actionMotion,
        pixelated,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        facing: 1,
        walkPhase: 0,
        autoWalk: true,
        patrolDir: 1,
        patrolTimer: 0,
        patrolPause: 0,
        clickTarget: null,
        targetMarker: null,
        actionTimer: 0,
        actionDuration: 0.56,
        hopZ: 0,
        spinAngle: 0,
        scaleY: 1,
        scaleYVel: 0,
        pinnedFrame: null,
        clock: 0,
    };
}

export function triggerStageAction(state: StageState): void {
    state.pinnedFrame = null;
    state.actionDuration = state.actionMotion === 'jump' ? 0.54 : state.actionMotion === 'spin' ? 0.48 : 0.52;
    state.actionTimer = state.actionDuration;
    state.scaleY = state.actionMotion === 'jump' ? 0.82 : 0.88;
    state.scaleYVel = state.actionMotion === 'jump' ? 4.4 : 3.2;
}

export function clampWorldPos(view: SpriteHopView, x: number, y: number): { x: number; y: number } {
    if (view === 'platformer') {
        return { x: Math.max(-0.92, Math.min(0.92, x)), y: 0 };
    }
    if (view === 'isometric') {
        return {
            x: Math.max(-0.84, Math.min(0.84, x)),
            y: Math.max(-0.84, Math.min(0.84, y)),
        };
    }
    return {
        x: Math.max(-0.92, Math.min(0.92, x)),
        y: Math.max(-0.82, Math.min(0.82, y)),
    };
}

export function worldToScreen(
    view: SpriteHopView,
    wx: number,
    wy: number,
    width: number,
    height: number,
): { sx: number; sy: number; groundScale: number } {
    const cx = width * 0.5;
    if (view === 'platformer') {
        const span = Math.min(width * 0.39, 260);
        const groundY = height * 0.76;
        return { sx: cx + wx * span, sy: groundY, groundScale: 1 };
    }
    if (view === 'isometric') {
        const halfW = Math.min(width * 0.38, 250);
        const halfH = Math.min(height * 0.25, 118);
        const cy = height * 0.64;
        const sx = cx + (wx - wy) * halfW * 0.58;
        const sy = cy + (wx + wy) * halfH * 0.58;
        const depthScale = 0.92 + (wx + wy + 1.68) / 3.36 * 0.16;
        return { sx, sy, groundScale: depthScale };
    }
    const halfW = Math.min(width * 0.36, 235);
    const halfH = Math.min(height * 0.26, 115);
    const cy = height * 0.61;
    const sx = cx + wx * halfW;
    const sy = cy + wy * halfH;
    const depthScale = 0.92 + (wy + 0.82) / 1.64 * 0.14;
    return { sx, sy, groundScale: depthScale };
}

export function screenToWorld(
    view: SpriteHopView,
    sx: number,
    sy: number,
    width: number,
    height: number,
): { x: number; y: number } {
    const cx = width * 0.5;
    if (view === 'platformer') {
        const span = Math.min(width * 0.39, 260);
        return clampWorldPos(view, (sx - cx) / Math.max(1, span), 0);
    }
    if (view === 'isometric') {
        const halfW = Math.min(width * 0.38, 250) * 0.58;
        const halfH = Math.min(height * 0.25, 118) * 0.58;
        const cy = height * 0.64;
        const dx = (sx - cx) / Math.max(1, halfW);
        const dy = (sy - cy) / Math.max(1, halfH);
        const wx = (dx + dy) * 0.5;
        const wy = (dy - dx) * 0.5;
        return clampWorldPos(view, wx, wy);
    }
    const halfW = Math.min(width * 0.36, 235);
    const halfH = Math.min(height * 0.26, 115);
    const cy = height * 0.61;
    return clampWorldPos(view, (sx - cx) / Math.max(1, halfW), (sy - cy) / Math.max(1, halfH));
}

export function stepStageState(state: StageState, input: StageInputState, dt = FIXED_DT): void {
    state.clock += dt;

    const moveSpeed = state.view === 'platformer' ? 0.68 : 0.74;
    let dx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    let dy = state.view === 'platformer' ? 0 : (input.down ? 1 : 0) - (input.up ? 1 : 0);

    if (dx !== 0 || dy !== 0) {
        state.pinnedFrame = null;
        state.clickTarget = null;
        state.autoWalk = false;
        if (state.view === 'isometric') {
            // Convert screen-aligned arrows to isometric world axes.
            const isoX = dx + dy;
            const isoY = dy - dx;
            const len = Math.hypot(isoX, isoY) || 1;
            dx = isoX / len;
            dy = isoY / len;
        } else {
            const len = Math.hypot(dx, dy) || 1;
            dx /= len;
            dy /= len;
        }
        state.vx = dx * moveSpeed;
        state.vy = dy * moveSpeed;
    } else if (state.clickTarget && !state.pinnedFrame) {
        const tx = state.clickTarget.x - state.x;
        const ty = state.view === 'platformer' ? 0 : state.clickTarget.y - state.y;
        const dist = Math.hypot(tx, ty);
        if (dist < 0.03) {
            state.x = state.clickTarget.x;
            if (state.view !== 'platformer') state.y = state.clickTarget.y;
            state.vx = 0;
            state.vy = 0;
            state.clickTarget = null;
        } else {
            state.vx = (tx / dist) * moveSpeed * 1.08;
            state.vy = (ty / dist) * moveSpeed * 1.08;
        }
    } else if (state.autoWalk && !state.pinnedFrame) {
        if (state.patrolPause > 0) {
            state.patrolPause = Math.max(0, state.patrolPause - dt);
            state.vx *= 0.8;
            state.vy *= 0.8;
        } else {
            state.patrolTimer += dt;
            if (state.view === 'platformer') {
                state.vx = state.patrolDir * moveSpeed * 0.62;
                state.vy = 0;
                if ((state.patrolDir > 0 && state.x >= 0.68) || (state.patrolDir < 0 && state.x <= -0.68)) {
                    state.patrolDir = state.patrolDir > 0 ? -1 : 1;
                    state.patrolPause = 0.55;
                    if (state.actionTimer <= 0 && Math.floor(state.clock) % 2 === 0) {
                        triggerStageAction(state);
                    }
                }
            } else {
                // Smooth figure-eight / diamond patrol
                const t = state.patrolTimer * 0.72;
                const targetX = Math.sin(t) * 0.54;
                const targetY = Math.sin(t * 2) * 0.34;
                const tx = targetX - state.x;
                const ty = targetY - state.y;
                const dist = Math.hypot(tx, ty) || 1;
                state.vx = (tx / dist) * Math.min(moveSpeed * 0.62, dist * 2.4);
                state.vy = (ty / dist) * Math.min(moveSpeed * 0.62, dist * 2.4);
                if (state.patrolTimer > 4.2 && state.actionTimer <= 0) {
                    state.patrolTimer = 0;
                    triggerStageAction(state);
                }
            }
        }
    } else {
        state.vx *= 0.76;
        state.vy *= 0.76;
        if (Math.abs(state.vx) < 0.004) state.vx = 0;
        if (Math.abs(state.vy) < 0.004) state.vy = 0;
    }

    const next = clampWorldPos(state.view, state.x + state.vx * dt, state.y + state.vy * dt);
    state.x = next.x;
    state.y = next.y;

    // Determine screen-horizontal velocity for facing flip.
    const screenVx = state.view === 'isometric' ? state.vx - state.vy : state.vx;
    if (Math.abs(screenVx) > 0.03) {
        state.facing = screenVx >= 0 ? 1 : -1;
    }

    const speed = Math.hypot(state.vx, state.vy);
    if (speed > 0.04 && !state.pinnedFrame) {
        state.walkPhase += dt * WALK_CADENCE;
    } else {
        state.walkPhase = 0;
    }

    // Action arc & spin & spring squash-stretch
    const wasActive = state.actionTimer > 0;
    if (state.actionTimer > 0) {
        state.actionTimer = Math.max(0, state.actionTimer - dt);
        const progress = 1 - state.actionTimer / Math.max(0.01, state.actionDuration);
        if (state.actionMotion === 'jump') {
            state.hopZ = Math.sin(progress * Math.PI) * 68;
            state.spinAngle = 0;
        } else if (state.actionMotion === 'spin') {
            state.hopZ = Math.sin(progress * Math.PI) * 26;
            state.spinAngle = progress * Math.PI * 2 * state.facing;
        } else {
            state.hopZ = Math.sin(progress * Math.PI) * 14;
            state.spinAngle = 0;
        }
        if (state.actionTimer === 0 && wasActive) {
            state.hopZ = 0;
            state.spinAngle = 0;
            // Landing cushion squash
            state.scaleY = 0.84;
            state.scaleYVel = 2.6;
        }
    } else {
        state.hopZ = 0;
        state.spinAngle = 0;
    }

    // Damped spring toward scaleY = 1
    const stiffness = 190;
    const damping = 16;
    const force = (1 - state.scaleY) * stiffness - state.scaleYVel * damping;
    state.scaleYVel += force * dt;
    state.scaleY = Math.max(0.68, Math.min(1.32, state.scaleY + state.scaleYVel * dt));

    if (state.targetMarker) {
        state.targetMarker.age += dt;
        if (state.targetMarker.age > 0.65) {
            state.targetMarker = null;
        }
    }
}

export function activeStageFrameKey(state: StageState): SpriteHopFrameKey {
    if (state.pinnedFrame) return state.pinnedFrame;
    if (state.actionTimer > 0) return 'action';
    const speed = Math.hypot(state.vx, state.vy);
    if (speed > 0.04) {
        const seq = walkCycleKeysForMode(state.frameMode);
        const idx = Math.floor(state.walkPhase) % seq.length;
        return seq[idx];
    }
    return 'idle';
}

function drawBackdrop(ctx: CanvasRenderingContext2D, state: StageState, width: number, height: number): void {
    if (state.backdrop === 'checker') {
        const tile = 16;
        ctx.fillStyle = '#e4e7ec';
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = '#cfd5df';
        for (let y = 0; y < height; y += tile) {
            for (let x = ((y / tile) % 2) * tile; x < width; x += tile * 2) {
                ctx.fillRect(x, y, tile, tile);
            }
        }
        return;
    }

    if (state.backdrop === 'dark') {
        const grad = ctx.createLinearGradient(0, 0, 0, height);
        grad.addColorStop(0, '#16181f');
        grad.addColorStop(1, '#101217');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
        return;
    }

    // Studio soft warm-neutral backdrop
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, '#f4f2ec');
    grad.addColorStop(0.68, '#ebe7de');
    grad.addColorStop(1, '#e1dcd0');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
}

function drawGroundGuides(ctx: CanvasRenderingContext2D, state: StageState, width: number, height: number): void {
    const isDark = state.backdrop === 'dark';
    const stroke = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(26,30,42,0.12)';
    const fill = isDark ? 'rgba(255,255,255,0.035)' : 'rgba(26,30,42,0.04)';

    ctx.save();
    ctx.strokeStyle = stroke;
    ctx.fillStyle = fill;
    ctx.lineWidth = 1.25;

    if (state.view === 'platformer') {
        const groundY = Math.round(height * 0.76) + 0.5;
        ctx.beginPath();
        ctx.moveTo(width * 0.08, groundY);
        ctx.lineTo(width * 0.92, groundY);
        ctx.stroke();

        // Subtle distance ticks
        const span = Math.min(width * 0.39, 260);
        for (let i = -4; i <= 4; i++) {
            const tx = width * 0.5 + (i / 4) * span;
            ctx.beginPath();
            ctx.moveTo(tx, groundY);
            ctx.lineTo(tx, groundY + (i === 0 ? 7 : 4));
            ctx.stroke();
        }
    } else if (state.view === 'isometric') {
        const pTop = worldToScreen('isometric', -0.88, -0.88, width, height);
        const pRight = worldToScreen('isometric', 0.88, -0.88, width, height);
        const pBottom = worldToScreen('isometric', 0.88, 0.88, width, height);
        const pLeft = worldToScreen('isometric', -0.88, 0.88, width, height);

        ctx.beginPath();
        ctx.moveTo(pTop.sx, pTop.sy);
        ctx.lineTo(pRight.sx, pRight.sy);
        ctx.lineTo(pBottom.sx, pBottom.sy);
        ctx.lineTo(pLeft.sx, pLeft.sy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // 4x4 isometric grid lines
        for (let step = -0.44; step <= 0.45; step += 0.44) {
            const a = worldToScreen('isometric', step, -0.88, width, height);
            const b = worldToScreen('isometric', step, 0.88, width, height);
            ctx.beginPath();
            ctx.moveTo(a.sx, a.sy);
            ctx.lineTo(b.sx, b.sy);
            ctx.stroke();

            const c = worldToScreen('isometric', -0.88, step, width, height);
            const d = worldToScreen('isometric', 0.88, step, width, height);
            ctx.beginPath();
            ctx.moveTo(c.sx, c.sy);
            ctx.lineTo(d.sx, d.sy);
            ctx.stroke();
        }
    } else {
        const topLeft = worldToScreen('top-down', -0.92, -0.82, width, height);
        const bottomRight = worldToScreen('top-down', 0.92, 0.82, width, height);
        const rw = bottomRight.sx - topLeft.sx;
        const rh = bottomRight.sy - topLeft.sy;
        ctx.beginPath();
        ctx.roundRect(topLeft.sx, topLeft.sy, rw, rh, 14);
        ctx.fill();
        ctx.stroke();

        // Crosshair subtle floor grid
        for (let i = 1; i < 4; i++) {
            const gx = topLeft.sx + (rw * i) / 4;
            ctx.beginPath();
            ctx.moveTo(gx, topLeft.sy);
            ctx.lineTo(gx, bottomRight.sy);
            ctx.stroke();
        }
        for (let j = 1; j < 3; j++) {
            const gy = topLeft.sy + (rh * j) / 3;
            ctx.beginPath();
            ctx.moveTo(topLeft.sx, gy);
            ctx.lineTo(bottomRight.sx, gy);
            ctx.stroke();
        }
    }
    ctx.restore();
}

function drawProceduralDemoSprite(
    ctx: CanvasRenderingContext2D,
    frameKey: SpriteHopFrameKey,
    clock: number,
): void {
    // Charming built-in teacup-crab-inspired demo sprite so the stage is immediately alive before generation.
    const stride = frameKey === 'walk1' ? -1 : frameKey === 'walk2' ? 1 : 0;
    const isAction = frameKey === 'action';
    const bob = frameKey === 'idle' ? Math.sin(clock * 4) * 2 : 0;

    ctx.save();
    ctx.translate(0, bob);

    // Legs
    ctx.strokeStyle = '#c84b3a';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    const legOffsets = [-24, -10, 10, 24];
    legOffsets.forEach((lx, idx) => {
        const swing = stride * (idx % 2 === 0 ? 7 : -7);
        const lift = isAction ? -8 : Math.abs(swing) * 0.3;
        ctx.beginPath();
        ctx.moveTo(lx, -22);
        ctx.lineTo(lx + swing, -6 - lift);
        ctx.stroke();
    });

    // Teacup shell body
    ctx.fillStyle = '#f8f6f0';
    ctx.strokeStyle = '#2d3240';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(-34, -56);
    ctx.quadraticCurveTo(-34, -18, 0, -18);
    ctx.quadraticCurveTo(34, -18, 34, -56);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cup handle
    ctx.beginPath();
    ctx.arc(-36, -40, 11, Math.PI * 0.48, Math.PI * 1.52);
    ctx.stroke();

    // Decorative teal band
    ctx.fillStyle = '#209c96';
    ctx.fillRect(-30, -50, 60, 8);

    // Cute crab head peeking out
    ctx.fillStyle = '#e85d56';
    ctx.beginPath();
    ctx.arc(4, -64, 21, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Eyes
    ctx.fillStyle = '#1b1d24';
    ctx.beginPath();
    ctx.arc(-2, -73, 3.6, 0, Math.PI * 2);
    ctx.arc(14, -73, 3.6, 0, Math.PI * 2);
    ctx.fill();

    // Claws
    ctx.fillStyle = '#e85d56';
    const clawLift = isAction ? -18 : stride * 5;
    ctx.beginPath();
    ctx.arc(32, -56 + clawLift, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
}

export function renderStageFrame(
    ctx: CanvasRenderingContext2D,
    state: StageState,
    sprites: StageSpriteImages,
    width: number,
    height: number,
): void {
    drawBackdrop(ctx, state, width, height);
    drawGroundGuides(ctx, state, width, height);

    // Target click ripple
    if (state.targetMarker) {
        const pt = worldToScreen(state.view, state.targetMarker.x, state.targetMarker.y, width, height);
        const t = state.targetMarker.age / 0.65;
        ctx.save();
        ctx.strokeStyle = state.backdrop === 'dark'
            ? `rgba(125, 211, 252, ${Math.max(0, 1 - t)})`
            : `rgba(32, 156, 150, ${Math.max(0, 1 - t)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(pt.sx, pt.sy, 8 + t * 24, (8 + t * 24) * (state.view === 'platformer' ? 0.3 : 0.55), 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    }

    const pos = worldToScreen(state.view, state.x, state.y, width, height);
    const frameKey = activeStageFrameKey(state);
    const isMoving = Math.hypot(state.vx, state.vy) > 0.04;
    const tweenFrames = sprites.tweenWalk;
    let activeImage: HTMLImageElement | HTMLCanvasElement | undefined;
    if (
        isMoving
        && !state.pinnedFrame
        && state.actionTimer <= 0
        && tweenFrames
        && tweenFrames.length >= 4
    ) {
        // Keep exact same stride cycle duration (4 beats at WALK_CADENCE = 0.54s) across 8 or 12 interpolated frames.
        const cyclePos = ((state.walkPhase / 4) % 1 + 1) % 1;
        const tweenIdx = Math.min(tweenFrames.length - 1, Math.floor(cyclePos * tweenFrames.length));
        activeImage = tweenFrames[tweenIdx];
    } else {
        activeImage = sprites[frameKey] || sprites.idle;
    }

    // Soft contact shadow on ground
    const hopFactor = Math.max(0.45, 1 - state.hopZ / 130);
    const shadowRx = 34 * pos.groundScale * hopFactor;
    const shadowRy = (state.view === 'platformer' ? 7 : 11) * pos.groundScale * hopFactor;
    ctx.save();
    ctx.fillStyle = state.backdrop === 'dark'
        ? `rgba(0, 0, 0, ${0.42 * hopFactor})`
        : `rgba(24, 28, 38, ${0.18 * hopFactor})`;
    ctx.beginPath();
    ctx.ellipse(pos.sx, pos.sy + 2, shadowRx, shadowRy, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Draw sprite with facing, squash-stretch, hopZ, spinAngle
    const scaleX = 1 / Math.sqrt(Math.max(0.6, state.scaleY));
    const idleBreath = !state.pinnedFrame && !isMoving && state.actionTimer <= 0
        ? 1 + Math.sin(state.clock * 2.8) * 0.014
        : 1;
    // Match original Sprite Hop: gentle bounce when Beat 2 walk frames are still streaming in,
    // plus subtle 2px passing-pose lift on `idle` beats in 4-frame mode (not needed for 6-frame or optical-flow).
    const missingWalkFrames = !sprites.walk1 && !sprites.walk2 && !(tweenFrames && tweenFrames.length);
    const usingTween = Boolean(isMoving && !state.pinnedFrame && state.actionTimer <= 0 && tweenFrames && tweenFrames.length >= 4);
    const walkBob = isMoving && !state.actionTimer && !state.pinnedFrame
        ? (missingWalkFrames
            ? Math.abs(Math.sin(state.walkPhase * Math.PI * 0.5)) * 5
            : !usingTween && state.frameMode === '4' && frameKey === 'idle' ? 2.2 : 0)
        : 0;
    const drawSize = Math.min(width, height) * 0.42 * pos.groundScale;

    ctx.save();
    ctx.translate(pos.sx, pos.sy - state.hopZ - walkBob);
    if (state.spinAngle) {
        ctx.translate(0, -drawSize * 0.45);
        ctx.rotate(state.spinAngle);
        ctx.translate(0, drawSize * 0.45);
    }
    ctx.scale(state.facing * scaleX, state.scaleY * idleBreath);
    ctx.imageSmoothingEnabled = !state.pixelated;
    ctx.imageSmoothingQuality = 'high';

    if (activeImage) {
        // Align foot baseline (240/256) directly to ground origin y = 0
        const footRatio = frameKey === 'action' && state.actionMotion === 'jump' ? 232 / 256 : 240 / 256;
        ctx.drawImage(activeImage, -drawSize * 0.5, -drawSize * footRatio, drawSize, drawSize);
    } else {
        const demoScale = drawSize / 140;
        ctx.scale(demoScale, demoScale);
        drawProceduralDemoSprite(ctx, frameKey, state.clock);
    }
    ctx.restore();
}

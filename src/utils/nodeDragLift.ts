/**
 * 单节点拖动的抬起 / 下落。
 * 模型与即梦画布一致：内层 perspective + translate3d + rotate + scale，阴影由 z 推导，
 * 振幅 0.32，rAF 插值，收敛后停帧，will-change 用完即删。
 * 不写在 .node-wrapper 上——那一层的 transform 是跟手位移。
 */

import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'qiaodoumayi_node_drag_lift_enabled';

function readStoredNodeDragLiftEnabled(): boolean {
    try {
        return localStorage.getItem(STORAGE_KEY) !== 'false';
    } catch {
        return true;
    }
}

let nodeDragLiftEnabled = readStoredNodeDragLiftEnabled();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};
const getNodeDragLiftEnabled = () => nodeDragLiftEnabled;

export function useNodeDragLiftEnabled(): boolean {
    return useSyncExternalStore(subscribe, getNodeDragLiftEnabled, getNodeDragLiftEnabled);
}

const REST = Object.freeze({
    effectStrength: 0,
    rotateX: 0,
    rotateY: 0,
    rotateZ: 0,
    scale: 1,
    x: 0,
    y: 0,
    z: 0,
});

type Motion = {
    effectStrength: number;
    rotateX: number;
    rotateY: number;
    rotateZ: number;
    scale: number;
    x: number;
    y: number;
    z: number;
};

const AMPLITUDE = 0.32;
const OWNED = ['box-shadow', 'transform', 'transform-origin', 'transition', 'will-change'] as const;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const num = (v: number, digits: number) => Number(v.toFixed(digits)).toString();

export function buildLiftTarget(tx: number, ty: number, previewVelocityX: number): Motion {
    return {
        effectStrength: 1,
        rotateX: -(6.5 * ty),
        rotateY: 7.5 * tx + clamp(0.012 * previewVelocityX, -1.6, 1.6),
        rotateZ: -(tx * ty * 1.5),
        scale: 1.024,
        x: 7 * tx,
        y: 6 * ty,
        z: 22,
    };
}

export function scaleAmplitude(m: Motion, k: number): Motion {
    return {
        effectStrength: m.effectStrength,
        rotateX: m.rotateX * k,
        rotateY: m.rotateY * k,
        rotateZ: m.rotateZ * k,
        scale: 1 + (m.scale - 1) * k,
        x: m.x * k,
        y: m.y * k,
        z: m.z * k,
    };
}

const LERP = {
    effectStrength: 0.2,
    rotateX: 0.2,
    rotateY: 0.2,
    rotateZ: 0.2,
    scale: 0.18,
    x: 0.18,
    y: 0.18,
    z: 0.16,
} as const;

export function lerpMotion(cur: Motion, target: Motion): Motion {
    return {
        effectStrength: cur.effectStrength + (target.effectStrength - cur.effectStrength) * LERP.effectStrength,
        rotateX: cur.rotateX + (target.rotateX - cur.rotateX) * LERP.rotateX,
        rotateY: cur.rotateY + (target.rotateY - cur.rotateY) * LERP.rotateY,
        rotateZ: cur.rotateZ + (target.rotateZ - cur.rotateZ) * LERP.rotateZ,
        scale: cur.scale + (target.scale - cur.scale) * LERP.scale,
        x: cur.x + (target.x - cur.x) * LERP.x,
        y: cur.y + (target.y - cur.y) * LERP.y,
        z: cur.z + (target.z - cur.z) * LERP.z,
    };
}

export function liftConverged(cur: Motion, target: Motion): boolean {
    return Math.abs(cur.effectStrength - target.effectStrength) <= 0.08
        && Math.abs(cur.x - target.x) <= 0.08
        && Math.abs(cur.y - target.y) <= 0.08
        && Math.abs(cur.z - target.z) <= 0.08
        && Math.abs(cur.rotateX - target.rotateX) <= 0.08
        && Math.abs(cur.rotateY - target.rotateY) <= 0.08
        && Math.abs(cur.rotateZ - target.rotateZ) <= 0.08
        && Math.abs(cur.scale - target.scale) <= 0.002;
}

export function liftTransform(m: Motion): string {
    return `perspective(760px) translate3d(${num(m.x, 3)}px, ${num(m.y, 3)}px, ${num(m.z, 3)}px) rotateX(${num(m.rotateX, 3)}deg) rotateY(${num(m.rotateY, 3)}deg) rotateZ(${num(m.rotateZ, 3)}deg) scale(${num(m.scale, 4)})`;
}

export function liftShadow(m: Motion): string {
    return `${num(-0.28 * m.x, 3)}px ${num(10 + 0.5 * m.z, 3)}px ${num(22 + 0.9 * m.z, 3)}px rgba(0, 0, 0, ${num(0.24 + 0.006 * m.z, 3)})`;
}

/** 指针在节点中心时，拖动振幅下的抬起态。 */
export function nodeLiftAtCenter(): Motion {
    return scaleAmplitude(buildLiftTarget(0, 0, 0), AMPLITUDE);
}

export function liftSettleFrames(from: number, to: number): number {
    let z = from;
    let n = 0;
    while (Math.abs(z - to) > 0.08 && n < 80) {
        z += (to - z) * LERP.z;
        n += 1;
    }
    return n;
}

function prefersReducedMotion(win: Window | null | undefined): boolean {
    try {
        return win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    } catch {
        return false;
    }
}

function skipWillChange(surface: HTMLElement): boolean {
    const wrapper = surface.closest('.node-wrapper');
    if (!wrapper) return false;
    return wrapper.getAttribute('data-node-type') === 'input-image'
        || wrapper.getAttribute('data-upload-shell-cover') === 'true';
}

/**
 * 按下时布局刚为命中测试算完，读尺寸几乎免费；到第一帧移动时拖动类名已把样式标脏，
 * 再读会强制整页样式+布局（实测约 5ms，正好压在起手那一帧）。
 */
let primed: { nodeId: string; rect: DOMRect; at: number } | null = null;
const PRIMED_TTL_MS = 1500;

// 按下后节点会从轻壳换成完整壳，抬起层是新元素；尺寸不变，按节点 id 对上即可。
function takePrimedBounds(surface: HTMLElement): DOMRect | null {
    const p = primed;
    primed = null;
    const nodeId = surface.closest('.node-wrapper')?.getAttribute('data-node-id');
    if (!p || !nodeId || p.nodeId !== nodeId || performance.now() - p.at > PRIMED_TTL_MS) return null;
    return p.rect;
}

if (typeof document !== 'undefined') {
    document.addEventListener('pointerdown', (event) => {
        if (!nodeDragLiftEnabled || event.button !== 0) return;
        const target = event.target as Element | null;
        const wrapper = target?.closest?.('.node-wrapper');
        const nodeId = wrapper?.getAttribute('data-node-id');
        const surface = wrapper?.querySelector<HTMLElement>('[data-node-drag-lift]');
        primed = nodeId && surface ? { nodeId, rect: surface.getBoundingClientRect(), at: performance.now() } : null;
    }, { capture: true, passive: true });
}

type Owned = {
    surface: HTMLElement;
    nodeId: string;
    properties: Map<string, { value: string; priority: string }>;
    halfW: number;
    halfH: number;
    tx: number;
    ty: number;
};

function prepareLiftSurface(surface: HTMLElement): Owned['properties'] {
    const properties = new Map(OWNED.map((prop) => [prop, {
        priority: surface.style.getPropertyPriority(prop),
        value: surface.style.getPropertyValue(prop),
    }]));
    surface.style.transformOrigin = 'center';
    surface.style.transition = 'none';
    if (!skipWillChange(surface)) surface.style.willChange = 'transform';
    // 阴影只在挂接时绘制一次，逐帧改变模糊半径会让整张图片重新栅格化。
    surface.style.boxShadow = liftShadow(nodeLiftAtCenter());
    return properties;
}

class NodeDragLiftController {
    private current: Motion = REST;
    private target: Motion = REST;
    private frameId: number | null = null;
    private lastX: number | null = null;
    private owned: Owned | null = null;
    private settling = false;

    private readonly advance = () => {
        this.frameId = null;
        const owned = this.owned;
        if (!owned) return;
        if (!owned.surface.isConnected) {
            const next = this.findSurface(owned.nodeId);
            if (!next) {
                if (this.settling) this.cancel();
                return;
            }
            this.rebind(next);
        }
        const surface = this.owned?.surface;
        if (!surface) return;
        this.current = lerpMotion(this.current, this.target);
        surface.style.transform = liftTransform(this.current);
        if (!liftConverged(this.current, this.target)) {
            this.ensureFrame();
            return;
        }
        if (this.settling) this.cancel();
    };

    sync(wrapper: HTMLElement | null, clientX: number, clientY: number, shiftX: number, shiftY: number) {
        if (this.settling) this.cancel();
        if (!wrapper) return;
        const surface = wrapper.querySelector<HTMLElement>('[data-node-drag-lift]');
        if (!surface) return;
        if (!this.owned) this.begin(wrapper, surface, clientX, clientY, shiftX, shiftY);
        else if (this.owned.surface !== surface) {
            if (!this.owned.surface.isConnected) this.rebind(surface);
            else return;
        }
        this.track(clientX, shiftX, shiftY);
    }

    stop() {
        if (!this.owned) return;
        this.lastX = null;
        this.settling = true;
        this.target = REST;
        this.ensureFrame();
    }

    cancel() {
        this.cancelFrame();
        const owned = this.owned;
        this.owned = null;
        this.current = REST;
        this.target = REST;
        this.lastX = null;
        this.settling = false;
        if (!owned) return;
        for (const [prop, prev] of owned.properties) {
            if (prev.value) owned.surface.style.setProperty(prop, prev.value, prev.priority);
            else owned.surface.style.removeProperty(prop);
        }
    }

    private begin(
        wrapper: HTMLElement,
        surface: HTMLElement,
        clientX: number,
        clientY: number,
        shiftX: number,
        shiftY: number,
    ) {
        this.cancel();
        const view = surface.ownerDocument?.defaultView;
        if (prefersReducedMotion(view)) return;
        const bounds = takePrimedBounds(surface) ?? surface.getBoundingClientRect();
        if (bounds.width <= 0 || bounds.height <= 0) return;
        // ponytail: 节点跟手，抓取点相对中心不变，只在起手读一次布局。
        // 这一帧 DOM 已经含吸附位移，先加回去，后面 track 再用实时吸附量减掉。
        const halfW = bounds.width / 2;
        const halfH = bounds.height / 2;
        const measuredTx = clamp((clientX - (bounds.left + bounds.width / 2)) / halfW, -1, 1);
        const measuredTy = clamp((clientY - (bounds.top + bounds.height / 2)) / halfH, -1, 1);
        this.owned = {
            surface,
            nodeId: wrapper.getAttribute('data-node-id') || '',
            properties: prepareLiftSurface(surface),
            halfW,
            halfH,
            tx: clamp(measuredTx + shiftX / halfW, -1, 1),
            ty: clamp(measuredTy + shiftY / halfH, -1, 1),
        };
        this.current = REST;
        this.target = REST;
        this.lastX = null;
        this.settling = false;
    }

    private track(clientX: number, shiftX: number, shiftY: number) {
        const owned = this.owned;
        if (!owned || this.settling) return;
        const velocity = this.lastX == null ? 0 : clientX - this.lastX;
        this.lastX = clientX;
        const tx = clamp(owned.tx - (owned.halfW > 0 ? shiftX / owned.halfW : 0), -1, 1);
        const ty = clamp(owned.ty - (owned.halfH > 0 ? shiftY / owned.halfH : 0), -1, 1);
        this.retarget(tx, ty, velocity);
    }

    private retarget(tx: number, ty: number, velocityX: number) {
        this.target = scaleAmplitude(buildLiftTarget(tx, ty, velocityX), AMPLITUDE);
        this.ensureFrame();
    }

    private rebind(surface: HTMLElement) {
        if (!this.owned) return;
        this.owned = {
            ...this.owned,
            surface,
            properties: prepareLiftSurface(surface),
        };
        this.ensureFrame();
    }

    private findSurface(nodeId: string): HTMLElement | null {
        if (!nodeId || typeof document === 'undefined') return null;
        const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(nodeId) : nodeId;
        return document.querySelector<HTMLElement>(
            `[data-node-id="${escaped}"] [data-node-drag-lift]`,
        );
    }

    private ensureFrame() {
        if (this.frameId !== null) return;
        const win = this.owned?.surface.ownerDocument?.defaultView;
        if (!win?.requestAnimationFrame) return;
        this.frameId = win.requestAnimationFrame(this.advance);
    }

    private cancelFrame() {
        if (this.frameId === null) return;
        this.owned?.surface.ownerDocument?.defaultView?.cancelAnimationFrame(this.frameId);
        this.frameId = null;
    }
}

const lift = new NodeDragLiftController();

export function setNodeDragLiftEnabled(next: boolean): void {
    if (next === nodeDragLiftEnabled) return;
    nodeDragLiftEnabled = next;
    if (!next) {
        primed = null;
        lift.cancel();
    }
    try {
        localStorage.setItem(STORAGE_KEY, String(next));
    } catch {
        /* 这一会话里的选择仍然生效 */
    }
    listeners.forEach((listener) => listener());
}

export function syncNodeDragLift(
    wrapper: HTMLElement | null,
    clientX: number,
    clientY: number,
    shiftX = 0,
    shiftY = 0,
) {
    if (!nodeDragLiftEnabled) return;
    lift.sync(wrapper, clientX, clientY, shiftX, shiftY);
}

export function stopNodeDragLift() {
    lift.stop();
}

export function cancelNodeDragLift() {
    lift.cancel();
}

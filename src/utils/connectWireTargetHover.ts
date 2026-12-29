/**
 * 拉出连线时：指针靠近可连接目标节点的邻近检测、3D 倾斜角与 CustomEvent 派发
 */

import { GEN_FLOATING_PROMPT_PANEL_WIDTH_PX } from '../constants/genPromptComposerLayout';
import type { CanvasNode } from '../types';

export const CONNECT_WIRE_HOVER_PAD = 64;
/** gen-video 首尾帧：紧凑悬浮提示词面板在节点下方的额外命中高度（含 mt-3 空隙） */
export const CONNECT_WIRE_GEN_VIDEO_FRAMES_EXTRA_BOTTOM = 340;
export const CONNECT_WIRE_HOVER_PAD_CUSTOM_AGENT = 128;
export const CONNECT_HOVER_SCALE = 1.072;
export const CONNECT_WIRE_MAX_TILT_X = 12;
export const CONNECT_WIRE_MAX_TILT_Y = 14;
export const CONNECT_HOVER_TRANSLATE_Z = 36;
export const CONNECT_HOVER_PERSPECTIVE = 520;

const NODE_TYPES_STANDALONE = new Set(['director-3d', 'previs-stage', 'three-d-studio']);

const NODE_TYPES_NO_OUTPUT_CONNECTOR = new Set([
    'image-compare',
    'image-tile',
    'global-perspective',
    'gen-music',
    'gen-speech',
    'gen-3d',
    'world-3d',
    'local-save',
    'doodle-canvas',
    'inpaint-stitch',
]);

export type ConnectWireDragKind = 'from-output' | 'from-input';

export interface ConnectWireDragState {
    dragKind: ConnectWireDragKind;
    excludeNodeIds: Set<string>;
}

export interface ConnectWireHoverPick {
    nodeId: string;
    side: 'left' | 'right';
    tiltX: number;
    tiltY: number;
}

function clamp(n: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, n));
}

function isGenVideoStartEndFramesMode(node: CanvasNode): boolean {
    if (node.type !== 'gen-video') return false;
    const st = (node.settings || {}) as Record<string, unknown>;
    return !!st.veoFramesMode;
}

function getNodeDimensions(node: CanvasNode): { w: number; h: number } {
    const st = (node.settings || {}) as Record<string, unknown>;
    const w = Number(st.savedNodeWidth ?? node.width ?? 260) || 260;
    const h = Number(st.savedNodeHeight ?? node.height ?? 200) || 200;
    return { w, h };
}

function getConnectWireHoverBounds(node: CanvasNode, w: number, h: number) {
    const pad = node.type === 'custom-agent' ? CONNECT_WIRE_HOVER_PAD_CUSTOM_AGENT : CONNECT_WIRE_HOVER_PAD;
    const framesMode = isGenVideoStartEndFramesMode(node);
    const widthExtra = framesMode ? Math.max(0, (GEN_FLOATING_PROMPT_PANEL_WIDTH_PX - w) / 2) : 0;
    const bottomExtra = framesMode ? CONNECT_WIRE_GEN_VIDEO_FRAMES_EXTRA_BOTTOM : 0;
    const hitW = w + widthExtra * 2;
    return {
        left: node.x - pad - widthExtra,
        right: node.x + w + pad + widthExtra,
        top: node.y - pad,
        bottom: node.y + h + pad + bottomExtra,
        tiltW: hitW,
        tiltH: h + bottomExtra,
    };
}

export function getConnectHoverPerspective(): number {
    return CONNECT_HOVER_PERSPECTIVE;
}

export function connectWireTiltFromNormalized(nx: number, ny: number): { tiltX: number; tiltY: number } {
    const tiltY = clamp(nx * CONNECT_WIRE_MAX_TILT_Y, -CONNECT_WIRE_MAX_TILT_Y, CONNECT_WIRE_MAX_TILT_Y);
    const tiltX = clamp(-ny * CONNECT_WIRE_MAX_TILT_X, -CONNECT_WIRE_MAX_TILT_X, CONNECT_WIRE_MAX_TILT_X);
    return { tiltX, tiltY };
}

export function formatConnectWireHoverTransform(tiltX: number, tiltY: number): string {
    return `scale(${CONNECT_HOVER_SCALE}) rotateX(${tiltX}deg) rotateY(${tiltY}deg) translateZ(${CONNECT_HOVER_TRANSLATE_Z}px)`;
}

function computeTiltFromPointer(
    node: CanvasNode,
    worldX: number,
    worldY: number,
    w: number,
    h: number,
    tiltW: number = w,
    tiltH: number = h,
): { tiltX: number; tiltY: number } {
    const cx = node.x + w / 2;
    const cy = node.y + tiltH / 2;
    const nx = clamp((worldX - cx) / (tiltW / 2 + CONNECT_WIRE_HOVER_PAD), -1, 1);
    const ny = clamp((worldY - cy) / (tiltH / 2 + CONNECT_WIRE_HOVER_PAD), -1, 1);
    return connectWireTiltFromNormalized(nx, ny);
}

function portWorldPoint(node: CanvasNode, side: 'left' | 'right', w: number, h: number): { x: number; y: number } {
    if (side === 'left') {
        return { x: node.x, y: node.y + h / 2 };
    }
    return { x: node.x + w, y: node.y + h / 2 };
}

function nodeEligibleAsTarget(node: CanvasNode, dragKind: ConnectWireDragKind): boolean {
    if (NODE_TYPES_STANDALONE.has(node.type)) return false;
    if (dragKind === 'from-input' && NODE_TYPES_NO_OUTPUT_CONNECTOR.has(node.type)) return false;
    return true;
}

export function pickConnectWireHoverTarget(
    nodes: CanvasNode[],
    worldX: number,
    worldY: number,
    state: ConnectWireDragState
): ConnectWireHoverPick | null {
    const side: 'left' | 'right' = state.dragKind === 'from-output' ? 'left' : 'right';
    let best: ConnectWireHoverPick | null = null;
    let bestDist = Infinity;

    for (const node of nodes) {
        if (state.excludeNodeIds.has(node.id)) continue;
        if (!nodeEligibleAsTarget(node, state.dragKind)) continue;

        const { w, h } = getNodeDimensions(node);
        const bounds = getConnectWireHoverBounds(node, w, h);
        if (
            worldX < bounds.left ||
            worldX > bounds.right ||
            worldY < bounds.top ||
            worldY > bounds.bottom
        ) {
            continue;
        }

        const port = portWorldPoint(node, side, w, h);
        const dx = worldX - port.x;
        const dy = worldY - port.y;
        const dist = dx * dx + dy * dy;
        if (dist < bestDist) {
            bestDist = dist;
            const { tiltX, tiltY } = computeTiltFromPointer(
                node,
                worldX,
                worldY,
                w,
                h,
                bounds.tiltW,
                bounds.tiltH,
            );
            best = { nodeId: node.id, side, tiltX, tiltY };
        }
    }

    return best;
}

export function dispatchNodeConnectHover(detail: {
    nodeId: string;
    active: boolean;
    side?: 'left' | 'right';
    tiltX?: number;
    tiltY?: number;
}): void {
    try {
        window.dispatchEvent(new CustomEvent('nodeConnectHover', { detail }));
    } catch {
        /* ignore */
    }
}

export function dispatchNodeConnectionFlash(
    nodeId: string,
    mode: 'hover' | 'commit',
    side: 'left' | 'right' | 'both' = 'both'
): void {
    try {
        window.dispatchEvent(
            new CustomEvent('nodeConnectionFlash', { detail: { nodeId, mode, side } })
        );
    } catch {
        /* ignore */
    }
}

/**
 * 3D 倾斜直写 DOM：拉线期间倾斜量每帧都变，走 React state 会让整个节点壳
 * （含媒体子树）每帧重渲染。这里只写目标节点内部的一个宿主元素。
 * 用 data 属性而不是 class，避免和 React 管理的 className 互相覆盖。
 */
const tiltHostCache = new Map<string, HTMLElement | null>();

function findConnectTiltHost(nodeId: string): HTMLElement | null {
    if (typeof document === 'undefined') return null;
    const cached = tiltHostCache.get(nodeId);
    if (cached && cached.isConnected) return cached;
    const escaped =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(nodeId) : nodeId;
    const host = document.querySelector<HTMLElement>(
        `[data-node-id="${escaped}"] [data-connect-tilt-host]`,
    );
    tiltHostCache.set(nodeId, host);
    return host;
}

const lastTiltWrite = new Map<string, { x: number; y: number }>();

export function writeConnectWireTiltDom(nodeId: string, tiltX: number, tiltY: number): void {
    const host = findConnectTiltHost(nodeId);
    if (!host) return;
    // Both pointer handlers and the wire-drag fast path must respect the current setting.
    if (host.getAttribute('data-connect-tilt-enabled') !== 'true') {
        clearConnectWireTiltDom(nodeId);
        return;
    }
    const prev = lastTiltWrite.get(nodeId);
    if (prev && Math.abs(prev.x - tiltX) < 0.35 && Math.abs(prev.y - tiltY) < 0.35) return;
    lastTiltWrite.set(nodeId, { x: tiltX, y: tiltY });
    host.setAttribute('data-connect-tilt', 'on');
    host.style.transformStyle = 'preserve-3d';
    host.style.transform = formatConnectWireHoverTransform(tiltX, tiltY);
}

export function clearConnectWireTiltDom(nodeId: string): void {
    lastTiltWrite.delete(nodeId);
    const host = findConnectTiltHost(nodeId);
    if (!host) return;
    host.removeAttribute('data-connect-tilt');
    host.style.transform = '';
    host.style.transformStyle = '';
}

export function clearConnectWireHover(nodeId: string): void {
    clearConnectWireTiltDom(nodeId);
    dispatchNodeConnectHover({ nodeId, active: false });
}

export function clearConnectWireTargetHover(lastNodeIdRef: { current: string | null }): void {
    if (lastNodeIdRef.current) {
        clearConnectWireHover(lastNodeIdRef.current);
        lastNodeIdRef.current = null;
    }
}

export function syncConnectWireTargetHover(
    nodes: CanvasNode[],
    worldX: number,
    worldY: number,
    state: ConnectWireDragState | null,
    lastNodeIdRef: { current: string | null }
): void {
    if (!state) {
        clearConnectWireTargetHover(lastNodeIdRef);
        return;
    }

    const pick = pickConnectWireHoverTarget(nodes, worldX, worldY, state);
    if (!pick) {
        clearConnectWireTargetHover(lastNodeIdRef);
        return;
    }

    const targetChanged = lastNodeIdRef.current !== pick.nodeId;
    if (targetChanged && lastNodeIdRef.current) {
        clearConnectWireHover(lastNodeIdRef.current);
    }

    // 倾斜每帧直写 DOM；目标未变时不再向 window 扇出事件
    // （原来每次 mousemove 两次 CustomEvent × N 个节点监听器）。
    writeConnectWireTiltDom(pick.nodeId, pick.tiltX, pick.tiltY);
    if (!targetChanged) return;

    lastNodeIdRef.current = pick.nodeId;
    dispatchNodeConnectHover({
        nodeId: pick.nodeId,
        active: true,
        side: pick.side,
        tiltX: pick.tiltX,
        tiltY: pick.tiltY,
    });
    dispatchNodeConnectionFlash(pick.nodeId, 'hover', pick.side);
}

export function buildConnectWireDragState(
    connectingSource: string | null,
    connectingTarget: string | null,
    multiConnectingSourceIds: string[] | null | undefined,
    multiConnectingTargetIds: string[] | null | undefined,
    /** 已同口连过、不可再叠边的节点（拉线 hover 倾斜跳过） */
    duplicateBlockedNodeIds?: Set<string> | null,
): ConnectWireDragState | null {
    const exclude = new Set<string>();
    if (duplicateBlockedNodeIds) {
        for (const id of duplicateBlockedNodeIds) exclude.add(id);
    }
    if (connectingSource) {
        exclude.add(connectingSource);
        return { dragKind: 'from-output', excludeNodeIds: exclude };
    }
    if (multiConnectingSourceIds?.length) {
        for (const id of multiConnectingSourceIds) exclude.add(id);
        return { dragKind: 'from-output', excludeNodeIds: exclude };
    }
    if (connectingTarget) {
        exclude.add(connectingTarget);
        return { dragKind: 'from-input', excludeNodeIds: exclude };
    }
    if (multiConnectingTargetIds?.length) {
        for (const id of multiConnectingTargetIds) exclude.add(id);
        return { dragKind: 'from-input', excludeNodeIds: exclude };
    }
    return null;
}

import type { CanvasNode, NodeType } from '../types';
import { getCanvasNodeDisplayLabel } from './canvasMinimapUtils';
import { getCanvasNodeThumbSyncUrl } from './canvasNodeThumbUrl';

export type PinColorId = 'F0606B' | 'F4A14B' | 'EDC63D' | '4FC978' | '4EA8FF' | 'A55CF0';

export type PinColor = {
    id: PinColorId;
    hex: `#${PinColorId}`;
    name: string;
};

export type PinMediaKind = 'image' | 'video' | 'audio' | 'text' | 'world';

export type PinNodeRecord = {
    id: string;
    label: string;
    thumbnail: string;
    kind: PinMediaKind;
};

export type PinGroup = {
    color: PinColor;
    nodeIds: string[];
    count: number;
};

export const PIN_COLORS: readonly PinColor[] = [
    { id: 'F0606B', hex: '#F0606B', name: '红色' },
    { id: 'F4A14B', hex: '#F4A14B', name: '橙色' },
    { id: 'EDC63D', hex: '#EDC63D', name: '黄色' },
    { id: '4FC978', hex: '#4FC978', name: '绿色' },
    { id: '4EA8FF', hex: '#4EA8FF', name: '蓝色' },
    { id: 'A55CF0', hex: '#A55CF0', name: '紫色' },
];

const COLOR_BY_ID = new Map(PIN_COLORS.map((color) => [color.id, color]));
const VALID_IDS = new Set(PIN_COLORS.map((color) => color.id));

const TEXT_PIN_TYPES = new Set<string>([
    'text-node',
    'novel-input',
    'custom-agent',
    'storyboard-node',
    'script-parse',
]);

const WORLD_PIN_TYPES = new Set<string>([
    'director-3d',
    'previs-stage',
    'gen-3d',
    'three-d-studio',
    'global-perspective',
]);

const VIDEO_PIN_TYPES = new Set<string>([
    'gen-video',
    'video-input',
    'motion-control',
    'video-relight',
    'video-analyze',
    'shot-breakdown',
    'video-timeline',
]);

const AUDIO_PIN_TYPES = new Set<string>([
    'gen-music',
    'gen-speech',
]);

/** Node types that already host Pin on their selected capsule toolbar. */
export const PIN_TOOLBAR_NODE_TYPES = new Set<string>([
    'input-image',
    'video-input',
    'gen-image',
    'gen-video',
    'gen-3d',
    'gen-music',
    'gen-speech',
    'text-node',
    'script-parse',
    'topaz-upscale',
    'jimeng-super-resolution',
    'fal-rembg',
    'virtual-try-on',
    'video-relight',
]);

export function isPinColorId(value: string): value is PinColorId {
    return VALID_IDS.has(value as PinColorId);
}

export function getPinColor(id: string | null | undefined): PinColor | undefined {
    if (!id) return undefined;
    return COLOR_BY_ID.get(id as PinColorId);
}

export function pinHexToRgba(hex: string, alpha: number): string {
    const raw = hex.replace('#', '');
    if (raw.length !== 6) return `rgba(0,0,0,${alpha})`;
    const n = Number.parseInt(raw, 16);
    if (!Number.isFinite(n)) return `rgba(0,0,0,${alpha})`;
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** 节点色点直径 / 点距 / 触发器基准。 */
export const PIN_DOT_SIZE = 14;
export const PIN_DOT_PITCH = 8;
export const PIN_TRIGGER_BASE = 24;
export const PIN_SWATCH_SIZE = 28;
export const PIN_SELECTOR_INSET = 8;
export const PIN_LOCATE_HIGHLIGHT_MS = 1200;

export type PinToggleState = 'none' | 'partial' | 'all';

export function pinDotsWidth(count: number): number {
    return count <= 0 ? 0 : PIN_DOT_SIZE + (count - 1) * PIN_DOT_PITCH;
}

export function pinTriggerWidth(count: number): number {
    return PIN_TRIGGER_BASE + PIN_DOT_PITCH * Math.max(0, count - 1);
}

export function pinDotOffset(index: number, count: number): number {
    return (count - index - 1) * PIN_DOT_PITCH;
}

export function pinSelectorWidth(colorCount = PIN_COLORS.length): number {
    return PIN_SELECTOR_INSET * 2
        + (1 + colorCount) * PIN_SWATCH_SIZE
        + colorCount * PIN_SELECTOR_INSET;
}

export function orderedPinIds(pins: readonly string[] | undefined): PinColorId[] {
    const set = new Set(parseColorPins({ settings: { colorPins: pins as string[] } }));
    return PIN_COLORS.map((color) => color.id).filter((id) => set.has(id));
}

export function aggregatePinStates(
    nodes: readonly Pick<CanvasNode, 'settings'>[],
): Record<PinColorId, PinToggleState> {
    const total = nodes.length;
    const hits = new Map<PinColorId, number>();
    for (const node of nodes) {
        for (const id of parseColorPins(node)) {
            hits.set(id, (hits.get(id) ?? 0) + 1);
        }
    }
    return Object.fromEntries(PIN_COLORS.map((color) => {
        const hit = hits.get(color.id) ?? 0;
        const state: PinToggleState = hit === 0
            ? 'none'
            : total > 0 && hit === total
                ? 'all'
                : 'partial';
        return [color.id, state];
    })) as Record<PinColorId, PinToggleState>;
}

export function assignedPinIdsFromStates(
    states: Partial<Record<PinColorId, PinToggleState>> | undefined,
): PinColorId[] {
    if (!states) return [];
    return PIN_COLORS.filter((color) => states[color.id] === 'all').map((color) => color.id);
}

export function pinKindLabel(kind: PinMediaKind): string {
    if (kind === 'image') return '图片';
    if (kind === 'video') return '视频';
    if (kind === 'audio') return '音频';
    if (kind === 'text') return '文本';
    return '3D';
}

export function parseColorPins(node: (Pick<CanvasNode, 'settings'> & Partial<Pick<CanvasNode, 'type'>>) | null | undefined): PinColorId[] {
    if (node?.type === 'video-timeline' || node?.type === 'image-upscale') return [];
    const raw = (node?.settings as Record<string, unknown> | undefined)?.colorPins
        ?? (node?.settings as Record<string, unknown> | undefined)?.color_pins;
    if (!Array.isArray(raw)) return [];
    const seen = new Set<PinColorId>();
    const out: PinColorId[] = [];
    for (const item of raw) {
        if (typeof item !== 'string' || !isPinColorId(item) || seen.has(item)) continue;
        seen.add(item);
        out.push(item);
    }
    return out;
}

export function toggleColorPin(pins: readonly string[] | undefined, colorId: string): PinColorId[] {
    if (!isPinColorId(colorId)) return parseColorPins({ settings: { colorPins: pins as string[] } });
    const current = parseColorPins({ settings: { colorPins: pins as string[] } });
    return current.includes(colorId)
        ? current.filter((id) => id !== colorId)
        : [...current, colorId];
}

export function pinKindOf(type: NodeType | string | undefined): PinMediaKind | undefined {
    if (!type) return undefined;
    if (TEXT_PIN_TYPES.has(type)) return 'text';
    if (WORLD_PIN_TYPES.has(type)) return 'world';
    if (VIDEO_PIN_TYPES.has(type)) return 'video';
    if (AUDIO_PIN_TYPES.has(type)) return 'audio';
    return 'image';
}

function nodeHasPinMedia(node: CanvasNode): boolean {
    if (typeof node.content === 'string' && node.content.trim()) return true;
    if (typeof node.thumbnailUrl === 'string' && node.thumbnailUrl.trim()) return true;
    const settings = node.settings as Record<string, unknown> | undefined;
    const candidates = [
        settings?.generatedImageUrl,
        settings?._canvasDisplayPreviewUrl,
        Array.isArray(settings?.generatedImages) ? 'yes' : '',
        Array.isArray(settings?.mjImages) ? 'yes' : '',
        Array.isArray(node.previewMjImages) && node.previewMjImages.length ? 'yes' : '',
    ];
    return candidates.some((value) => typeof value === 'string' && value.trim().length > 0);
}

export function isPinnableNode(node: CanvasNode | null | undefined): boolean {
    if (!node) return false;
    if (node.type === 'image-tile' || node.type === 'storyboard-chart-node' || node.type === 'preview' || node.type === 'video-timeline' || node.type === 'world-3d' || node.type === 'image-upscale') return false;
    if ((node.settings as Record<string, unknown> | undefined)?._ghost === true) return false;
    const kind = pinKindOf(node.type);
    if (!kind) return false;
    if (kind === 'text' || kind === 'world') return true;
    return nodeHasPinMedia(node);
}

export function withColorPins(node: CanvasNode, pins: readonly string[]): CanvasNode {
    const nextPins = parseColorPins({ settings: { colorPins: pins as string[] } });
    const settings = { ...(node.settings || {}) } as Record<string, unknown>;
    if (nextPins.length) settings.colorPins = nextPins;
    else delete settings.colorPins;
    delete settings.color_pins;
    return { ...node, settings: settings as CanvasNode['settings'] };
}

export function collectPinGroups(nodes: readonly CanvasNode[]): PinGroup[] {
    const buckets = new Map<PinColorId, string[]>();
    for (const node of nodes) {
        const pins = parseColorPins(node);
        if (!pins.length) continue;
        for (const id of pins) {
            const list = buckets.get(id);
            if (list) list.push(node.id);
            else buckets.set(id, [node.id]);
        }
    }
    const groups: PinGroup[] = [];
    for (const color of PIN_COLORS) {
        const nodeIds = buckets.get(color.id);
        if (!nodeIds?.length) continue;
        groups.push({ color, nodeIds, count: nodeIds.length });
    }
    return groups;
}

export function toPinNodeRecord(node: CanvasNode): PinNodeRecord {
    const kind = pinKindOf(node.type) ?? 'image';
    let label = getCanvasNodeDisplayLabel(node);
    if ((!label || label === '未命名节点') && kind === 'text' && typeof node.content === 'string') {
        const text = node.content.replace(/<[^>]+>/g, '').trim();
        if (text) label = text.slice(0, 60);
    }
    return {
        id: node.id,
        label: label || '未命名',
        thumbnail: getCanvasNodeThumbSyncUrl(node),
        kind,
    };
}

export function pinTooltip(pins: readonly string[]): string {
    const names = orderedPinIds(pins)
        .map((id) => getPinColor(id)?.name)
        .filter((name): name is string => Boolean(name));
    if (!names.length) return '添加标签';
    return `已添加：${names.join('、')}`;
}

import type { CanvasNode } from '../types';

/** 画板成员：坐标是画板空间的绝对像素，渲染时换算成百分比，画板缩放时成员等比跟随。 */
export type FusionMember = {
    id: string; name: string; content: string;
    x: number; y: number; width: number; height: number;
    rotation: number; flipX: boolean; flipY: boolean; visible?: boolean;
    /** 本地副本（local-asset://）：开 OSS 时 content 是签名地址，显示/合成读本地副本，避开跨域 */
    localRef?: string;
    /** OSS 展示图（thumbnails/）：下游参考图条直接显示它，发送时按上传索引换回 images/ 原图 */
    displayRef?: string;
};
/** 读像素用的地址；发给模型仍用 content */
export const fusionPixelRef = (member: Pick<FusionMember, 'content' | 'localRef'>) => member.localRef || member.content;
export type FusionPoint = [number, number];
export type FusionAnnotation =
    | { id: string; kind: 'brush'; points: FusionPoint[]; color: string; size: number }
    | { id: string; kind: 'arrow'; from: FusionPoint; to: FusionPoint; color: string; size: number }
    | { id: string; kind: 'text'; at: FusionPoint; text: string; color: string; size: number };
export type FusionMode = 'fusion' | 'merge';
export type FusionBoard = {
    width: number; height: number;
    members: FusionMember[];
    annotations: FusionAnnotation[];
    mode: FusionMode;
    prompt?: string;
    modelId?: string;
    platformGroup?: string;
    /** 上次同步时的节点外框；用画布原生手柄改节点尺寸后据此换算画板尺寸 */
    frame?: FusionFrame;
};
export type FusionFrame = { x: number; y: number; width: number; height: number };

export const FUSION_BOARD_SIZE = { width: 1246, height: 737 } as const;
/** 画布节点按画板一半大小显示 */
export const FUSION_NODE_SCALE = 0.5;
export const FUSION_BOARD_MIN = 64;
export const FUSION_ZOOM_MAX = 4;

export const FUSION_TEXT = {
    title: '图层编辑',
    empty: '添加图片，创作融合画面',
    prompt: '请描述融合后的构图、风格与光影',
    needTwoImages: '再添加一张图片，或在画板上绘制内容后即可生成融合图',
    pending: '请等待图层编辑完成后再融合图片。',
    unavailable: '融图暂不可用，你可以继续编辑并下载合并后的图像',
    keepOne: '暂不支持删除最后一个图层',
    needOneImage: '请先添加图片',
} as const;

export const FUSION_MODES: { id: FusionMode; label: string; action: string; description: string }[] = [
    { id: 'fusion', label: '多图融合', action: '融合图片', description: '模型重绘，统一光影色调' },
    { id: 'merge', label: '合并图层', action: '合并图层', description: '本地拼合，不调用模型' },
];

export const readFusionBoard = (node: CanvasNode) => node.settings?.imageFusionBoard as FusionBoard | undefined;

export function createFusionBoard(): FusionBoard {
    return { ...FUSION_BOARD_SIZE, members: [], annotations: [], mode: 'fusion' };
}

export function fusionNodeSettings(): Record<string, unknown> {
    return { imageFusionBoard: createFusionBoard(), hasCustomSize: true };
}

export function fusionNodeSize() {
    return { width: FUSION_BOARD_SIZE.width * FUSION_NODE_SCALE, height: FUSION_BOARD_SIZE.height * FUSION_NODE_SCALE };
}

export function toPercentRect(member: Pick<FusionMember, 'x' | 'y' | 'width' | 'height' | 'rotation'>, board: Pick<FusionBoard, 'width' | 'height'>) {
    return {
        left: `${member.x / board.width * 100}%`, top: `${member.y / board.height * 100}%`,
        width: `${member.width / board.width * 100}%`, height: `${member.height / board.height * 100}%`,
        transform: `rotate(${member.rotation || 0}deg)`,
    };
}

/**
 * 门控（参考即梦）：融合要有可融合的内容——至少 2 张图，或 1 张图再加标注/描述。
 * 只放 1 张图、不画不写，等于原样重画，不允许提交。
 */
export function canRunFusion(board: Pick<FusionBoard, 'mode' | 'members'> & Partial<Pick<FusionBoard, 'annotations' | 'prompt'>>,
    opts: { busy?: boolean } = {}): { ok: true } | { ok: false; reason: string } {
    if (opts.busy) return { ok: false, reason: FUSION_TEXT.pending };
    const count = board.members.filter(member => member.visible !== false).length;
    if (board.mode === 'merge') return count ? { ok: true } : { ok: false, reason: FUSION_TEXT.needOneImage };
    if (!count) return { ok: false, reason: FUSION_TEXT.needOneImage };
    const edited = (board.annotations?.length ?? 0) > 0 || Boolean(board.prompt?.trim());
    if (count < 2 && !edited) return { ok: false, reason: FUSION_TEXT.needTwoImages };
    return { ok: true };
}

/** 描述上限 500 字（参考即梦） */
export const FUSION_PROMPT_MAX = 500;

export const canDeleteFusionMember = (count: number) => count > 1;

/** 新成员按比例放进画板 60% 区域，后加的依次错开，避免完全叠在一起。 */
export function placeFusionMember(board: Pick<FusionBoard, 'width' | 'height'>, naturalWidth: number, naturalHeight: number, index: number) {
    const w = Math.max(1, naturalWidth), h = Math.max(1, naturalHeight);
    const scale = Math.min(board.width * 0.6 / w, board.height * 0.6 / h, 1);
    const width = w * scale, height = h * scale;
    const offset = (index % 6) * Math.min(board.width, board.height) * 0.05;
    const x = Math.min(board.width - width, (board.width - width) / 2 - Math.min(board.width, board.height) * 0.12 + offset);
    const y = Math.min(board.height - height, (board.height - height) / 2 - Math.min(board.width, board.height) * 0.12 + offset);
    return { x: Math.max(0, x), y: Math.max(0, y), width, height };
}

function shiftAnnotation(a: FusionAnnotation, x: number, y: number): FusionAnnotation {
    const p = (point: FusionPoint): FusionPoint => [point[0] - x, point[1] - y];
    if (a.kind === 'brush') return { ...a, points: a.points.map(p) };
    if (a.kind === 'arrow') return { ...a, from: p(a.from), to: p(a.to) };
    return { ...a, at: p(a.at) };
}

/** 角手柄等比缩放成员，考虑旋转后的本地坐标。 */
export function scaleFusionMember(member: FusionMember, corner: 'nw' | 'ne' | 'sw' | 'se', dx: number, dy: number): FusionMember {
    const angle = member.rotation * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle);
    const sx = corner.includes('w') ? -1 : 1, sy = corner.includes('n') ? -1 : 1;
    const localDx = sx * (dx * c + dy * s), localDy = sy * (-dx * s + dy * c);
    const b = member;
    const scale = Math.max(8 / Math.min(b.width, b.height),
        1 + (localDx * b.width + localDy * b.height) / (b.width * b.width + b.height * b.height));
    const width = b.width * scale, height = b.height * scale;
    const cx = sx * (width - b.width) / 2, cy = sy * (height - b.height) / 2;
    return { ...member, width, height,
        x: b.x + (b.width - width) / 2 + c * cx - s * cy, y: b.y + (b.height - height) / 2 + s * cx + c * cy };
}

export function moveFusionMember(members: FusionMember[], id: string, direction: -1 | 1) {
    const index = members.findIndex(member => member.id === id), target = index + direction;
    if (index < 0 || target < 0 || target >= members.length) return members;
    const next = [...members]; [next[index], next[target]] = [next[target], next[index]]; return next;
}

function distanceToSegment(p: FusionPoint, a: FusionPoint, b: FusionPoint) {
    const vx = b[0] - a[0], vy = b[1] - a[1], len = vx * vx + vy * vy;
    const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / len)) : 0;
    return Math.hypot(p[0] - (a[0] + t * vx), p[1] - (a[1] + t * vy));
}

/** 估算文字宽度：中日韩字符约 1em，其余约 0.6em（画布绘制与命中共用） */
export function fusionTextWidth(text: string, size: number) {
    let em = 0;
    for (const ch of text) em += /[\u2e80-\u9fff\uff00-\uffef]/.test(ch) ? 1 : 0.6;
    return em * size;
}

/** 文字字形实测（浏览器里由 services 注册 canvas measureText）；没有时按字宽估算 */
type TextMeasure = (text: string, size: number) => { left: number; top: number; width: number; height: number };
let measureFusionText: TextMeasure | null = null;
export function setFusionTextMeasurer(measure: TextMeasure | null) { measureFusionText = measure; }

/** 注释外接框（画板单位），贴着笔画/字形，用于移动工具的选中框与命中 */
export function annotationBounds(a: FusionAnnotation) {
    if (a.kind === 'text') {
        const m = measureFusionText?.(a.text, a.size);
        // 文字描了一圈深色边（线宽约 0.18em），框外扩半个线宽刚好包住
        const pad = a.size * 0.09;
        if (m) return { x: a.at[0] + m.left - pad, y: a.at[1] + m.top - pad, width: m.width + pad * 2, height: m.height + pad * 2 };
        return { x: a.at[0], y: a.at[1], width: fusionTextWidth(a.text, a.size), height: a.size * 1.25 };
    }
    const points = a.kind === 'arrow' ? [a.from, a.to, ...arrowHead(a.from, a.to, a.size)] : a.points;
    const pad = a.size / 2;
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    const x = Math.min(...xs) - pad, y = Math.min(...ys) - pad;
    return { x, y, width: Math.max(...xs) + pad - x, height: Math.max(...ys) + pad - y };
}

export const translateAnnotation = (a: FusionAnnotation, dx: number, dy: number) => shiftAnnotation(a, -dx, -dy);

/** 指针下最上层的注释（后画的在上） */
export function findAnnotationAt(annotations: FusionAnnotation[], point: FusionPoint, radius: number) {
    for (let i = annotations.length - 1; i >= 0; i--) if (annotationHit(annotations[i], point, radius)) return annotations[i];
    return undefined;
}

/** 橡皮擦按整笔删除：碰到哪条注释就删哪条。 */
export function annotationHit(a: FusionAnnotation, point: FusionPoint, radius: number) {
    if (a.kind === 'text') {
        const b = annotationBounds(a);
        return point[0] >= b.x - radius && point[0] <= b.x + b.width + radius && point[1] >= b.y - radius && point[1] <= b.y + b.height + radius;
    }
    const reach = radius + a.size / 2;
    if (a.kind === 'arrow') return distanceToSegment(point, a.from, a.to) <= reach;
    if (a.points.length === 1) return Math.hypot(point[0] - a.points[0][0], point[1] - a.points[0][1]) <= reach;
    return a.points.some((p, i) => i > 0 && distanceToSegment(point, a.points[i - 1], p) <= reach);
}

export function eraseAnnotations(annotations: FusionAnnotation[], point: FusionPoint, radius: number) {
    const next = annotations.filter(a => !annotationHit(a, point, radius));
    return next.length === annotations.length ? annotations : next;
}

export function arrowHead(from: FusionPoint, to: FusionPoint, size: number): [FusionPoint, FusionPoint] {
    const angle = Math.atan2(to[1] - from[1], to[0] - from[0]), len = Math.max(10, size * 4);
    return [-1, 1].map(side => [to[0] - len * Math.cos(angle + side * Math.PI / 7), to[1] - len * Math.sin(angle + side * Math.PI / 7)] as FusionPoint) as [FusionPoint, FusionPoint];
}

/**
 * 写给下游绘画节点的提示词。图片用参考图条的槽位 token（@1 @2 …），提示词框里会显示成图片 pill：
 * @1 是连线带过去的画板快照，@2 起依次是各图层原图（与 referenceImages 顺序一致）。
 */
export function buildFusionPrompt(userPrompt: string, members: Pick<FusionMember, 'name'>[], hasAnnotations: boolean) {
    const originals = members.map((member, i) => `@${i + 2} ${member.name}`).join('、');
    const lines = [
        '【多图融合】把多张素材融合成一张完整、自然的图片，统一光影、色调、透视和比例。',
        '@1 是画板构图：各素材在画板中的位置、大小、前后层级就是最终画面的构图参考。',
        hasAnnotations ? '@1 上的画笔、箭头和文字是编辑标注，用来说明要怎么改，最终画面里不要出现这些标注。' : '',
        originals ? `${originals} 是各素材的原图，用来保留细节与身份特征。` : '',
        '保持画板的宽高比例，不要出现拼贴痕迹、硬边和透明底。',
        userPrompt.trim() ? `用户要求：${userPrompt.trim()}` : '',
    ];
    return lines.filter(Boolean).join('\n');
}

const sameFrame = (a: FusionFrame, b: FusionFrame) =>
    Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;

/**
 * 节点外框被画布原生手柄改动后，画板按同一像素密度换算新尺寸。
 * 拖左/上边时节点原点移动，成员反向平移，在屏幕上保持原位。返回 null 表示无需更新。
 */
export function syncFusionBoardFrame(board: FusionBoard, frame: FusionFrame): FusionBoard | null {
    const prev = board.frame;
    if (!(frame.width > 0) || !(frame.height > 0)) return null;
    if (!prev) return { ...board, frame, height: board.width * frame.height / frame.width };
    if (sameFrame(prev, frame)) return null;
    const unit = board.width / prev.width;
    // 只平移不改尺寸是拖动节点，成员不动；尺寸变了才说明拖的是左/上边
    const shiftX = Math.abs(frame.width - prev.width) > 0.5 ? (frame.x - prev.x) * unit : 0;
    const shiftY = Math.abs(frame.height - prev.height) > 0.5 ? (frame.y - prev.y) * unit : 0;
    const moved = Math.abs(shiftX) > 0.01 || Math.abs(shiftY) > 0.01;
    return {
        ...board, frame,
        width: Math.max(FUSION_BOARD_MIN, frame.width * unit), height: Math.max(FUSION_BOARD_MIN, frame.height * unit),
        members: moved ? board.members.map(m => ({ ...m, x: m.x - shiftX, y: m.y - shiftY })) : board.members,
        annotations: moved ? board.annotations.map(a => shiftAnnotation(a, shiftX, shiftY)) : board.annotations,
    };
}

type BoardNode = Pick<CanvasNode, 'id' | 'x' | 'y' | 'width' | 'height' | 'settings'>;
const insideNode = (point: { x: number; y: number }, node: Pick<CanvasNode, 'x' | 'y' | 'width' | 'height'>) =>
    point.x >= node.x && point.y >= node.y && point.x <= node.x + node.width && point.y <= node.y + node.height;

/**
 * 能被拖进画板的节点：有图的上传图片 / 绘画 / 预览节点。
 * 视频、音频、画板本身和图层拆分板除外；没有出图的绘画节点由 resolveContent 返回空串挡掉。
 */
export function isFusionDropCandidate(node: CanvasNode | undefined): node is CanvasNode {
    if (!node) return false;
    const st = (node.settings || {}) as Record<string, unknown>;
    if (st.imageFusionBoard || st.layerSplitBoard) return false;
    if (node.type === 'input-image') return Boolean(node.content) && st.mediaType !== 'video' && st.mediaType !== 'audio';
    if (node.type === 'gen-image') return true;
    if (node.type === 'preview') return node.previewType !== 'video' && node.previewType !== 'audio';
    return false;
}

/** 指针下最上层的融合画板（列表后面的节点在上层）。 */
export function findFusionBoardAt<T extends BoardNode>(nodes: readonly T[], point: { x: number; y: number }, excludeId?: string): T | undefined {
    for (let i = nodes.length - 1; i >= 0; i--) {
        const node = nodes[i];
        if (node.id !== excludeId && node.settings?.imageFusionBoard && insideNode(point, node)) return node;
    }
    return undefined;
}

/** 上传图片节点优先取原图：OSS 原图 → 本地资源库原图 → 节点 content。 */
export function fusionContentFromNode(node: CanvasNode): string {
    const st = (node.settings || {}) as Record<string, unknown>;
    const remote = typeof st._ossRemoteUrl === 'string' ? st._ossRemoteUrl.trim() : '';
    if (/^https?:\/\//i.test(remote) && !/\/thumbnails\//i.test(remote)) return remote;
    const asset = String(st._localCacheAssetId || st._assetId || '').trim();
    if (asset) return `local-asset://${asset}`;
    const pick = node.type === 'preview' ? String(node.selectedPreviewImage || node.previewMjImages?.[0] || node.content || '') : String(node.content || '');
    // 会话 blob 地址刷新后失效，不能存进画板
    return pick.startsWith('blob:') ? '' : pick;
}

const parseSize = (value: unknown) => {
    const m = String(value || '').match(/^\s*(\d+)\s*[×xX*]\s*(\d+)\s*$/);
    return m ? { width: Number(m[1]), height: Number(m[2]) } : null;
};
function naturalSizeOf(node: CanvasNode) {
    const st = node.settings as Record<string, unknown> | undefined;
    return parseSize(st?.imageSize) || parseSize(st?.previewActualSize) || parseSize(st?.previewSize)
        || { width: node.width, height: node.height };
}

/**
 * 把画布上的图片节点吸进画板：节点在屏幕上多大，进画板后就多大，中心落在松手点。
 * 与图层拆分板的“拖回”一致，原节点和它的连线一起移除。
 */
export function absorbNodeIntoFusionBoard(nodes: CanvasNode[], draggedId: string, point: { x: number; y: number }, memberId: string,
    resolveContent: (node: CanvasNode) => string = fusionContentFromNode) {
    const dragged = nodes.find(node => node.id === draggedId);
    if (!isFusionDropCandidate(dragged)) return null;
    const content = resolveContent(dragged);
    if (!content) return null;
    const owner = findFusionBoardAt(nodes, point, draggedId), board = owner && readFusionBoard(owner);
    if (!owner || !board) return null;
    // 松手时节点在哪、多大，图层就在哪、多大：按节点外框里图片的实际显示区域换算，不跳不缩
    const frame = board.frame ?? { x: owner.x, y: owner.y, width: owner.width, height: owner.height };
    const unit = board.width / frame.width, natural = naturalSizeOf(dragged);
    const fit = Math.min(dragged.width / Math.max(1, natural.width), dragged.height / Math.max(1, natural.height));
    const shownW = natural.width * fit, shownH = natural.height * fit;
    const left = dragged.x + (dragged.width - shownW) / 2, top = dragged.y + (dragged.height - shownH) / 2;
    const width = shownW * unit, height = shownH * unit;
    const st = (dragged.settings || {}) as Record<string, unknown>;
    const asset = String(st._localCacheAssetId || st._assetId || '').trim();
    const member: FusionMember = { id: memberId, name: dragged.nodeName || '图片', content,
        localRef: asset && !content.startsWith('local-asset://') ? `local-asset://${asset}` : undefined,
        displayRef: /^https?:\/\//i.test(String(dragged.content || '')) && dragged.content !== content ? String(dragged.content) : undefined,
        x: (left - frame.x) * unit, y: (top - frame.y) * unit, width, height,
        rotation: 0, flipX: false, flipY: false, visible: true };
    const next = { ...board, members: [...board.members, member] };
    return {
        boardId: owner.id, member,
        nodes: nodes.filter(node => node.id !== draggedId).map(node => node.id === owner.id
            ? { ...node, settings: { ...node.settings, imageFusionBoard: next } } : node),
    };
}

import type { CanvasDoodleStroke, CanvasTextBox } from '../app/canvasDoodle';
import type { CanvasNode, Connection, NodeGroup } from '../types';

/** 轮询/计时相关字段：变化不应触发下游 dataVersion 或整图 dirty */
const EPHEMERAL_SETTING_KEYS = new Set([
    'progress',
    'isGenerating',
    'generationTime',
    'error',
    'remoteTaskId',
    'lastPollAt',
    // Agent 运行态：等价于 isGenerating，纯 UI 状态，不应触发 dataVersion bump 或下游脏传播
    '_agentRunning',
]);

const STRUCTURAL_STRING_INLINE_MAX = 160;

/** 签名里禁止塞进整段 data URL / 长 content，否则 WeakMap 缓存会把堆顶到数百 MB，拖动画布时 Major GC 掉帧。 */
export function compactStructuralString(value: unknown): string {
    if (typeof value !== 'string' || !value) return '';
    if (value.length <= STRUCTURAL_STRING_INLINE_MAX && !value.startsWith('data:')) {
        return value;
    }
    return `${value.slice(0, 48)}#${value.length}`;
}

function compactStructuralJsonValue(value: unknown): unknown {
    if (typeof value === 'string') return compactStructuralString(value);
    if (Array.isArray(value)) return value.map(compactStructuralJsonValue);
    if (value && typeof value === 'object') {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
            out[k] = compactStructuralJsonValue(v);
        }
        return out;
    }
    return value;
}

function settingsStructuralPart(settings: Record<string, unknown> | undefined): string {
    if (!settings) return '';
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(settings)) {
        if (EPHEMERAL_SETTING_KEYS.has(k)) continue;
        out[k] = compactStructuralJsonValue(v);
    }
    return JSON.stringify(out);
}

/** 项目保存基线：对比 nodes/连线/分组/文本/涂鸦，不含 view（平移缩放不算未保存） */
export function computeProjectDirtySignature(payload: {
    nodes: CanvasNode[];
    connections: Connection[];
    groups: NodeGroup[];
    canvasTextBoxes: CanvasTextBox[];
    canvasDoodleStrokes: CanvasDoodleStroke[];
}): string {
    return JSON.stringify({
        n: computeNodesStructuralSignature(payload.nodes),
        c: payload.connections,
        g: payload.groups,
        t: payload.canvasTextBoxes,
        d: payload.canvasDoodleStrokes,
    });
}

/** 用于 dataVersion：排除仅进度/轮询字段的节点快照签名（不含 isGenerating，避免点击发送时全图 dataVersion+1） */

/** 【性能优化】按节点引用缓存签名片段：updateNode 是浅拷贝单节点，
 * 拖动/轮询时大部分节点引用不变，可跳过 JSON.stringify（settings 可能很大）。
 * 仅在缓存未命中或节点引用变化时重算该节点。 */
let nodeSignatureCache = new WeakMap<CanvasNode, string>();
let cachedSignatureNodes: CanvasNode[] | null = null;
let cachedSignatureResult = '';

/** 引用级快速路径：节点数组「长度 + 逐项引用」完全相同 → 签名必同。
 * 纯引用比较 O(N)，零字符串分配 —— 避免拖动/API 轮询期间每次全量 JSON.stringify
 * 产生海量临时字符串触发 Major GC（表现为 frameGap 秒级冻结）。 */
function nodeRefsEqual(a: CanvasNode[], b: CanvasNode[]): boolean {
    if (a === b) return true;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) return false;
    }
    return true;
}

export function computeNodesStructuralSignature(nodes: CanvasNode[]): string {
    // 引用级快捷路径：整个数组未变（React state 稳定时 useMemo/useEffect 一般不会走到）
    if (cachedSignatureNodes === nodes) return cachedSignatureResult;

    const parts: string[] = [String(nodes.length)];
    let hasCachedAll = true;
    for (const n of nodes) {
        const cached = nodeSignatureCache.get(n);
        if (cached !== undefined) {
            parts.push(cached);
            continue;
        }
        hasCachedAll = false;
        const part = [
            n.id,
            n.type,
            n.x,
            n.y,
            n.width ?? '',
            n.height ?? '',
            n.content ? compactStructuralString(n.content) : '',
            compactStructuralString(n.prompt ?? ''),
            settingsStructuralPart(n.settings as Record<string, unknown> | undefined),
        ].join('\x1f');
        nodeSignatureCache.set(n, part);
        parts.push(part);
    }
    const result = parts.join('\x1e');
    if (hasCachedAll) {
        // 全部命中缓存：可安全缓存整体结果（数组引用变化但内容等价时下次仍走引用捷径）
        cachedSignatureNodes = nodes;
        cachedSignatureResult = result;
    }
    return result;
}

/** 节点被替换/删除后清理其签名缓存；换签名格式时也要丢掉旧的巨型字符串条目 */
export function invalidateNodeStructuralSignatureCache(): void {
    nodeSignatureCache = new WeakMap();
    cachedSignatureNodes = null;
    cachedSignatureResult = '';
}

function nodesStructuralBodyEqual(prev: CanvasNode, next: CanvasNode): boolean {
    if (prev.id !== next.id || prev.type !== next.type) return false;
    if (prev.x !== next.x || prev.y !== next.y) return false;
    if (prev.width !== next.width || prev.height !== next.height) return false;
    if (prev.content !== next.content || prev.prompt !== next.prompt) return false;
    if (prev.errorMsg !== next.errorMsg) return false;
    if (prev.selectedPreviewImage !== next.selectedPreviewImage) return false;
    if (prev.previewMjImages !== next.previewMjImages) return false;
    if (prev.frames !== next.frames) return false;
    if (prev.selectedKeyframes !== next.selectedKeyframes) return false;
    if (prev.extractingFrames !== next.extractingFrames) return false;
    if (
        settingsStructuralPart(prev.settings as Record<string, unknown> | undefined) !==
        settingsStructuralPart(next.settings as Record<string, unknown> | undefined)
    ) {
        return false;
    }
    return true;
}

/** 是否仅为 API 轮询 / 生成中状态类变更（位置/连线/资源未变） */
export function isProgressOnlyNodeChange(prev: CanvasNode, next: CanvasNode): boolean {
    if (!nodesStructuralBodyEqual(prev, next)) return false;
    if (prev.isGenerating === next.isGenerating) return true;
    // 仅 isGenerating 翻转（开始/结束生成），不触发下游 dataVersion
    return true;
}

/** 是否只修改了 prompt。输入编辑只需刷新当前节点，不应沿连线广播所有下游节点。 */
export function isPromptOnlyNodeChange(prev: CanvasNode, next: CanvasNode): boolean {
    if (prev === next || prev.prompt === next.prompt) return false;
    const a = prev as unknown as Record<string, unknown>;
    const b = next as unknown as Record<string, unknown>;
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) {
        if (key === 'prompt') continue;
        if (!Object.is(a[key], b[key])) return false;
    }
    return true;
}

const GENERATING_UI_NODE_KEYS = new Set(['isGenerating', 'errorMsg']);
const GENERATING_UI_SETTING_KEYS = new Set(['isGenerating', 'progress', 'error']);

/**
 * 合并后的节点相对当前节点，是否只动了「生成中」点亮字段。
 * 这类 patch 不应换 CanvasNode[] 引用；壳/秒表走 runtime store + DOM class。
 */
export function isGeneratingUiOnlyNodeDiff(current: CanvasNode, next: CanvasNode): boolean {
    if (current === next) return true;
    const curr = current as unknown as Record<string, unknown>;
    const nxt = next as unknown as Record<string, unknown>;
    const keys = new Set([...Object.keys(curr), ...Object.keys(nxt)]);
    for (const key of keys) {
        if (key === 'settings') continue;
        if (GENERATING_UI_NODE_KEYS.has(key)) continue;
        if (!Object.is(curr[key], nxt[key])) return false;
    }
    const a = (current.settings ?? {}) as Record<string, unknown>;
    const b = (next.settings ?? {}) as Record<string, unknown>;
    const settingKeys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of settingKeys) {
        if (GENERATING_UI_SETTING_KEYS.has(key)) continue;
        if (!Object.is(a[key], b[key])) return false;
    }
    return true;
}

/**
 * 是否仅为 progress 轮询 tick（结构、isGenerating 均未变）。
 * 用于 CanvasNodeWrapper memo：跳过重渲染。
 */
export function isNodeProgressTickOnly(prev: CanvasNode, next: CanvasNode): boolean {
    if (prev === next) return true;
    if (!nodesStructuralBodyEqual(prev, next)) return false;
    if (prev.isGenerating !== next.isGenerating) return false;
    const prevSettings = (prev.settings ?? {}) as Record<string, unknown>;
    const nextSettings = (next.settings ?? {}) as Record<string, unknown>;
    if (prevSettings.isGenerating !== nextSettings.isGenerating) return false;
    return true;
}

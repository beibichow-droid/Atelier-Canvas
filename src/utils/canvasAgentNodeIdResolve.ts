import type { SafeCanvasAgentState } from './canvasAgentBridgeState';

export type AgentNodeIdContext = {
    lastNodeId?: string;
    lastGenNodeId?: string;
    lastInputNodeId?: string;
    /** 本轮 create_node 成功创建的节点（顺序） */
    createdNodeIds: string[];
    /** 本轮创建的 gen-image / gen-video / gen-3d */
    createdGenNodeIds: string[];
    /** 本轮创建的 input-image / preview 参考节点 */
    createdInputImageNodeIds: string[];
    /** create_node(imageIndex=N) 对应的真实参考节点，防模型乱序创建后连错图。 */
    inputImageNodeIdByIndex: Record<number, string>;
    /** 本轮写入过的 prompt，供自动发送回填 */
    promptByNodeId: Record<string, string>;
    /** 本轮实际写入过 prompt 的节点；跨轮缓存不得冒充本轮创作内容。 */
    promptNodeIdsThisTurn: string[];
};

const PROMPT_CACHE_KEY = 'qiaodoumay_agent_prompt_cache';
const PROMPT_CACHE_MAX = 200;

/** 跨轮持久化的节点 prompt 缓存（localStorage），供「继续」时回填，避免 gen-image 缺 prompt */
export function loadAgentPromptCache(): Record<string, string> {
    try {
        const raw = localStorage.getItem(PROMPT_CACHE_KEY);
        const obj = raw ? JSON.parse(raw) : {};
        return obj && typeof obj === 'object' ? (obj as Record<string, string>) : {};
    } catch {
        return {};
    }
}

function persistAgentPromptCache(cache: Record<string, string>): void {
    try {
        const keys = Object.keys(cache);
        if (keys.length > PROMPT_CACHE_MAX) {
            for (const k of keys.slice(0, keys.length - PROMPT_CACHE_MAX)) delete cache[k];
        }
        localStorage.setItem(PROMPT_CACHE_KEY, JSON.stringify(cache));
    } catch {
        /* ignore */
    }
}

export function createAgentNodeIdContext(): AgentNodeIdContext {
    // 从跨轮缓存恢复已写入过 prompt 的节点：保证「继续」新一轮还能拿到上一轮的提示词
    const cache = loadAgentPromptCache();
    return {
        createdNodeIds: [],
        createdGenNodeIds: [],
        createdInputImageNodeIds: [],
        inputImageNodeIdByIndex: {},
        promptByNodeId: cache,
        promptNodeIdsThisTurn: [],
    };
}

/** 清空跨轮 prompt 缓存（用户手动清空上下文时调用，避免旧 prompt 串场） */
export function clearAgentPromptCache(): void {
    try {
        localStorage.removeItem(PROMPT_CACHE_KEY);
    } catch {
        /* ignore */
    }
}

const AGENT_NODE_ID_PLACEHOLDER_RE =
    /^\{\{\s*(lastNodeId|lastCreatedNodeId|last_node_id|lastGenNodeId|NEW_NODE_\d+|new_node_\d+)\s*\}\}$/i;

/** 模型常杜撰的假 id：NEW_NODE_1 / NODE_1 / GEN_NODE_2 等 */
const SYNTHETIC_NODE_ID_RE =
    /^(?:\{\{\s*)?(?:(NEW|GEN)[_-]?)?NODE[_-]?(\d+)(?:\s*\}\})?$/i;

export type AgentNodeIdResolvePrefer = 'any' | 'reference' | 'gen';

const NODE_ID_FIELD_KEYS = new Set([
    'nodeId',
    'id',
    'from',
    'to',
    'fromNodeId',
    'toNodeId',
    'referenceNodeId',
    'referenceId',
]);

export function looksLikeAgentNodeIdPlaceholder(value: string): boolean {
    const trimmed = value.trim();
    if (!trimmed) return false;
    if (AGENT_NODE_ID_PLACEHOLDER_RE.test(trimmed)) return true;
    if (SYNTHETIC_NODE_ID_RE.test(trimmed)) return true;
    return (
        trimmed === 'lastNodeId' ||
        trimmed === 'lastCreatedNodeId' ||
        trimmed === 'last_node_id' ||
        trimmed === 'lastGenNodeId'
    );
}

function parseSyntheticNodeToken(value: string): { index: number; kind: 'new' | 'gen' | 'plain' } | null {
    const match = value.trim().match(SYNTHETIC_NODE_ID_RE);
    if (!match) return null;
    const n = parseInt(match[2], 10);
    if (!Number.isFinite(n) || n <= 0) return null;
    const prefix = String(match[1] || '').toLowerCase();
    const kind = prefix === 'gen' ? 'gen' : prefix === 'new' ? 'new' : 'plain';
    return { index: n - 1, kind };
}

function findFallbackLastNodeId(nodes?: Array<{ id: string; type: string }>): string | undefined {
    if (!nodes?.length) return undefined;
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
        const node = nodes[i];
        if (
            node.type === 'gen-image' ||
            node.type === 'gen-video' ||
            node.type === 'input-image' ||
            node.type === 'preview'
        ) {
            return node.id;
        }
    }
    return nodes[nodes.length - 1]?.id;
}

function findFallbackGenNodeId(nodes?: Array<{ id: string; type: string }>): string | undefined {
    if (!nodes?.length) return undefined;
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
        const node = nodes[i];
        if (node.type === 'gen-image' || node.type === 'gen-video') return node.id;
    }
    return undefined;
}

type NamedNode = { id: string; type: string; nodeName?: string };

/** 模型常把 nodeName（如「下班封面生成」）当成 nodeId */
export function findAgentNodeIdByName(
    rawName: string,
    nodes: NamedNode[] | undefined,
    prefer: AgentNodeIdResolvePrefer = 'any',
): string | undefined {
    const name = rawName.trim();
    if (!name || !nodes?.length) return undefined;

    const rank = (node: NamedNode): number => {
        if (prefer === 'gen') {
            if (node.type === 'gen-image' || node.type === 'gen-video') return 0;
            return 2;
        }
        if (prefer === 'reference') {
            if (node.type === 'input-image' || node.type === 'preview') return 0;
            return 2;
        }
        if (node.type === 'gen-image' || node.type === 'gen-video') return 0;
        if (node.type === 'input-image' || node.type === 'preview') return 1;
        return 2;
    };

    const exact = nodes.filter((n) => String(n.nodeName || '').trim() === name);
    if (exact.length === 1) return exact[0].id;
    if (exact.length > 1) {
        return [...exact].sort((a, b) => rank(a) - rank(b))[0]?.id;
    }

    const fuzzy = nodes.filter((n) => {
        const label = String(n.nodeName || '').trim();
        if (!label) return false;
        return label.includes(name) || name.includes(label);
    });
    if (fuzzy.length === 0) return undefined;
    return [...fuzzy].sort((a, b) => rank(a) - rank(b))[0]?.id;
}

export function resolveAgentNodeIdRef(
    raw: string,
    ctx: AgentNodeIdContext,
    state?: Pick<SafeCanvasAgentState, 'nodes'> | null,
    prefer: AgentNodeIdResolvePrefer = 'any',
): string {
    const trimmed = raw.trim();
    if (!trimmed) return '';

    if (!looksLikeAgentNodeIdPlaceholder(trimmed)) {
        const byId = state?.nodes?.some((n) => n.id === trimmed);
        if (byId) return trimmed;

        // 非占位符且不是画布 id：先按 nodeName 解析（下班封面生成 等）
        const byName = findAgentNodeIdByName(trimmed, state?.nodes, prefer);
        if (byName) return byName;

        if (!SYNTHETIC_NODE_ID_RE.test(trimmed)) {
            // 死名/错 id：按字段偏好回退到本轮节点，避免 run_generation 直接 node not found
            if (prefer === 'gen') {
                return (
                    ctx.lastGenNodeId ||
                    ctx.createdGenNodeIds[ctx.createdGenNodeIds.length - 1] ||
                    findFallbackGenNodeId(state?.nodes) ||
                    trimmed
                );
            }
            if (prefer === 'reference') {
                return (
                    ctx.lastInputNodeId ||
                    ctx.lastNodeId ||
                    findFallbackLastNodeId(state?.nodes) ||
                    trimmed
                );
            }
            return trimmed;
        }
        // 假 id（NEW_NODE_1 等）继续走下方 synthetic 解析
    }

    const synthetic = parseSyntheticNodeToken(trimmed);
    if (synthetic != null) {
        // GEN_NODE_n：明确指向本轮第 n 个 gen
        if (synthetic.kind === 'gen') {
            return (
                ctx.createdGenNodeIds[synthetic.index] ||
                ctx.lastGenNodeId ||
                findFallbackGenNodeId(state?.nodes) ||
                ''
            );
        }
        // NEW_NODE_n / NODE_n：按真实创建顺序（对齐旧版可预期语义）
        // 旧版没有 synthetic 映射；新版若优先 createdGenNodeIds 会把 NEW_NODE_1
        // 错绑到 gen，进而出现 input-image → input-image / gen → gen。
        const fromCreated = ctx.createdNodeIds[synthetic.index];
        if (fromCreated) return fromCreated;
        if (prefer === 'gen') {
            return (
                ctx.createdGenNodeIds[synthetic.index] ||
                ctx.lastGenNodeId ||
                findFallbackGenNodeId(state?.nodes) ||
                ctx.lastNodeId ||
                ''
            );
        }
        if (prefer === 'reference') {
            return (
                ctx.lastInputNodeId ||
                ctx.lastNodeId ||
                findFallbackLastNodeId(state?.nodes) ||
                ''
            );
        }
        return (
            ctx.lastGenNodeId ||
            ctx.lastNodeId ||
            findFallbackGenNodeId(state?.nodes) ||
            findFallbackLastNodeId(state?.nodes) ||
            ''
        );
    }

    const lower = trimmed.replace(/^\{\{\s*|\s*\}\}$/g, '').trim().toLowerCase();
    if (lower === 'lastgennodeid') {
        return (
            ctx.lastGenNodeId ||
            ctx.createdGenNodeIds[ctx.createdGenNodeIds.length - 1] ||
            findFallbackGenNodeId(state?.nodes) ||
            ctx.lastNodeId ||
            ''
        );
    }
    if (prefer === 'gen') {
        return (
            ctx.lastGenNodeId ||
            ctx.createdGenNodeIds[ctx.createdGenNodeIds.length - 1] ||
            findFallbackGenNodeId(state?.nodes) ||
            ctx.lastNodeId ||
            ''
        );
    }
    if (prefer === 'reference') {
        return (
            ctx.lastInputNodeId ||
            ctx.lastNodeId ||
            ctx.createdNodeIds[ctx.createdNodeIds.length - 1] ||
            findFallbackLastNodeId(state?.nodes) ||
            ''
        );
    }

    return (
        ctx.lastNodeId ||
        ctx.lastGenNodeId ||
        ctx.createdNodeIds[ctx.createdNodeIds.length - 1] ||
        findFallbackLastNodeId(state?.nodes) ||
        ''
    );
}

export function resolveAgentPayloadNodeIds(
    payload: Record<string, unknown>,
    ctx: AgentNodeIdContext,
    state?: Pick<SafeCanvasAgentState, 'nodes'> | null,
    options?: { deferActionsPlaceholders?: boolean },
): { payload: Record<string, unknown>; unresolved: string[] } {
    const unresolved: string[] = [];

    return {
        payload: resolveAgentObjectNodeIds(
            payload,
            ctx,
            state,
            unresolved,
            options?.deferActionsPlaceholders === true,
        ),
        unresolved,
    };
}

function preferForNodeIdField(key: string): AgentNodeIdResolvePrefer {
    if (key === 'from' || key === 'fromNodeId' || key === 'referenceNodeId' || key === 'referenceId') {
        return 'reference';
    }
    if (key === 'to' || key === 'toNodeId' || key === 'nodeId') {
        return 'gen';
    }
    return 'any';
}

function resolveAgentObjectNodeIds(
    payload: Record<string, unknown>,
    ctx: AgentNodeIdContext,
    state: Pick<SafeCanvasAgentState, 'nodes'> | null | undefined,
    unresolved: string[],
    deferActionsPlaceholders = false,
): Record<string, unknown> {
    const out: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(payload)) {
        if (NODE_ID_FIELD_KEYS.has(key) && typeof value === 'string') {
            const prefer = preferForNodeIdField(key);
            const trimmed = value.trim();
            if (!trimmed) {
                out[key] = value;
                continue;
            }
            const exists = state?.nodes?.some((n) => n.id === trimmed);
            if (exists) {
                out[key] = trimmed;
                continue;
            }
            // 占位符 / 假 id / nodeName（如「下班封面生成」）一律走统一解析
            if (
                looksLikeAgentNodeIdPlaceholder(trimmed) ||
                SYNTHETIC_NODE_ID_RE.test(trimmed) ||
                Boolean(state?.nodes?.length)
            ) {
                const resolved = resolveAgentNodeIdRef(trimmed, ctx, state, prefer);
                if (!resolved) unresolved.push(value);
                out[key] = resolved || value;
            } else {
                out[key] = value;
            }
            continue;
        }

        if (key === 'actions' && Array.isArray(value)) {
            // batch_actions：子步骤占位符留给逐步执行时解析（同批 create→NEW_NODE_1）
            if (deferActionsPlaceholders) {
                out[key] = value;
            } else {
                out[key] = value.map((item) => {
                    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
                    return resolveAgentObjectNodeIds(
                        item as Record<string, unknown>,
                        ctx,
                        state,
                        unresolved,
                        false,
                    );
                });
            }
            continue;
        }

        if ((key === 'fromNodes' || key === 'refs') && Array.isArray(value)) {
            out[key] = value.map((item) => {
                if (typeof item !== 'string') return item;
                const trimmed = item.trim();
                if (!trimmed) return item;
                if (state?.nodes?.some((n) => n.id === trimmed)) return trimmed;
                if (
                    looksLikeAgentNodeIdPlaceholder(trimmed) ||
                    SYNTHETIC_NODE_ID_RE.test(trimmed) ||
                    Boolean(state?.nodes?.length)
                ) {
                    const resolved = resolveAgentNodeIdRef(trimmed, ctx, state, 'reference');
                    if (!resolved) unresolved.push(item);
                    return resolved || item;
                }
                return item;
            });
            continue;
        }

        out[key] = value;
    }

    return out;
}

export function rememberAgentNodePrompt(
    ctx: AgentNodeIdContext,
    nodeId: string,
    prompt: string | undefined,
): void {
    const id = nodeId.trim();
    const text = String(prompt || '').trim();
    if (!id || !text) return;
    ctx.promptByNodeId[id] = text;
    if (!ctx.promptNodeIdsThisTurn.includes(id)) ctx.promptNodeIdsThisTurn.push(id);
    // 持久化到跨轮缓存：即使本轮结束/重新开始（点「继续」），prompt 也不会丢
    const cache = loadAgentPromptCache();
    cache[id] = text;
    persistAgentPromptCache(cache);
}

export function updateAgentNodeIdContext(
    ctx: AgentNodeIdContext,
    toolName: string,
    args: Record<string, unknown>,
    result: {
        ok: boolean;
        nodeId?: string;
        targetNodeId?: string;
    },
    resolvePayload: (args: Record<string, unknown>) => Record<string, unknown>,
): void {
    if (!result.ok || toolName !== 'execute_canvas_action') return;

    const action = String(args.action || '').trim();
    const payload = resolvePayload(args);
    const type = String(payload.type || '').trim();

    if (result.targetNodeId) {
        ctx.lastNodeId = result.targetNodeId;
    } else if (result.nodeId) {
        ctx.lastNodeId = result.nodeId;
    }

    if (action === 'create_node' && result.nodeId) {
        if (!ctx.createdNodeIds.includes(result.nodeId)) {
            ctx.createdNodeIds.push(result.nodeId);
        }
        if (type === 'gen-image' || type === 'gen-video' || type === 'gen-3d') {
            if (!ctx.createdGenNodeIds.includes(result.nodeId)) {
                ctx.createdGenNodeIds.push(result.nodeId);
            }
            ctx.lastGenNodeId = result.nodeId;
        }
        if (type === 'input-image' || type === 'preview') {
            ctx.lastInputNodeId = result.nodeId;
            if (!ctx.createdInputImageNodeIds.includes(result.nodeId)) {
                ctx.createdInputImageNodeIds.push(result.nodeId);
            }
            const rawImageIndex = Number(payload.imageIndex);
            const imageIndex = Number.isInteger(rawImageIndex) && rawImageIndex > 0
                ? rawImageIndex
                : ctx.createdInputImageNodeIds.indexOf(result.nodeId) + 1;
            ctx.inputImageNodeIdByIndex[imageIndex] = result.nodeId;
        }
        return;
    }

    if (action === 'connect_nodes') {
        const to = String(payload.to || payload.toNodeId || '').trim();
        if (to) {
            ctx.lastNodeId = to;
            const toType = String(payload.toType || '').trim();
            if (toType === 'gen-image' || toType === 'gen-video' || toType === 'gen-3d') ctx.lastGenNodeId = to;
        }
        return;
    }

    if (action === 'update_node' || action === 'select_node' || action === 'run_generation') {
        const nodeId = String(payload.nodeId || payload.id || result.nodeId || '').trim();
        if (nodeId) {
            ctx.lastNodeId = nodeId;
            if (action === 'run_generation') ctx.lastGenNodeId = nodeId;
        }
    }
}

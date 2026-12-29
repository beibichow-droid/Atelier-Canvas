import type { ChatAgentReferenceAsset, ChatAgentReferencePoolItem, ChatAgentReferenceRoleLabel } from '../types';
import type { ChatAgentImageAssetHint } from './codexImageBridge';
import { agentSafeDisplayName, extractReferenceVisualRouting, isGenericReferenceName } from './chatAgentVisionAnalysis';
import type { ChatAgentStandingBrief } from './chatAgentStandingBrief';
import { acceptHistoryListDisplayUrl } from './historyListLoadPolicy';

export type { ChatAgentReferencePoolItem };

const ROLE_LABEL: Record<ChatAgentReferenceRoleLabel, string> = {
    style: '风格/版式',
    character: '角色/主体',
    primary: '共同参考',
    supplementary: '补充',
};

const MAX_POOL_ITEMS = 24;

function safeUrl(value?: string): string | undefined {
    const url = String(value || '').trim();
    if (!url || /^data:/i.test(url)) return undefined;
    return url;
}

function extractFactBlock(pixelFacts: string, imageIndex: number): string {
    const text = String(pixelFacts || '');
    const headings = [...text.matchAll(/图\s*(\d+)\s*(?:名称|命名|短名)\s*[：:]/g)];
    const heading = headings.find((match) => Number(match[1]) === imageIndex);
    if (!heading) return '';
    const start = heading.index ?? 0;
    const offset = headings.indexOf(heading);
    const end = offset + 1 < headings.length ? (headings[offset + 1].index ?? text.length) : text.length;
    return text
        .slice(start, end)
        .replace(/建议职责\s*[：:][^\n\r]+/g, '')
        .replace(/是否采用\s*[：:][^\n\r]+/g, '')
        .replace(/主要任务[\s\S]*$/g, '')
        .replace(/\n{2,}/g, '\n')
        .trim()
        .slice(0, 360);
}

function buildUsage(
    task: string,
    rank: 'primary' | 'secondary',
    role: ChatAgentReferenceRoleLabel,
    title: string,
): string {
    const job = task || '当前成品';
    const rankLabel = rank === 'primary' ? '主要' : '次要';
    const roleLabel = ROLE_LABEL[role];
    if (role === 'style') {
        return `作为${job}的${rankLabel}${roleLabel}参考；只借${title}的媒介、配色和版式，不要换成它的主体或标题。`;
    }
    if (role === 'character') {
        return `用于${job}的${rankLabel}${roleLabel}；保留${title}的身份、五官和道具，不要改成品品类。`;
    }
    return `作为${job}的${rankLabel}${roleLabel}；按看见的像素使用${title}，不要用文件名理解它。`;
}

export function referencePoolRoleLabel(role: ChatAgentReferenceRoleLabel): string {
    return ROLE_LABEL[role];
}

export function sanitizeReferencePool(raw: unknown): ChatAgentReferencePoolItem[] | undefined {
    if (!Array.isArray(raw)) return undefined;
    const items = raw.flatMap((item, index) => {
        if (!item || typeof item !== 'object') return [];
        const row = item as Partial<ChatAgentReferencePoolItem>;
        const assetId = String(row.assetId || '').trim();
        if (!assetId) return [];
        const role: ChatAgentReferenceRoleLabel =
            row.role === 'style' || row.role === 'character' || row.role === 'supplementary'
                ? row.role
                : 'primary';
        return [{
            id: String(row.id || assetId || `ref-${index + 1}`),
            assetId,
            refId: String(row.refId || `R${index + 1}`).trim() || `R${index + 1}`,
            title: (() => {
                const raw = String(row.title || '').trim();
                return raw && !isGenericReferenceName(raw) ? raw : `参考${index + 1}`;
            })(),
            preview: acceptHistoryListDisplayUrl(safeUrl(row.preview)),
            url: safeUrl(row.url),
            role,
            rank: row.rank === 'secondary' ? 'secondary' : 'primary',
            usage: String(row.usage || '').trim(),
            facts: String(row.facts || '').trim(),
            source: row.source === 'history' || row.source === 'this_turn' ? row.source : undefined,
            consumed: row.consumed === true,
            consumedUsage: String(row.consumedUsage || '').trim() || undefined,
        } satisfies ChatAgentReferencePoolItem];
    }).slice(0, MAX_POOL_ITEMS);
    return items.length ? items : undefined;
}

export function upsertChatAgentReferencePool(input: {
    previous?: ChatAgentReferencePoolItem[] | null;
    assets?: ChatAgentImageAssetHint[];
    pixelFacts?: string;
    standingBrief?: ChatAgentStandingBrief | null;
}): ChatAgentReferencePoolItem[] {
    const assets = (input.assets || []).filter((asset) => asset.kind !== 'video');
    const previous = sanitizeReferencePool(input.previous) || [];
    if (assets.length === 0) return previous;
    const thisTurn = assets.filter((asset) => asset.source !== 'history');
    const routing = extractReferenceVisualRouting(input.pixelFacts || '', thisTurn.length);
    const task = String(input.standingBrief?.primaryTask || '').trim();
    const previousById = new Map(previous.map((item) => [item.assetId, item]));
    const seen = new Set<string>();
    const live = assets.map((asset, index) => {
        seen.add(asset.assetId);
        const thisTurnIndex = thisTurn.findIndex((item) => item.assetId === asset.assetId);
        const imageIndex = thisTurnIndex >= 0 ? thisTurnIndex + 1 : 0;
        const route = imageIndex ? routing[imageIndex] || {} : {};
        const prev = previousById.get(asset.assetId);
        const role = route.role || prev?.role || 'primary';
        const rank = route.rank
            || prev?.rank
            || (role === 'character' || role === 'style' ? 'primary' : 'secondary');
        const keptTitle = prev?.title && !isGenericReferenceName(prev.title) ? prev.title : '';
        const title = route.semanticLabel
            || keptTitle
            || agentSafeDisplayName(asset.name, `参考${index + 1}`);
        const facts = (imageIndex ? extractFactBlock(input.pixelFacts || '', imageIndex) : '')
            || prev?.facts
            || '';
        const preview = acceptHistoryListDisplayUrl(safeUrl(asset.displayUrl))
            || acceptHistoryListDisplayUrl(safeUrl(asset.url))
            || acceptHistoryListDisplayUrl(prev?.preview);
        const url = safeUrl(asset.url) || prev?.url;
        const tagged = Boolean(route.semanticLabel || facts);
        return {
            id: prev?.id || asset.assetId || `ref-${index + 1}`,
            assetId: asset.assetId,
            refId: `R${index + 1}`,
            title,
            preview,
            url,
            role,
            rank,
            usage: tagged || !prev?.usage
                ? buildUsage(task, rank, role, title)
                : prev.usage,
            facts,
            source: asset.source || prev?.source,
            consumed: prev?.consumed,
            consumedUsage: prev?.consumedUsage,
        } satisfies ChatAgentReferencePoolItem;
    });
    const archived = previous.filter((item) => !seen.has(item.assetId));
    return [...live, ...archived].slice(0, MAX_POOL_ITEMS);
}

export function applyReferencePoolToAssets(
    assets: ChatAgentReferenceAsset[],
    pool?: ChatAgentReferencePoolItem[] | null,
): ChatAgentReferenceAsset[] {
    if (!pool?.length) return assets;
    return assets.map((asset) => {
        const item = (asset.assetId && pool.find((row) => row.assetId === asset.assetId))
            || pool.find((row) => row.refId === `R${asset.index}`);
        if (!item || isGenericReferenceName(item.title)) return asset;
        return { ...asset, name: item.title, role: item.role };
    });
}

function citeFacts(item: ChatAgentReferencePoolItem): string {
    return String(item.facts || '')
        .replace(/图\s*\d+\s*(?:名称|命名|短名)\s*[：:][^\n\r]*/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80);
}

export function referencePoolCiteLabel(role: ChatAgentReferenceRoleLabel | string): string {
    if (role === 'style') return '视觉';
    if (role === 'character') return '主体';
    if (role === 'supplementary') return '补充';
    return '共同';
}

export function formatReferenceCiteLine(
    item: ChatAgentReferencePoolItem,
    use?: string,
): string {
    const role = use || item.role;
    const body = citeFacts(item);
    return `【${referencePoolCiteLabel(role)}】取自${item.title}${body ? `：${body}` : ''}`;
}

export function formatReferencePoolPrompt(items?: ChatAgentReferencePoolItem[] | null): string {
    const pool = (items || []).filter((item) => item.assetId);
    if (pool.length === 0) return '';
    return [
        '【参考池｜语义名给 Agent，文件名无效】',
        ...pool.map((item) => [
            `${item.refId} ${item.title}｜${item.rank === 'primary' ? '锚点·主要' : '次要'}·${ROLE_LABEL[item.role]}`,
            formatReferenceCiteLine(item),
            item.usage ? `用法：${item.usage}` : '',
            item.consumed && item.consumedUsage ? `本轮采用：${item.consumedUsage}` : '',
        ].filter(Boolean).join('\n')),
        '写 prompt 用「【视觉】取自{名称}」「【主体】取自{名称}」；nodeName 用「{品类}-{差异}」；references 只写采用的 refId。不要用乱文件名理解参考，也不要找画布假 nodeId。',
    ].join('\n');
}

export function groundPromptWithReferencePool(
    prompt: string,
    references: unknown,
    pool?: ChatAgentReferencePoolItem[] | null,
): string {
    const text = String(prompt || '').trim();
    if (!text || !pool?.length) return text;
    if (/【(?:视觉|主体|补充|共同)】取自/.test(text)) return text;
    const refs = Array.isArray(references) ? references : [];
    const lines = refs.flatMap((raw) => {
        if (!raw || typeof raw !== 'object') return [];
        const ref = raw as { refId?: string; use?: string };
        const item = pool.find((row) => row.refId === String(ref.refId || '').trim());
        if (!item || isGenericReferenceName(item.title)) return [];
        return [formatReferenceCiteLine(item, ref.use)];
    });
    if (!lines.length) return text;
    return `${text}\n${lines.join('\n')}`;
}

export function markReferencePoolConsumed(
    pool: ChatAgentReferencePoolItem[] | undefined,
    references: unknown,
): ChatAgentReferencePoolItem[] | undefined {
    if (!pool?.length) return pool;
    const used = new Map<string, string>();
    for (const raw of Array.isArray(references) ? references : []) {
        if (!raw || typeof raw !== 'object') continue;
        const ref = raw as { refId?: string; use?: string };
        const refId = String(ref.refId || '').trim();
        if (!refId) continue;
        used.set(refId, referencePoolCiteLabel(ref.use || ''));
    }
    return pool.map((item) => {
        const cite = used.get(item.refId);
        if (!cite) return { ...item, consumed: false, consumedUsage: undefined };
        return {
            ...item,
            consumed: true,
            consumedUsage: `本轮${cite}：${item.title}`,
        };
    });
}

export function isGenericCanvasNodeName(name: string | undefined): boolean {
    const value = String(name || '').trim();
    if (!value) return true;
    if (isGenericReferenceName(value)) return true;
    return /^(?:海报|参考|成品|节点)\d+$/.test(value) || /^(?:image|untitled|未命名|gen-image)$/i.test(value);
}

export function pickReferencePoolSubject(pool?: ChatAgentReferencePoolItem[] | null): string {
    const items = (pool || []).filter((item) => (
        item.title && !isGenericReferenceName(item.title) && !/^参考\d+$/.test(item.title)
    ));
    const CRAFT = /邀请函|海报|封面|详情页|菜单|包装|卡片|名片|立牌|展板|页面|图鉴|KV|主视觉/i;
    return items.find((item) => CRAFT.test(item.title))?.title
        || items.find((item) => item.rank === 'primary')?.title
        || items[0]?.title
        || '';
}

export function referencePoolCardMeta(item: ChatAgentReferencePoolItem): string {
    const role = ROLE_LABEL[item.role];
    const head = item.rank === 'primary' ? `锚点·${role}` : `次要·${role}`;
    return item.consumed ? `${head} · 本轮采用` : head;
}

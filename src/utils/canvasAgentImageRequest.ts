import { stripChatAgentInternalReferenceInstructions } from './chatAgentReferenceSemantics';
import { canvasAgentImageRevision, readCanvasAgentImageRevision } from './canvasAgentImageDesign';
import type { CanvasNode, ChatAgentReferencePoolItem } from '../types';

export type CanvasAgentImageReference = {
    refId?: string;
    /** Captured by the chat loop; reject a changed attachment set instead of rebinding R numbers. */
    assetId?: string;
    nodeId?: string;
    facts?: string;
    use: 'primary' | 'style' | 'character' | 'supplementary';
};

/**
 * 参考图不进画布时，模型仍可能把上一轮 assetId / 「R1」写成 nodeId。
 * 能对上附件就改成 refId，避免「参考节点 ID 无效」。
 */
export function healCanvasAgentImageReferences(
    source: unknown[],
    options: {
        assets?: Array<{ assetId?: string }>;
        canvasNodeIds?: Iterable<string>;
    } = {},
): unknown[] {
    const assets = options.assets ?? [];
    const canvasIds = new Set(options.canvasNodeIds ?? []);
    const used = new Set<string>();
    const asRef = (item: Record<string, unknown>, refId: string) => {
        const next: Record<string, unknown> = { ...item, refId };
        delete next.nodeId;
        return next;
    };
    const unusedRef = (preferred: string) => {
        if (!used.has(preferred)) return preferred;
        for (let i = 1; i <= assets.length; i += 1) {
            const id = `R${i}`;
            if (!used.has(id)) return id;
        }
        return preferred;
    };
    return source.map((raw, index) => {
        if (!raw || typeof raw !== 'object') return raw;
        const item = { ...(raw as Record<string, unknown>) };
        const refId = String(item.refId || '').trim();
        const nodeId = String(item.nodeId || '').trim();
        if (refId && /^R[1-9]\d*$/u.test(refId) && !nodeId) {
            used.add(refId);
            return item;
        }
        if (refId && nodeId) {
            used.add(refId);
            return asRef(item, refId);
        }
        if (/^R[1-9]\d*$/u.test(nodeId)) {
            const id = unusedRef(nodeId);
            used.add(id);
            return asRef(item, id);
        }
        const named = /^图\s*([1-9]\d*)$/u.exec(nodeId);
        if (named) {
            const id = unusedRef(`R${named[1]}`);
            used.add(id);
            return asRef(item, id);
        }
        const assetIndex = assets.findIndex((asset) => asset.assetId && asset.assetId === nodeId);
        if (assetIndex >= 0) {
            const id = unusedRef(`R${assetIndex + 1}`);
            used.add(id);
            return asRef(item, id);
        }
        if (nodeId && canvasIds.has(nodeId)) {
            used.add(`node:${nodeId}`);
            return item;
        }
        if (nodeId && assets.length > 0) {
            const use = String(item.use || 'primary');
            const preferLast = use === 'character' || use === 'subject';
            const fallback = preferLast && assets.length >= 2 ? assets.length : Math.min(index + 1, assets.length);
            const id = unusedRef(`R${fallback}`);
            used.add(id);
            return asRef(item, id);
        }
        return item;
    }).filter((raw) => {
        if (!raw || typeof raw !== 'object') return true;
        const item = raw as Record<string, unknown>;
        const refId = String(item.refId || '').trim();
        const nodeId = String(item.nodeId || '').trim();
        const key = refId ? `asset:${refId}` : nodeId ? `node:${nodeId}` : '';
        if (!key) return true;
        if (used.has(`seen:${key}`)) return false;
        used.add(`seen:${key}`);
        return true;
    });
}

function readReferenceNodeId(raw: unknown): string {
    if (!raw || typeof raw !== 'object') return '';
    return String((raw as Record<string, unknown>).nodeId || '').trim();
}

/**
 * 成品 gen-image 不能当连线参考。定向强化时把成品 nodeId 收成 revisionOf，
 * 并补全缺失的 imageRevision，避免「参考节点直连被拒」。
 */
export function promoteGenImageRefsToRevision(
    payload: Record<string, unknown>,
    nodes: CanvasNode[],
): Record<string, unknown> {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const asRevision = (nodeId: string) => {
        const node = byId.get(nodeId);
        if (!node || node.type !== 'gen-image') return undefined;
        const imageRevision = canvasAgentImageRevision(node);
        if (!imageRevision) return undefined;
        return { nodeId: node.id, imageRevision };
    };
    const next: Record<string, unknown> = { ...payload };
    const refs = Array.isArray(next.references)
        ? [...(next.references as unknown[])]
        : Array.isArray(next.referenceNodeIds)
            ? (next.referenceNodeIds as unknown[]).map((nodeId) => ({ nodeId: String(nodeId || ''), use: 'primary' }))
            : [];
    let revisionNodeId = '';
    const rawRevision = next.revisionOf && typeof next.revisionOf === 'object' && !Array.isArray(next.revisionOf)
        ? next.revisionOf as Record<string, unknown>
        : null;
    if (rawRevision) {
        const nodeId = String(rawRevision.nodeId || '').trim();
        const imageRevision = String(rawRevision.imageRevision || '').trim();
        if (nodeId && imageRevision) {
            revisionNodeId = nodeId;
        } else if (nodeId) {
            const filled = asRevision(nodeId);
            if (filled) {
                next.revisionOf = filled;
                revisionNodeId = filled.nodeId;
            } else {
                delete next.revisionOf;
            }
        }
    }
    if (!revisionNodeId) {
        const index = refs.findIndex((raw) => {
            const nodeId = readReferenceNodeId(raw);
            return Boolean(nodeId && byId.get(nodeId)?.type === 'gen-image');
        });
        if (index >= 0) {
            const filled = asRevision(readReferenceNodeId(refs[index]));
            if (filled) {
                next.revisionOf = filled;
                revisionNodeId = filled.nodeId;
                refs.splice(index, 1);
            }
        }
    } else {
        const kept = refs.filter((raw) => readReferenceNodeId(raw) !== revisionNodeId);
        if (kept.length !== refs.length) {
            refs.length = 0;
            refs.push(...kept);
        }
    }
    if (Array.isArray(next.references) || Array.isArray(next.referenceNodeIds) || next.revisionOf) {
        next.references = refs;
    }
    return next;
}

/** 已有风格参考时，把参考池里的主要主体补进 references，避免提示词只 @ 风格。 */
export function ensureStandingReferences(
    source: unknown[],
    pool?: ChatAgentReferencePoolItem[] | null,
): unknown[] {
    const refs = source.filter((item) => item && typeof item === 'object') as Record<string, unknown>[];
    if (refs.length === 0 || refs.length >= 4 || !pool?.length) return source;
    const used = new Set(refs.map((item) => String(item.refId || '').trim()).filter(Boolean));
    const uses = refs.map((item) => String(item.use || ''));
    const hasCharacter = uses.some((use) => use === 'character' || use === 'primary');
    if (hasCharacter) return refs;
    const subject = pool.find((item) => item.role === 'character' && item.rank === 'primary')
        || pool.find((item) => item.role === 'character')
        || pool.find((item) => item.rank === 'primary' && item.role !== 'style');
    if (!subject?.refId || used.has(subject.refId)) return refs;
    return [...refs, { refId: subject.refId, use: 'character' }];
}

/** R numbers are turn attachment identities; @ numbers are slots in this request only. */
export function readCanvasAgentImageReferences(payload: Record<string, unknown>): CanvasAgentImageReference[] {
    const source = payload.references ?? (Array.isArray(payload.referenceNodeIds)
        ? payload.referenceNodeIds.map((nodeId) => ({ nodeId, use: 'primary' })) : undefined);
    if (!Array.isArray(source)) throw new Error('gen_image requires references[]; use [] for text-to-image');
    const revision = readCanvasAgentImageRevision(payload.revisionOf);
    if (source.length + (revision ? 1 : 0) > 4) throw new Error('gen_image supports at most 4 references including the revision image');
    const seen = new Set<string>();
    return source.map((raw): CanvasAgentImageReference | null => {
        const item = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
        const refId = typeof item.refId === 'string' ? item.refId.trim() : '';
        const nodeId = typeof item.nodeId === 'string' ? item.nodeId.trim() : '';
        if (Boolean(refId) === Boolean(nodeId)) throw new Error('each reference requires exactly one refId or nodeId');
        if (refId && !/^R[1-9]\d*$/u.test(refId)) throw new Error(`invalid attachment reference: ${refId}; use R1, R2...`);
        const use = item.use === 'subject' ? 'character' : String(item.use || 'primary');
        if (!['primary', 'style', 'character', 'supplementary'].includes(use)) {
            throw new Error(`invalid reference use: ${use}; omit excluded images from references[]`);
        }
        const key = refId ? `asset:${refId}` : `node:${nodeId}`;
        if (seen.has(key)) return null;
        seen.add(key);
        return { ...(refId ? { refId, ...(typeof item.assetId === 'string' ? { assetId: item.assetId } : {}) } : { nodeId }),
            ...(typeof item.facts === 'string' && item.facts.trim() ? { facts: item.facts.trim().slice(0, 600) } : {}),
            use: use as CanvasAgentImageReference['use'] };
    }).filter((item): item is CanvasAgentImageReference => Boolean(item));
}

function mentionMissingReferenceSlots(prompt: string, references: CanvasAgentImageReference[]): string {
    let value = prompt;
    references.forEach((ref, index) => {
        const slot = index + 1;
        if (new RegExp(`@(?:图片)?${slot}\\b`).test(value)) return;
        if (ref.use === 'character' || ref.use === 'primary') {
            if (/主体[：:]/.test(value)) {
                value = value.replace(/主体[：:]\s*/, `主体：@${slot} `);
            } else if (value.trim().length >= 8) {
                value = `以@${slot}为角色主体。${value}`;
            }
            return;
        }
        if (ref.use === 'style' && /视觉风格[：:]/.test(value)) {
            value = value.replace(/视觉风格[：:]\s*/, `视觉风格：@${slot} `);
        }
    });
    return value;
}

export function compileCanvasAgentImagePrompt(prompt: string, references: CanvasAgentImageReference[]): string {
    const cn = '一二三四五六七八九十';
    const rewritten = stripChatAgentInternalReferenceInstructions(prompt).replace(
        /(?<!@)(?:参考图|附件图|图|\bR)\s*([一二三四五六七八九十]|[1-9]\d*)/gu,
        (full, token: string) => {
            const index = /^\d+$/u.test(token) ? Number(token) : cn.indexOf(token) + 1;
            const slot = references.findIndex((ref) => ref.refId === `R${index}`);
            // Excluded references remain plain text constraints, never materialized or assigned a slot.
            return slot >= 0 ? `@${slot + 1}` : full;
        },
    );
    const value = mentionMissingReferenceSlots(rewritten, references)
        .replace(/@(?:图片)?(\d+)/g, (full, token: string) => {
            const slot = Number(token);
            return slot >= 1 && slot <= references.length ? `@${slot}` : '';
        })
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\s+([，。；、,.!?])/g, '$1');
    return value.trim();
}

const LOCAL_ASSET_REF_PREFIX = 'local-asset://';

/** 生成请求用的参考地址：有公网原图（OSS images/）就走 URL，否则 local-asset。 */
export function pickCanvasAgentGenerationReferenceUrl(asset: {
    assetId?: string;
    url?: string;
    displayUrl?: string;
}): string {
    const url = String(asset.url || '').trim();
    const display = String(asset.displayUrl || '').trim();
    const asOriginalHttp = (value: string) => {
        if (!/^https?:\/\//i.test(value)) return '';
        if (/\/thumbnails\//i.test(value)) return '';
        return value;
    };
    return (
        asOriginalHttp(url)
        || asOriginalHttp(display)
        || (/^https?:\/\//i.test(url) ? url : '')
        || (asset.assetId ? `${LOCAL_ASSET_REF_PREFIX}${asset.assetId}` : '')
        || display
        || url
    );
}

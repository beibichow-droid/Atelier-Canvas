import type { CanvasNode, Connection, NodeGroup } from '../types';
import { GROUP_COLORS } from '../types';
import { createNode } from './nodeFactory';
import { generateGroupId } from './groupHelpers';
import type { ScriptParseAssetItem, ScriptParseAssetRole, ScriptParseResult, ScriptParseShotRow } from './scriptParse';
import { buildAssetSheetPrompt, inferShotRefs, listScriptParseAssets, replacePromptVisualStyle, rewritePromptMentionsToSlots } from './scriptParse';

export const SCRIPT_PARSE_GRID_GAP = 28;
export const SCRIPT_PARSE_GRID_COLS = 5;
export const SCRIPT_PARSE_ORIGIN_GAP_X = 80;
export const SCRIPT_PARSE_GROUP_TITLE_PAD = 36;

export type ScriptParseGridMode = 'image' | 'video' | 'assets';

export type ScriptParseGridPlan = {
    nodes: CanvasNode[];
    connections: Connection[];
    groups: NodeGroup[];
    outputNodeIds: string[];
    outputGroupIds: string[];
    assetKeys: string[];
};

function groupFrame(nodeIds: string[], placed: CanvasNode[], extraTop = SCRIPT_PARSE_GROUP_TITLE_PAD) {
    const members = placed.filter((n) => nodeIds.includes(n.id));
    if (!members.length) return { x: 0, y: 0, width: 0, height: 0 };
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of members) {
        minX = Math.min(minX, n.x);
        minY = Math.min(minY, n.y);
        maxX = Math.max(maxX, n.x + n.width);
        maxY = Math.max(maxY, n.y + n.height);
    }
    const pad = 20;
    return {
        x: minX - pad,
        y: minY - pad - extraTop,
        width: maxX - minX + pad * 2,
        height: maxY - minY + pad * 2 + extraTop,
    };
}

function makeGroup(name: string, nodeIds: string[], placed: CanvasNode[], now: number): NodeGroup {
    const frame = groupFrame(nodeIds, placed);
    return {
        id: generateGroupId(),
        name,
        color: GROUP_COLORS[6] || '#3b82f6',
        nodeIds: [...nodeIds],
        frameX: frame.x,
        frameY: frame.y,
        frameWidth: frame.width,
        frameHeight: frame.height,
        createdAt: now,
        updatedAt: now,
    };
}

function originFor(source: CanvasNode): { x: number; y: number } {
    return { x: source.x + source.width + SCRIPT_PARSE_ORIGIN_GAP_X, y: source.y };
}

function cellPos(origin: { x: number; y: number }, index: number, size: { width: number; height: number }) {
    const col = index % SCRIPT_PARSE_GRID_COLS;
    const row = Math.floor(index / SCRIPT_PARSE_GRID_COLS);
    return {
        x: origin.x + col * (size.width + SCRIPT_PARSE_GRID_GAP),
        y: origin.y + row * (size.height + SCRIPT_PARSE_GRID_GAP),
    };
}

function assetPrompt(item: ScriptParseAssetItem, globalStyle?: string): string {
    return replacePromptVisualStyle(String(item.prompt || '').trim() || buildAssetSheetPrompt(item, globalStyle), globalStyle);
}

export function resolveScriptParseShotRefs(
    row: ScriptParseShotRow,
    result: ScriptParseResult,
    existingNodes: CanvasNode[],
): ScriptParseAssetItem[] {
    const live = new Set(existingNodes.map((item) => item.id));
    const catalog = listScriptParseAssets(result);
    const refs = inferShotRefs(row, result);
    const keys = [...refs.characters, ...refs.scenes, ...refs.props];
    const seen = new Set<string>();
    const out: ScriptParseAssetItem[] = [];
    for (const key of keys) {
        const hit = catalog.find((item) => item.key === key || item.name === key);
        if (!hit?.nodeId || !live.has(hit.nodeId) || seen.has(hit.nodeId)) continue;
        seen.add(hit.nodeId);
        out.push(hit);
    }
    return out;
}

function findShotImageNode(row: ScriptParseShotRow, existingNodes: CanvasNode[]): CanvasNode | undefined {
    return existingNodes.find(
        (item) =>
            item.type === 'gen-image' &&
            item.settings?.scriptParseGridKind === 'image' &&
            Number(item.settings?.scriptParseShotNo) === row.shotNo,
    );
}

function refRole(role: ScriptParseAssetRole): Connection['referenceRole'] {
    if (role === 'character') return 'character';
    if (role === 'scene') return 'scene';
    return 'supplementary';
}

function nodePreviewUrl(node: CanvasNode | undefined): string {
    if (!node) return '';
    const content = typeof node.content === 'string' ? node.content.trim() : '';
    if (content) return content;
    const images = node.settings?.generatedImages as Array<{ fullUrl?: string; url?: string }> | undefined;
    return String(images?.[0]?.fullUrl || images?.[0]?.url || '').trim();
}

export function planScriptParseGrid(opts: {
    sourceNode: CanvasNode;
    result: ScriptParseResult;
    mode: ScriptParseGridMode;
    generateId: () => string;
    existingNodes: CanvasNode[];
    assetKey?: string;
}): ScriptParseGridPlan {
    const { sourceNode, result, mode, generateId, existingNodes, assetKey } = opts;
    const onlyAssetKey = typeof assetKey === 'string' && assetKey.trim() ? assetKey.trim() : undefined;
    const origin = originFor(sourceNode);
    const now = Date.now();
    const nodes: CanvasNode[] = [];
    const connections: Connection[] = [];
    const outputNodeIds: string[] = [];
    const assetKeys: string[] = [];
    const empty = { nodes, connections, groups: [] as NodeGroup[], outputNodeIds, outputGroupIds: [] as string[], assetKeys };

    if (mode === 'assets') {
        const items: ScriptParseAssetItem[] = [
            ...result.assets.characters,
            ...result.assets.scenes,
            ...result.assets.props,
        ].filter((item) => !onlyAssetKey || item.key === onlyAssetKey);
        items.forEach((item, index) => {
            const id = generateId();
            const created = createNode(id, 'gen-image', origin.x, origin.y, `${item.role === 'character' ? '角色' : item.role === 'scene' ? '场景' : '道具'}｜${item.name}`, undefined, [
                ...existingNodes,
                ...nodes,
            ]);
            const pos = cellPos(origin, index, created);
            created.x = pos.x;
            created.y = pos.y;
            created.prompt = assetPrompt(item, result.globalStyle);
            created.settings = { ...created.settings, prompt: created.prompt, ratio: '2:1' };
            nodes.push(created);
            outputNodeIds.push(id);
            assetKeys.push(item.key);
            connections.push({ id: generateId(), from: sourceNode.id, to: id });
        });
        if (onlyAssetKey) return { ...empty, nodes, connections, outputNodeIds, assetKeys };
        const group = makeGroup(`资产｜${result.scriptTitle || sourceNode.nodeName || '脚本解析'}`, outputNodeIds, nodes, now);
        return { nodes, connections, groups: outputNodeIds.length ? [group] : [], outputNodeIds, outputGroupIds: outputNodeIds.length ? [group.id] : [], assetKeys };
    }

    const type = mode === 'video' ? 'gen-video' : 'gen-image';
    const rows: ScriptParseShotRow[] = result.rows.filter((row) =>
        mode === 'video' ? row.prompt.videoMotionPrompt.trim() : row.prompt.imagePrompt.trim(),
    );
    rows.forEach((row, index) => {
        const id = generateId();
        const label = `S${String(row.shotNo).padStart(2, '0')}｜${row.shotSize || '镜头'}｜${(row.scene || '分镜').slice(0, 12)}`;
        const created = createNode(id, type, origin.x, origin.y, label, undefined, [...existingNodes, ...nodes]);
        const pos = cellPos(origin, index, created);
        created.x = pos.x;
        created.y = pos.y;
        const promptRaw = mode === 'video' ? row.prompt.videoMotionPrompt : row.prompt.imagePrompt;
        const refs = resolveScriptParseShotRefs(row, result, existingNodes);
        const storyboard = mode === 'video' ? findShotImageNode(row, existingNodes) : undefined;
        const slotRefs = storyboard
            ? [...refs, { key: storyboard.id, role: 'scene' as const, name: storyboard.nodeName || '分镜图', desc: '', nodeId: storyboard.id, imageUrl: nodePreviewUrl(storyboard) }]
            : refs;
        const prompt = replacePromptVisualStyle(rewritePromptMentionsToSlots(promptRaw, result, slotRefs), result.globalStyle);
        const referenceImages = slotRefs.map((item) => String(item.imageUrl || '').trim()).filter(Boolean);
        created.prompt = prompt;
        created.settings = {
            ...created.settings,
            prompt,
            scriptParseGridKind: mode,
            scriptParseShotNo: row.shotNo,
            referenceImages,
            inputImageOrder: referenceImages,
            ...(mode === 'video' ? { duration: `${Math.max(4, Math.round(row.durationSec))}s` } : {}),
        };
        nodes.push(created);
        outputNodeIds.push(id);
        for (const item of refs) {
            connections.push({
                id: generateId(),
                from: item.nodeId as string,
                to: id,
                referenceRole: refRole(item.role),
            });
        }
        if (storyboard) {
            connections.push({ id: generateId(), from: storyboard.id, to: id, referenceRole: 'primary' });
        }
    });
    const title = result.scriptTitle || sourceNode.nodeName || '脚本解析';
    const groupName = mode === 'video' ? `分镜视频组·${title}` : `分镜图·${title}`;
    const group = makeGroup(groupName, outputNodeIds, nodes, now);
    return {
        nodes,
        connections,
        groups: outputNodeIds.length ? [group] : [],
        outputNodeIds,
        outputGroupIds: outputNodeIds.length ? [group.id] : [],
        assetKeys,
    };
}

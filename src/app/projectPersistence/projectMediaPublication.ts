import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, NodeSettings } from '../../types';

const layoutKeys = new Set(['x', 'y', 'width', 'height', 'nodeName']);
/** 用户换过素材则整节点跳过，避免新 content 配上旧预览。prompt 等非身份设置不否决。 */
const mediaIdentityKeys = new Set([
    'content', 'previewType', 'maskContent', 'videoFileName', '_localFilePath', '_contentAssetId',
]);

function sameMediaIdentity(live: CanvasNode, base: CanvasNode) {
    return [...mediaIdentityKeys].every((key) => Object.is(live[key as keyof CanvasNode], base[key as keyof CanvasNode]));
}

function mergeSettings(base?: NodeSettings, candidate?: NodeSettings, live?: NodeSettings) {
    const from = (value?: NodeSettings) => value && typeof value === 'object' ? value as Record<string, unknown> : {};
    const liveObj = from(live), baseObj = from(base), candObj = from(candidate);
    const next: Record<string, unknown> = { ...liveObj };
    let changed = false;
    for (const key of new Set([...Object.keys(liveObj), ...Object.keys(baseObj), ...Object.keys(candObj)])) {
        if (!Object.is(liveObj[key], baseObj[key]) || Object.is(candObj[key], liveObj[key])) continue;
        if (candObj[key] === undefined) delete next[key];
        else next[key] = candObj[key];
        changed = true;
    }
    return changed ? next as NodeSettings : live;
}

/** Never insert/delete/reorder. Layout/name and user settings survive; only untouched fields take backfill. */
export function mergeProjectMedia(base: CanvasNode[], next: CanvasNode[], live: CanvasNode[]): CanvasNode[] {
    const before = new Map(base.map((node) => [node.id, node])), after = new Map(next.map((node) => [node.id, node]));
    let changed = false;
    const result = live.map((node) => {
        const original = before.get(node.id), candidate = after.get(node.id);
        if (!original || !candidate || candidate === original || node.type !== candidate.type || !sameMediaIdentity(node, original)) {
            return node;
        }
        let patched = false;
        const merged: CanvasNode = { ...node };
        const keys = new Set([...Object.keys(node), ...Object.keys(candidate), ...Object.keys(original)]);
        for (const key of keys) {
            if (key === 'id' || key === 'type' || layoutKeys.has(key)) continue;
            if (key === 'settings') {
                const settings = mergeSettings(original.settings, candidate.settings, node.settings);
                if (settings !== node.settings) { merged.settings = settings; patched = true; }
                continue;
            }
            if (!Object.is(node[key as keyof CanvasNode], original[key as keyof CanvasNode])) continue;
            if (Object.is(candidate[key as keyof CanvasNode], node[key as keyof CanvasNode])) continue;
            if (candidate[key as keyof CanvasNode] === undefined) delete (merged as Partial<CanvasNode>)[key as keyof CanvasNode];
            else Object.assign(merged, { [key]: candidate[key as keyof CanvasNode] });
            patched = true;
        }
        if (!patched) return node;
        changed = true;
        return merged;
    });
    return changed ? result : live;
}

/** One producer's expected snapshots advance outside React; queued updater evaluation remains pure and session-guarded. */
export function createProjectMediaPublisher(initial: CanvasNode[], setNodes: Dispatch<SetStateAction<CanvasNode[]>>, isCurrent: () => boolean): Dispatch<SetStateAction<CanvasNode[]>> {
    let expected = initial;
    return (action) => {
        if (!isCurrent()) return;
        const base = expected, candidate = typeof action === 'function' ? action(base) : action;
        expected = candidate;
        setNodes((live) => isCurrent() ? mergeProjectMedia(base, candidate, live) : live);
    };
}

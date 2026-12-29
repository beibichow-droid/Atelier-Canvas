import type { CanvasNode, NodeSettings } from '../types';

const layoutKeys = new Set(['x', 'y', 'width', 'height', 'nodeName']);
/** 用户换过素材则整节点跳过，避免新 content 配上旧预览。prompt 等非身份设置不否决。 */
const mediaIdentityKeys = new Set([
    'content', 'previewType', 'maskContent', 'videoFileName', '_localFilePath', '_contentAssetId',
]);

export function sameCanvasMediaIdentity(live: CanvasNode, base: CanvasNode) {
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

/** Start from live. Apply candidate only where live still equals original. Never touch layout/name. */
export function mergeLiveCanvasNode(original: CanvasNode, candidate: CanvasNode, live: CanvasNode): CanvasNode {
    if (live.type !== candidate.type || !sameCanvasMediaIdentity(live, original)) return live;
    let patched = false;
    const merged: CanvasNode = { ...live };
    for (const key of new Set([...Object.keys(live), ...Object.keys(candidate), ...Object.keys(original)])) {
        if (key === 'id' || key === 'type' || layoutKeys.has(key)) continue;
        if (key === 'settings') {
            const settings = mergeSettings(original.settings, candidate.settings, live.settings);
            if (settings !== live.settings) { merged.settings = settings; patched = true; }
            continue;
        }
        if (!Object.is(live[key as keyof CanvasNode], original[key as keyof CanvasNode])) continue;
        if (Object.is(candidate[key as keyof CanvasNode], live[key as keyof CanvasNode])) continue;
        if (candidate[key as keyof CanvasNode] === undefined) delete (merged as Partial<CanvasNode>)[key as keyof CanvasNode];
        else Object.assign(merged, { [key]: candidate[key as keyof CanvasNode] });
        patched = true;
    }
    return patched ? merged : live;
}

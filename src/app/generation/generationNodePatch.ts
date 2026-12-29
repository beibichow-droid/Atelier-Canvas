import type { CanvasNode } from '../../types';
import { isSafeMediaElementSrc, mergeCompactGenResultHistory } from '../../utils/compactGenVersions';
import { isGeneratingUiOnlyNodeDiff } from '../../utils/nodesStructuralVersion';

export function preserveGenerationNodeIdentity(current: CanvasNode, next: CanvasNode): CanvasNode {
    const a = current.settings ?? {}, b = next.settings ?? {};
    if (current.settings !== next.settings && Object.keys(a).length === Object.keys(b).length &&
        Object.keys(b).every((key) => Object.is(a[key], b[key]))) next = { ...next, settings: current.settings };
    return Object.keys(next).every((key) => Object.is(current[key as keyof CanvasNode], next[key as keyof CanvasNode]))
        ? current : next;
}
export function mergeGenerationTerminalNode(current: CanvasNode, updates: Partial<CanvasNode>): CanvasNode {
    const settings = updates.settings ?? {};
    let next: CanvasNode = { ...current, ...updates, isGenerating: false,
        settings: { ...current.settings, ...settings, isGenerating: false,
            progress: settings.progress ?? current.settings?.progress ?? 0 } };
    const failure = String(updates.errorMsg || '').trim() ||
        (typeof settings.error === 'string' ? settings.error.trim() : '') ||
        (typeof settings.errorMsg === 'string' ? settings.errorMsg.trim() : '');
    if (!failure || isSafeMediaElementSrc(typeof next.content === 'string' ? next.content.trim() : '')) {
        next = mergeCompactGenResultHistory(current, next);
    }
    if (settings.error === null) next = { ...next, errorMsg: undefined,
        settings: { ...next.settings, error: null, errorMsg: undefined } };
    return preserveGenerationNodeIdentity(current, next);
}
export function mergeGenerationRunningNode(current: CanvasNode, updates: Partial<CanvasNode>, running: boolean): CanvasNode {
    const settings = updates.settings;
    const progressOnly = updates.isGenerating === undefined && settings != null &&
        Object.keys(settings).length === 1 && 'progress' in settings;
    if (progressOnly && (!running && !current.isGenerating && current.settings?.isGenerating !== true ||
        Object.is(current.settings?.progress, settings!.progress))) return current;
    const next = preserveGenerationNodeIdentity(current, progressOnly
        ? { ...current, settings: { ...current.settings, progress: settings!.progress } }
        : { ...current, ...updates });
    return (updates.isGenerating === true || settings?.isGenerating === true) && isGeneratingUiOnlyNodeDiff(current, next)
        ? current : next;
}

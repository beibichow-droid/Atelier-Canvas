import { mergeEditImageLayersToContentRef } from '../../../../utils/mergeEditImageLayers';
import { invalidateLazyContentCacheForRef } from '../../../../hooks/useLazyContent';
import type { EditImageLayerRecord } from './editImageDomain';
import type { createEditImageCompositeCommands } from './useEditImageCompositeCommands';

type Options = {
    layers: EditImageLayerRecord[];
    hasCommittedPreview: boolean;
    source?: string | null;
    safeSource?: string | null;
    width: number;
    height: number;
    opacity: number;
    resolveSource: (source: string) => Promise<string>;
    commit: ReturnType<typeof createEditImageCompositeCommands>['commitEditImageCompositePreview'];
    clearPreview: () => void;
};
const compositeIO = { merge: mergeEditImageLayersToContentRef, invalidate: invalidateLazyContentCacheForRef };

/** Select a preview and preserve the existing fallback; persistence stays in the guarded command. */
export async function syncEditImageCompositePreview(options: Options, io = compositeIO): Promise<void> {
    const { layers, hasCommittedPreview, source, safeSource, width, height, opacity, resolveSource, commit, clearPreview } = options;
    if (!layers.length) {
        if (hasCommittedPreview) clearPreview();
        return;
    }
    const merged = layers.find(layer => layer.name === '合并图层');
    if (merged?.content) {
        await commit({ contentRef: merged.content, layers, width: merged.resultWidth || width,
            height: merged.resultHeight || height, historyPrompt: '合并图层' });
        return;
    }
    const top = layers[layers.length - 1];
    if (!source || !width || !height) {
        if (top?.content) await commit({ contentRef: top.content, layers,
            width: top.resultWidth || width, height: top.resultHeight || height });
        return;
    }
    try {
        const baseUrl = await resolveSource(safeSource || source);
        const result = await io.merge(baseUrl, width, height, opacity, layers);
        await commit({ ...result, layers, historyPrompt: layers.some(layer => layer.name === '合并图层') ? '合并图层' : '改图合成' });
        io.invalidate(result.contentRef);
    } catch {
        if (top?.content) await commit({ contentRef: top.content, layers,
            width: top.resultWidth || width, height: top.resultHeight || height, historyPrompt: '改图合成' });
    }
}

import { mergeEditImageLayersToContentRef } from '../../../../utils/mergeEditImageLayers';
import type { EditImageLayerRecord } from './editImageDomain';
type Options = {
    source: string;
    width: number;
    height: number;
    opacity: number;
    layers: EditImageLayerRecord[];
    resolveSource: (source: string) => Promise<string>;
    current: () => boolean;
    generateId: () => string;
};

/** Prepare a layer without owning document, history or UI state. */
export async function prepareMergedEditImageLayers(options: Options, merge = mergeEditImageLayersToContentRef) {
    const { source, width, height, opacity, layers, resolveSource, current, generateId } = options;
    if (!current()) return null;
    const base = await resolveSource(source);
    if (!current()) return null;
    const result = await merge(base, width, height, opacity, layers);
    if (!current()) return null;
    const layerId = generateId();
    const layer: EditImageLayerRecord = {
        id: layerId, name: '合并图层', content: result.contentRef,
        bounds: { x: 0, y: 0, width, height },
        resultWidth: result.width, resultHeight: result.height, opacity: 100, visible: true,
    };
    return { ...result, layerId, nextLayers: [...layers, layer] };
}

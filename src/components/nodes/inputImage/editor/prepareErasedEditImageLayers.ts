import type { EditImageLayerRecord } from './editImageDomain';

type Options = {
    layers: EditImageLayerRecord[];
    layerId: string;
    mask: Blob;
    labels: string[];
    erase: (mask: Blob, labels: string[]) => Promise<{ url: string; width?: number; height?: number }>;
    persist: (url: string) => Promise<string>;
    current: () => boolean;
};

/** Prepare a result only while the document/media and source layer snapshot remain current. */
export async function prepareErasedEditImageLayers({ layers, layerId, mask, labels, erase, persist, current }: Options) {
    if (!current()) return null;
    const result = await erase(mask, labels);
    if (!current()) return null;
    const content = await persist(result.url);
    if (!current()) return null;
    return layers.map(layer => layer.id === layerId ? {
        ...layer, content, resultWidth: result.width || layer.resultWidth,
        resultHeight: result.height || layer.resultHeight,
    } : layer);
}

import type { ApiConfig } from '../../../config/api.types';
import type { prepareEditImageRegionForApi } from '../../../utils/editImageRegionPrepare';
import type { resolveEditImageResultForDownstream } from '../../../utils/resolveEditImageResult';

export type EditImageRunner = (source: string, prompt: string, config: ApiConfig, ratio?: string, resolution?: string,
    options?: { onRemoteTaskId?: (id: string) => void; onProgress?: (progress: number) => void;
        refImages?: string[]; markerMasks?: { nodeId: string; mask: string; width: number; height: number }[];
        platformGroup?: string; savedApiKeyId?: string; genUseAliyunOss?: boolean; sourceSettings?: Record<string, unknown>;
        rawPrompt?: boolean; preserveImageDimensions?: boolean; retrySchemaErrors?: boolean;
    }) => Promise<string[] | null>;
export type EditImageRequest = {
    source: string; refs: readonly string[]; prompt: string; config: ApiConfig; ratio: string; resolution: string;
    platformGroup?: string; settings: Record<string, unknown>; historyId: string; nodeId: string;
    region?: Pick<Parameters<typeof prepareEditImageRegionForApi>[0],
        'selection' | 'naturalWidth' | 'naturalHeight' | 'replaceTargetWithRefs' | 'exactSelection'>;
};
export type EditImageExecutionIO = {
    resolveMedia: (url: string) => Promise<string>;
    prepareRegion: typeof prepareEditImageRegionForApi;
    run: EditImageRunner;
    dimensions: (url: string) => Promise<{ width?: number; height?: number }>;
    resolveResult: typeof resolveEditImageResultForDownstream;
    now: () => number;
};

/** No React/node-array ownership here: a captured document lease gates every async stage. */
export async function executeEditImage(request: EditImageRequest, io: EditImageExecutionIO,
    valid: () => boolean, progress: (value: number) => void) {
    if (!valid()) return null;
    // Copy mutable UI inputs before the first await; never reread a later selection or reference order.
    const r = { ...request, refs: [...request.refs], settings: { ...request.settings },
        config: { ...request.config }, region: request.region && { ...request.region, selection: { ...request.region.selection } } };
    const source = await io.resolveMedia(r.source);
    if (!valid()) return null;
    const refs: string[] = [];
    for (const ref of r.refs) {
        refs.push(await io.resolveMedia(ref));
        if (!valid()) return null;
    }
    const guide = refs.length > 0
        ? `【图片说明】第一张输入图片是待修改原图；提示词中的图片1${refs.length > 1 ? `至图片${refs.length}` : ''}，依次指后续 ${refs.length} 张额外参考图。\n` : '';
    const region = r.region ? await io.prepareRegion({ ...r.region, sourceUrl: source, ratioLabel: r.ratio }) : null;
    if (!valid()) return null;
    const ratio = region?.apiRatio ?? r.ratio;
    let receivingProgress = true;
    let urls: string[] | null;
    try {
        urls = await io.run(region?.cropDataUrl ?? source, `${region?.promptSuffix ?? ''}${guide}${r.prompt}`,
            r.config, ratio, r.resolution, {
                refImages: refs, markerMasks: region && !r.region?.exactSelection ? [{ nodeId: `edit-region-${io.now()}`, mask: region.maskBase64,
                    width: region.maskWidth, height: region.maskHeight }] : undefined,
                platformGroup: r.platformGroup || undefined, genUseAliyunOss: Boolean(r.settings.genUseAliyunOss),
                sourceSettings: r.settings, onProgress: value => { if (receivingProgress && valid()) progress(value); },
            });
    } finally { receivingProgress = false; }
    if (!valid()) return null;
    const firstUrl = urls?.[0];
    if (!firstUrl) throw new Error('改图完成但未返回图片地址');
    const { width, height } = await io.dimensions(firstUrl);
    if (!valid()) return null;
    const resolved = await io.resolveResult({ apiUrl: firstUrl, taskId: r.historyId, nodeId: r.nodeId,
        fallbackWidth: width, fallbackHeight: height });
    if (!valid()) return null;
    return { resolved, width, height, ratio, bounds: region?.pasteBounds ?? null };
}

import type { HistoryItem } from '../../types';
import { apiConfigManager } from '../../config';
import { assertFibo2MaskSize } from '../../utils/fibo2EditFal';
import { getFalPrefix, runFalFibo2Edit, runFalIdV2v, runFalVirtualTryOn } from '../../utils/falComflyApi';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { resolveGenReferenceUrlsForApi } from '../../utils/agentAliyunOssMedia';
import { buildHistoryItemPatchFromGlobalOss, tryResolveGenResultForGlobalOss } from '../../utils/globalOssMaterial';
import { isGlobalOssUploadEnabled } from '../../utils/mediaHostingOss';
import { downloadAndGetLocalUrl, persistGenVideoResultForDownstream } from '../../utils/helpers';
import { idV2vNumFramesFromVideoDuration } from '../../utils/idV2vFal';
import { falToolInputError, type FalTool, type FalToolDraft } from './studioFalTools';

/** Toolbox presentation uses the same Fal submission, polling and media storage as the existing nodes. */
export async function runStudioFalTool(kind: FalTool, draft: FalToolDraft, taskId: string, onProgress: (n: number) => void, signal?: AbortSignal): Promise<Partial<HistoryItem>[]> {
    signal?.throwIfAborted();
    const invalid = falToolInputError(kind, draft);
    if (invalid) throw new Error(invalid);
    const config = apiConfigManager.getConfigById(draft.model);
    const baseUrl = apiConfigManager.getResolvedModelBaseUrl(draft.model);
    const apiKey = resolveNodeApiKey(config?.key, apiConfigManager.getGlobalApiKey(), undefined, {
        modelId: draft.model, modelName: config?.modelName || draft.model, baseUrl, modelSavedApiKeyId: config?.savedApiKeyId,
    });
    if (!apiKey) throw new Error('请先在 API 设置中填写当前发送平台的 Fal 渠道 Key');
    const common = { apiKey, falPrefix: getFalPrefix(baseUrl), onProgress, signal };
    const video = kind === 'relight';
    if (kind === 'instruct' && draft.mask) await assertFibo2MaskSize(draft.primary!.url, draft.mask.url);
    const sources = [draft.primary!.url, ...draft.references.map(item => item.url)];
    const refs = await resolveGenReferenceUrlsForApi(sources, {
        useOss: draft.useHosting || isGlobalOssUploadEnabled(),
        metaByIndex: sources.map((_, index) => ({ type: video && index === 0 ? 'video' as const : 'image' as const })),
    });
    signal?.throwIfAborted();
    let urls: string[];
    if (kind === 'instruct') {
        const maskUrl = draft.mask ? (await resolveGenReferenceUrlsForApi([draft.mask.url], {
            useOss: draft.useHosting || isGlobalOssUploadEnabled(),
            metaByIndex: [{ type: 'image' as const }],
        }))[0] : undefined;
        signal?.throwIfAborted();
        urls = await runFalFibo2Edit({ ...common, imageUrls: refs, maskUrl, instruction: draft.prompt, aspectRatio: draft.ratio, seed: draft.seed });
    } else if (video) {
        const duration = draft.autoFrames ? await import('../../utils/image').then(({ getVideoMetadata }) => getVideoMetadata(draft.primary!.url)).then(meta => meta.duration).catch(() => 0) : 0;
        urls = [await runFalIdV2v({ ...common, mode: draft.relightMode, prompt: draft.prompt, videoUrl: refs[0], imageUrl: refs[1],
            resolution: draft.resolution, numFrames: duration > 0 ? idV2vNumFramesFromVideoDuration(duration) : draft.frames,
            segmentationPrompt: draft.segmentation, numInferenceSteps: draft.steps, guidanceScale: draft.guidance, vaceScale: draft.strength, seed: draft.seed })];
    } else {
        urls = await runFalVirtualTryOn({ ...common, modelId: draft.model, mode: draft.mode, personImageUrl: refs[0], garmentImageUrls: refs.slice(1),
            numImages: draft.count, instruction: draft.prompt, aspectRatio: draft.ratio, seed: draft.seed });
    }
    signal?.throwIfAborted();
    const cloud = await tryResolveGenResultForGlobalOss(urls, taskId, video);
    return Promise.all(urls.map(async (url, index) => {
        signal?.throwIfAborted();
        const assetId = `${taskId}_${index}`;
        if (cloud) {
            const single = { ...cloud, remoteUrls: [cloud.remoteUrls[index]], displayUrls: [cloud.displayUrls[index]] };
            return { url: cloud.remoteUrls[index] || url, ...buildHistoryItemPatchFromGlobalOss(single, { type: video ? 'video' : 'image' }) };
        }
        // An accepted output stays successful even if its optional local cache cannot be written.
        try {
            if (video) {
                const saved = await persistGenVideoResultForDownstream(url, { nodeId: taskId, taskId: assetId, model: 'id-v2v' });
                return { url, _assetId: saved.assetId };
            }
            await downloadAndGetLocalUrl(url, assetId, undefined, { usePreviewQuality: true });
            return { url, _assetId: assetId };
        } catch { return { url }; }
    }));
}

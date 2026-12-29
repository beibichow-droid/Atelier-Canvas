import type { HistoryItem } from '../types';
import { isPosHostedHttpUrl } from './posS3';

const MAX_INLINE_LIST_THUMBNAIL_LENGTH = 96 * 1024;

/**
 * 历史列表只允许音频读取可播放原文件。
 * 图片和视频原文件必须等到灯箱、拖拽或下载等明确交互时再解析。
 */
export function shouldResolveHistoryListOriginal(type: HistoryItem['type']): boolean {
    return type === 'audio';
}

/**
 * `item.url` 兼容旧历史时，只接受明确的缩略图路径或体积受控的内联缩略图。
 * 普通 http/blob URL 可能是几十 MB 的原图，不能在列表挂载时加载。
 */
export function pickSafeLegacyHistoryListThumbnail(
    url: string | undefined | null
): string | undefined {
    const value = String(url || '').trim();
    if (!value) return undefined;
    if (/\/thumbnails\//i.test(value)) return value;
    if (value.startsWith('data:image') && value.length <= MAX_INLINE_LIST_THUMBNAIL_LENGTH) {
        return value;
    }
    return undefined;
}

/** blob: / 超大 data: — 会话缓存与列表复用时会抖动、占堆，路径化展示应拒绝 */
export function isEphemeralHistoryListDisplayUrl(url: string | undefined | null): boolean {
    const value = String(url || '').trim();
    if (!value) return false;
    if (value.startsWith('blob:')) return true;
    // 项目 JSON / 任意非图片 data URL 进历史会撑爆 ExternalStringData
    if (value.startsWith('data:') && !value.startsWith('data:image')) return true;
    if (value.startsWith('data:image') && value.length > MAX_INLINE_LIST_THUMBNAIL_LENGTH) return true;
    return false;
}

/**
 * 历史列表音频可直接挂 <audio> 的稳态地址（HTTPS / asset 协议）。
 * 拒绝 blob/data，避免打开面板时整段音频进 JS 堆。
 */
export function acceptStableHistoryAudioPlayUrl(
    url: string | undefined | null,
): string | undefined {
    const value = String(url || '').trim();
    if (!value) return undefined;
    if (value.startsWith('blob:') || value.startsWith('data:')) return undefined;
    if (
        /asset\.localhost/i.test(value) ||
        /^https?:\/\/asset\./i.test(value) ||
        /^asset:/i.test(value)
    ) {
        return value;
    }
    if (/^https?:\/\//i.test(value)) return value;
    return undefined;
}

/** 从历史项挑列表播放地址（优先 audioUrl / OSS 原链） */
export function pickStableHistoryAudioPlayUrl(
    item: Pick<HistoryItem, 'audioUrl' | 'url' | 'originalUrl' | '_ossRemoteUrl'>,
): string | undefined {
    return (
        acceptStableHistoryAudioPlayUrl(item.audioUrl) ||
        acceptStableHistoryAudioPlayUrl(item._ossRemoteUrl) ||
        acceptStableHistoryAudioPlayUrl(item.url) ||
        acceptStableHistoryAudioPlayUrl(item.originalUrl)
    );
}

/**
 * 列表展示优先稳态 URL：磁盘 convertFileSrc / OSS thumbnails/ / 小体积内联图。
 * 命中后可长期复用，避免反复 createObjectURL。
 */
export function isServerSideResizedListCoverUrl(url: string | undefined | null): boolean {
    const value = String(url || '').trim();
    if (!value) return false;
    return (
        /(?:\?|&)x-oss-process=image\/resize/i.test(value) ||
        /(?:\?|&)imageView2\/2\/w\/\d+/i.test(value)
    );
}

/**
 * 关面板冷索引仍需保留的 MJ OSS 槽位原图。
 * 这些只是短 HTTPS 字符串，不会触发下载；绝不能用列表缩略图覆盖后再写回 SQLite。
 */
function acceptStableMjOssOriginalUrl(url: string | undefined | null): string {
    const value = String(url || '').trim();
    if (!/^https?:\/\//i.test(value)) return '';
    if (/\/thumbnails\//i.test(value) || /-list\.webp(?:$|\?)/i.test(value)) return '';
    if (
        isServerSideResizedListCoverUrl(value) &&
        !/x-oss-process=image\/crop/i.test(value)
    ) {
        return '';
    }
    return value;
}

export function isStableHistoryListDisplayUrl(url: string | undefined | null): boolean {
    const value = String(url || '').trim();
    if (!value || isEphemeralHistoryListDisplayUrl(value)) return false;
    if (value.startsWith('data:image') && value.length <= MAX_INLINE_LIST_THUMBNAIL_LENGTH) {
        return true;
    }
    const lower = value.toLowerCase();
    if (lower.includes('/thumbnails/') || lower.includes('preview_') || lower.includes('\\thumbnails\\')) {
        return true;
    }
    // Rust 直传后的服务端按需缩放：不落本地 Blob，也算稳态列表封面。
    if (isServerSideResizedListCoverUrl(value)) return true;
    // POS 没有 x-oss-process / imageView2。预签名原图由 <img> 直出，不能再等一张不会出现的 thumbnails/。
    if (isPosHistoryListImageUrl(value)) return true;
    // Tauri convertFileSrc（asset.localhost / asset 协议 / 自定义协议）
    if (
        /asset\.localhost/i.test(value) ||
        /^https?:\/\/asset\./i.test(value) ||
        /^asset:/i.test(value) ||
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/(asset|convert)/i.test(value)
    ) {
        return true;
    }
    return false;
}

/**
 * 图片/视频列表封面：拒绝 blob:，优先稳态路径；小 data: 仅作兼容回退。
 * 音频播放 URL 不走此函数（可保留 blob）。
 */

export function acceptThreeDHistoryListCoverUrl(
    url: string | undefined | null,
): string | undefined {
    const value = String(url || '').trim();
    if (!value) return undefined;
    const accepted = acceptHistoryListDisplayUrl(value);
    if (accepted) return accepted;
    if (!/^https?:\/\//i.test(value)) return undefined;
    if (/\.(glb|gltf|obj|mtl|bin)(\?|#|$)/i.test(value)) return undefined;
    return value;
}

export function acceptHistoryListDisplayUrl(
    url: string | undefined | null
): string | undefined {
    const value = String(url || '').trim();
    if (!value) return undefined;
    if (value.startsWith('blob:')) return undefined;
    if (isStableHistoryListDisplayUrl(value)) return value;
    if (/^https?:\/\//i.test(value) && /\/thumbnails\//i.test(value)) return value;
    if (value.startsWith('data:image') && value.length <= MAX_INLINE_LIST_THUMBNAIL_LENGTH) {
        return value;
    }
    // canvas-materials/images/ 是原图；即使是用户桶也禁止作为历史卡片 img.src。
    // 七牛必须等待/补传 512px thumbnails/，避免列表解码 2K/4K 原图。
    // 非原图形态的 http(s) 封面（部分供应商 poster）允许展示，由上层闸门保证不是 images/ 原片
    if (/^https?:\/\//i.test(value) && isLikelyListCoverHttpUrl(value)) return value;
    return undefined;
}

/** POS 私有桶图片：无服务端缩放，列表只能挂预签名 HTTPS。视频原片仍然拒绝。 */
function isPosHistoryListImageUrl(url: string): boolean {
    if (!isPosHostedHttpUrl(url)) return false;
    const lower = url.toLowerCase();
    if (/\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(lower) || lower.includes('/videos/')) return false;
    return (
        lower.includes('/images/') ||
        lower.includes('/thumbnails/') ||
        /\.(jpe?g|png|webp|gif|bmp)(\?|#|$)/i.test(lower)
    );
}

function isLikelyListCoverHttpUrl(url: string): boolean {
    const lower = url.toLowerCase();
    // 服务端缩放封面允许挂在 images/ 路径上（不下载原图进堆）。
    if (isServerSideResizedListCoverUrl(url)) return true;
    if (lower.includes('/images/') && !lower.includes('/thumbnails/')) return false;
    if (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(lower)) return false;
    return (
        /\.(jpe?g|png|webp|gif|bmp)(\?|$)/i.test(lower) ||
        lower.includes('/thumbnails/') ||
        lower.includes('poster') ||
        lower.includes('cover')
    );
}

/** 从候选中取第一个可作列表封面的 URL */
export function pickStableHistoryListDisplayUrl(
    ...candidates: Array<string | undefined | null>
): string | undefined {
    for (const c of candidates) {
        const accepted = acceptHistoryListDisplayUrl(c);
        if (accepted) return accepted;
    }
    return undefined;
}

function stripEphemeralUrl(url: string | undefined | null): string | undefined {
    const value = String(url || '').trim();
    if (!value) return undefined;
    if (isEphemeralHistoryListDisplayUrl(value)) return undefined;
    return value;
}

/** 关面板 / 内存冷索引：提示词只留预览，完整正文只在磁盘（localStorage / history.json / SQLite） */
export const HISTORY_PROMPT_PREVIEW_MAX = 160;
/** 关面板只保留最近冷索引；完整历史仍由磁盘持久层保存。 */
export const HISTORY_CLOSED_MAX_COMPLETED = 80;
/**
 * 打开面板时每页从 SQLite/磁盘拉取的条数（非总上限）。
 * 全历史靠分页追加；React 不再永远 slice 到此数。
 */
export const HISTORY_PAGE_SIZE = 200;
/** @deprecated 使用 HISTORY_PAGE_SIZE；保留别名避免旧引用断裂 */
export const HISTORY_OPEN_MAX_ITEMS = HISTORY_PAGE_SIZE;

/** 将完整提示词压成列表预览（不进 V8 常驻大字符串） */
export function toHistoryPromptPreview(prompt: string | undefined | null): string | undefined {
    if (prompt == null) return undefined;
    const text = typeof prompt === 'string' ? prompt : String(prompt);
    if (text.length <= HISTORY_PROMPT_PREVIEW_MAX) return text;
    return `${text.slice(0, HISTORY_PROMPT_PREVIEW_MAX)}…`;
}

/**
 * 是否为冷打包预览串（slice(0,160)+「…」）。
 * 用于复制/持久化时识别：不可把预览写回磁盘覆盖全文。
 */
export function isHistoryPromptPreview(prompt: string | undefined | null): boolean {
    if (!prompt || typeof prompt !== 'string') return false;
    return prompt.endsWith('…') && prompt.length === HISTORY_PROMPT_PREVIEW_MAX + 1;
}

/** 去掉预览串末尾「…」得到可匹配全文的前缀；非预览返回 null */
export function historyPromptPreviewPrefix(prompt: string | undefined | null): string | null {
    if (!isHistoryPromptPreview(prompt)) return null;
    return prompt!.slice(0, HISTORY_PROMPT_PREVIEW_MAX);
}

/**
 * 对齐历史展开态与节点 @ 引用态，便于用预览前缀找回全文。
 * 历史常存「图片1」，节点常存「@1」——直接 startsWith 会失败。
 */
export function normalizeHistoryPromptForMatch(text: string): string {
    return String(text || '')
        .replace(/@(图片|视频|音频)(\d+)/g, '$1$2')
        .replace(/@(\d+)/g, '图片$1')
        .replace(/\[(图片|视频|音频)(\d+)\]/g, '$1$2');
}

/** 复制/回填时把节点 @N 展成与历史一致的「图片N」可读文案 */
export function expandAtTagsAsHistoryImages(prompt: string): string {
    return String(prompt || '')
        .replace(/@(图片|视频|音频)(\d+)/g, '$1$2')
        .replace(/@(\d+)/g, '图片$1');
}

/** 在候选全文里找以冷预览前缀开头的完整提示词（兼容 @1 ↔ 图片1） */
export function matchFullPromptByPreviewPrefix(
    preview: string | undefined | null,
    candidates: Array<string | undefined | null>,
): string | undefined {
    const prefix = historyPromptPreviewPrefix(preview);
    if (!prefix) return undefined;
    const normPrefix = normalizeHistoryPromptForMatch(prefix);

    for (const c of candidates) {
        if (typeof c !== 'string' || !c) continue;
        if (isHistoryPromptPreview(c)) continue;
        if (c.startsWith(prefix) && c.length > prefix.length) {
            return expandAtTagsAsHistoryImages(c);
        }
    }

    for (const c of candidates) {
        if (typeof c !== 'string' || !c) continue;
        if (isHistoryPromptPreview(c)) continue;
        const normC = normalizeHistoryPromptForMatch(c);
        if (normC.startsWith(normPrefix) && normC.length > normPrefix.length) {
            return expandAtTagsAsHistoryImages(c);
        }
    }

    // 预览前缀可能截在词中：用规范化后的较长公共头（≥48）再匹配
    const minHead = Math.min(48, normPrefix.length);
    if (minHead >= 24) {
        const head = normPrefix.slice(0, minHead);
        let best: string | undefined;
        for (const c of candidates) {
            if (typeof c !== 'string' || !c) continue;
            if (isHistoryPromptPreview(c)) continue;
            const normC = normalizeHistoryPromptForMatch(c);
            if (!normC.startsWith(head) || normC.length <= head.length) continue;
            const expanded = expandAtTagsAsHistoryImages(c);
            if (!best || expanded.length > best.length) best = expanded;
        }
        if (best) return best;
    }

    return undefined;
}

/** 在候选与回退之间取更完整的提示词（预览永不压过全文） */
export function preferFullHistoryPrompt(
    candidate: string | undefined | null,
    fallback: string | undefined | null,
): string | undefined {
    const a = candidate == null ? '' : typeof candidate === 'string' ? candidate : String(candidate);
    const b = fallback == null ? '' : typeof fallback === 'string' ? fallback : String(fallback);
    if (!a) return b || undefined;
    if (!b) return a || undefined;
    if (isHistoryPromptPreview(a) && !isHistoryPromptPreview(b)) return b;
    if (isHistoryPromptPreview(b) && !isHistoryPromptPreview(a)) return a;
    return a.length >= b.length ? a : b;
}

/**
 * 关面板常驻：生成中条目保留完整；已完成只留轻量元数据 + assetId（对齐 Chat 关面板卸 messages）。
 * 打开历史面板时再从磁盘灌回完整列表。
 * 注意：冷索引仅驻内存，禁止把截断 prompt 写回 localStorage / history.json。
 * 默认只保留最近 80 条已完成冷索引；完整历史仍在磁盘，打开面板按热态窗口加载。
 * 调用方可显式传 maxCompleted 调整上限。
 */
export function packHistoryForClosedPanelMemory(
    items: HistoryItem[],
    options?: { maxCompleted?: number },
): HistoryItem[] {
    if (!Array.isArray(items) || items.length === 0) return items;
    const maxCompleted = Math.max(
        1,
        options?.maxCompleted ?? HISTORY_CLOSED_MAX_COMPLETED,
    );
    const generating: HistoryItem[] = [];
    const completed: HistoryItem[] = [];
    for (const h of items) {
        if (h.status === 'generating') generating.push(h);
        else completed.push(h);
    }
    const completedForCold = completed.slice(0, maxCompleted);
    const keptCompleted = completedForCold.map((h) => {
        const prompt = toHistoryPromptPreview(h.prompt);
        const startTime =
            Number.isFinite(Number(h.startTime)) && Number(h.startTime) > 0
                ? Number(h.startTime)
                : undefined;
        const timestampRaw = Number(h.timestamp);
        const timestamp =
            Number.isFinite(timestampRaw) && timestampRaw > 0
                ? timestampRaw
                : startTime;
        // 冷索引允许保留“稳定列表缩略图 URL”，避免崩溃/未 Ctrl+S 时列表长期灰块。
        // 原图 / 大 blob / 非稳定 data 都会被 acceptHistoryListDisplayUrl 拒绝。
        // url 字段在列表里经常被当作“legacy 缩略图来源”，因此只保留 /thumbnails/ 这类明确缩略图路径。
        // 避免在冷索引里把疑似原图链接长期挂在内存中。
        const coldUrl = pickSafeLegacyHistoryListThumbnail(h.url) ?? '';
        const coldThumb =
            acceptHistoryListDisplayUrl(h.thumbnailUrl) ||
            acceptHistoryListDisplayUrl(h._ossThumbnailUrl);

        const isLayerSplit = h.type === 'image' && h.modelName?.startsWith('图层分解');
        const mjThumbs = h.mjThumbnails || (isLayerSplit ? h.mjImages : undefined);
        const coldMjThumbs = Array.isArray(mjThumbs)
            ? mjThumbs
                  .map((u) => acceptHistoryListDisplayUrl(u) || '')
            : undefined;
        const layerSplitCount = isLayerSplit
            ? Math.max(h.layerSplitCount || 0, h.mjImages?.length || 0, h.mjThumbnails?.length || 0, h._mjAssetIds?.length || 0)
            : h.layerSplitCount;
        // 固定槽位，不 filter：否则缺一张会让后续索引整体左移。
        const coldMjOriginals =
            (h._globalOssUrlOnly || h.ossUploaded) && Array.isArray(h.mjImages)
                ? h.mjImages.map(acceptStableMjOssOriginalUrl)
                : undefined;
        const hasDistinctColdMjOriginals =
            !!coldMjOriginals &&
            coldMjOriginals.length > 1 &&
            coldMjOriginals.every(Boolean) &&
            new Set(coldMjOriginals).size === coldMjOriginals.length;
        const coldMjIds = Array.isArray((h as HistoryItem & { _mjAssetIds?: string[] })._mjAssetIds)
            ? ((h as HistoryItem & { _mjAssetIds?: string[] })._mjAssetIds || []).filter(
                  (id): id is string => typeof id === 'string' && id.trim().length > 0,
              )
            : undefined;
        const cold: HistoryItem = {
            id: h.id,
            ...(h.teaching ? { teaching: true } : {}),
            ...(h.projectId ? { projectId: h.projectId } : {}),
            type: h.type,
            url: coldUrl,
            time: h.time,
            status: h.status,
            progress: h.progress,
            modelName: h.modelName,
            width: h.width,
            height: h.height,
            ratio: h.ratio,
            // 关面板冷索引也必须保留绝对时间，否则再次打开前会按 HH:mm:ss「假今天」错排
            startTime,
            timestamp,
            durationMs: h.durationMs,
            generationTime: h.generationTime,
            _assetId: h._assetId,
            _audioAssetId: h._audioAssetId,
            _thumbnailAssetId: h._thumbnailAssetId,
            _ossRemoteUrl: h._ossRemoteUrl,
            _ossThumbnailUrl: h._ossThumbnailUrl,
            ossUploaded: h.ossUploaded,
            _globalOssUrlOnly: h._globalOssUrlOnly,
            thumbnailUrl: coldThumb,
            prompt,
            errorMsg: h.errorMsg,
            sourceNodeId: h.sourceNodeId,
            targetPreviewId: h.targetPreviewId,
            ...(h.studioTool ? { studioTool: h.studioTool } : {}),
            ...(h.photoCraftProjectAssetId ? { photoCraftProjectAssetId: h.photoCraftProjectAssetId } : {}),
            ...(h.photoCraftCloudProject ? { photoCraftCloudProject: h.photoCraftCloudProject } : {}),
            ...(h.sceneGeneration ? { sceneGeneration: h.sceneGeneration } : {}),
            ...(h.commerce ? { commerce: h.commerce } : {}),
            ...(h.listingSuite ? { listingSuite: h.listingSuite } : {}),
            ...(h.interiorDesign ? { interiorDesign: h.interiorDesign } : {}),
            ...(h.cutoutRepairProject ? { cutoutRepairProject: h.cutoutRepairProject } : {}),
            ...(h.localEditProject ? { localEditProject: h.localEditProject } : {}),
            ...(h.eightDirections ? { eightDirections: h.eightDirections } : {}),
            ...(h.pixelCharacter ? { pixelCharacter: h.pixelCharacter } : {}),
            ...(h.imageMatte ? { imageMatte: h.imageMatte } : {}),
            ...(h.videoFrames ? { videoFrames: h.videoFrames } : {}),
            ...(h.freeSequence ? { freeSequence: h.freeSequence } : {}),
            ...(h.starterCharacter ? { starterCharacter: h.starterCharacter } : {}),
            ...(h.hd2dCharacter ? { hd2dCharacter: h.hd2dCharacter } : {}),
            ...(h.effectLibrary ? { effectLibrary: h.effectLibrary } : {}),
            ...(h.tileAdjust ? { tileAdjust: h.tileAdjust } : {}),
            ...(h.spriteSheetAdjust ? { spriteSheetAdjust: h.spriteSheetAdjust } : {}),
            ...(h.gifMerge ? { gifMerge: h.gifMerge } : {}),
            ...(h.hd2dOptimize ? { hd2dOptimize: h.hd2dOptimize } : {}),
            ...(h.mapStitch ? { mapStitch: h.mapStitch } : {}),
            ...(h.terrainEditor ? { terrainEditor: h.terrainEditor } : {}),
            ...(h.proceduralTerrain ? { proceduralTerrain: h.proceduralTerrain } : {}),
            ...(h.layerComposer ? { layerComposer: h.layerComposer } : {}),
            ...(h.spineLab ? { spineLab: h.spineLab } : {}),
            ...(h.imageProcess ? { imageProcess: h.imageProcess } : {}),
            ...(h.assetFlow ? { assetFlow: h.assetFlow } : {}),
            ...(h.frameTween ? { frameTween: h.frameTween } : {}),
            ...(h.pixelOptimize ? { pixelOptimize: h.pixelOptimize } : {}),
            ...(h.characterActions ? { characterActions: h.characterActions } : {}),
            ...(h.harnessImage ? { harnessImage: h.harnessImage } : {}),
            ...(h.flowResultReceipt ? { flowResultReceipt: h.flowResultReceipt } : {}),
            ...(h.flowDownloadPending ? { flowDownloadPending: true } : {}),
            ...(h.layerSplitGroupId ? { layerSplitGroupId: h.layerSplitGroupId } : {}),
            ...(typeof h.layerSplitIndex === 'number' ? { layerSplitIndex: h.layerSplitIndex } : {}),
            ...(layerSplitCount ? { layerSplitCount } : {}),
            ...(h.remoteTaskId ? { remoteTaskId: h.remoteTaskId } : {}),
            ...(h.jimengStatus ? { jimengStatus: h.jimengStatus } : {}),
            ...(h.falModelPath ? { falModelPath: h.falModelPath } : {}),
            ...(h.apiConfig ? { apiConfig: h.apiConfig } : {}),
            // MJ 四图：OSS 原图槽位是历史权威；缩略图仅用于列表，禁止覆盖 mjImages。
            ...(coldMjIds && coldMjIds.length > 1 ? { _mjAssetIds: coldMjIds } : {}),
            ...(coldMjThumbs && coldMjThumbs.some(Boolean)
                ? { mjThumbnails: coldMjThumbs }
                : {}),
            ...(hasDistinctColdMjOriginals
                ? {
                      mjImages: coldMjOriginals,
                      originalUrl: h.originalUrl || coldMjOriginals[0],
                      mjOriginalUrl: h.mjOriginalUrl || coldMjOriginals[0],
                  }
                : coldMjThumbs && coldMjThumbs.filter(Boolean).length > 1
                  ? { mjImages: coldMjThumbs }
                  : {}),
            ...(typeof h.selectedMjImageIndex === 'number'
                ? { selectedMjImageIndex: h.selectedMjImageIndex }
                : {}),
            // 音频：冷索引保留稳态播放链，避免再开面板先转圈再整段 blob 进堆
            ...(h.type === 'audio'
                ? {
                      audioUrl: pickStableHistoryAudioPlayUrl(h),
                      duration: h.duration,
                      musicTitle: h.musicTitle,
                  }
                : {}),
            ...(h.type === '3d'
                ? {
                      url: /^https?:\/\//i.test(String(h.url || '')) ? String(h.url) : coldUrl,
                      originalUrl: /^https?:\/\//i.test(String(h.originalUrl || h.url || ''))
                          ? String(h.originalUrl || h.url)
                          : h.originalUrl,
                      thumbnailUrl:
                          acceptThreeDHistoryListCoverUrl(h.thumbnailUrl) ||
                          acceptThreeDHistoryListCoverUrl(h._ossThumbnailUrl) ||
                          coldThumb,
                      threeDFormat: h.threeDFormat,
                      threeDFiles: h.threeDFiles,
                  }
                : {}),
        };
        return cold;
    });
    return demoteHistoryEphemeralBlobUrls([...generating, ...keptCompleted]);
}

/**
 * 关面板 / 会话回收：从 React history 数组剥离 blob:/超大 data:，只留 _assetId 与稳态 URL。
 * 生成中条目不动（进度预览可能仍依赖会话 URL）。
 * 不写磁盘语义变更以外的业务字段；面板打开后按 _assetId 再解析。
 */
export function demoteHistoryEphemeralBlobUrls(items: HistoryItem[]): HistoryItem[] {
    if (!Array.isArray(items) || items.length === 0) return items;
    let changed = false;
    /** 【内存】被剥离的 blob URL：从 React 数组删除字符串并不释放底层 Blob，需在此真正 revoke */
    const strippedBlobs: string[] = [];

    const stripTracked = (url: string | null | undefined): string | undefined => {
        const value = String(url || '').trim();
        if (value.startsWith('blob:') && isEphemeralHistoryListDisplayUrl(value)) {
            strippedBlobs.push(value);
        }
        return stripEphemeralUrl(value);
    };

    const next = items.map((h) => {
        if (h.status === 'generating') return h;

        const url = stripTracked(h.url) ?? '';
        const originalUrl = stripTracked(h.originalUrl);
        const thumbnailUrl = stripTracked(h.thumbnailUrl);
        const audioUrl = stripTracked(h.audioUrl);
        const mjOriginalUrl = stripTracked(h.mjOriginalUrl);
        const videoPosterUrl = stripTracked(h.videoPosterUrl);
        const localCacheUrl = stripTracked(h.localCacheUrl);

        const stripList = (list: string[] | undefined): string[] | undefined => {
            if (!list?.length) return list;
            const nextList: string[] = [];
            let anyEphemeral = false;
            for (const u of list) {
                const s = String(u || '').trim();
                if (s.startsWith('blob:') && isEphemeralHistoryListDisplayUrl(s)) {
                    strippedBlobs.push(s);
                    anyEphemeral = true;
                    continue;
                }
                const kept = stripEphemeralUrl(s);
                if (kept) nextList.push(kept);
            }
            return anyEphemeral || nextList.length !== list.length ? nextList : list;
        };

        const mjImages = h.mjImages?.some((u) => isEphemeralHistoryListDisplayUrl(u))
            ? stripList(h.mjImages)
            : h.mjImages;
        const mjThumbnails = h.mjThumbnails?.some((u) => isEphemeralHistoryListDisplayUrl(u))
            ? stripList(h.mjThumbnails)
            : h.mjThumbnails;

        if (
            url === (h.url || '') &&
            originalUrl === h.originalUrl &&
            thumbnailUrl === h.thumbnailUrl &&
            audioUrl === h.audioUrl &&
            mjOriginalUrl === h.mjOriginalUrl &&
            videoPosterUrl === h.videoPosterUrl &&
            localCacheUrl === h.localCacheUrl &&
            mjImages === h.mjImages &&
            mjThumbnails === h.mjThumbnails
        ) {
            return h;
        }

        changed = true;
        return {
            ...h,
            url,
            originalUrl,
            thumbnailUrl,
            audioUrl,
            mjOriginalUrl,
            videoPosterUrl,
            localCacheUrl,
            ...(mjImages !== h.mjImages ? { mjImages } : {}),
            ...(mjThumbnails !== h.mjThumbnails ? { mjThumbnails } : {}),
        };
    });

    // 剥离后真正释放底层 Blob（托管/登记/仍在 DOM 中的会自动跳过）
    if (strippedBlobs.length > 0) {
        void import('./helpers').then(({ releaseTransientBlobUrlIfUnprotected }) => {
            for (const u of strippedBlobs) releaseTransientBlobUrlIfUnprotected(u);
        });
    }

    return changed ? next : items;
}

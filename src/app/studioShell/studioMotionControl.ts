import type { CanvasNode, HistoryItem } from '../../types';
import { createNode } from '../../utils/nodeFactory';
import { isLikelyVideoDisplayUrl } from '../../utils/globalOssMaterial';
import { counterpartKlingMotionControlModel, resolveKlingMotionControlChannel } from '../../utils/klingVideoFal';
import { studioGenerationTaskView } from './studioGenerationTask';
import type { NodeRuntimeTaskSnapshot } from '../../stores/taskRuntimeStore';

export type MotionDraft = {
    image: string; imageName: string; imageFile?: File;
    videoUrl: string; videoFile?: File; videoPoster?: string; prompt: string; model: string;
    quality: 'std' | 'pro' | '4k'; orientation: 'image' | 'video';
    keepSound: 'yes' | 'no'; watermark: boolean; useHosting: boolean;
};

export const createMotionDraft = (): MotionDraft => ({
    image: '', imageName: '', videoUrl: '', prompt: '', model: 'kling-video-v2-6',
    quality: 'std', orientation: 'image', keepSound: 'yes', watermark: false, useHosting: false,
});

export function changeMotionChannel(draft: MotionDraft, channel: 'platform' | 'fal'): MotionDraft {
    return { ...draft, model: counterpartKlingMotionControlModel(draft.model, channel),
        quality: channel === 'fal' && draft.quality === '4k' ? 'pro' : draft.quality };
}

/** This node belongs only to the tool's generation document, never the canvas graph. */
export function createMotionTask(draft: MotionDraft, id: string, videoUrl = draft.videoUrl): CanvasNode {
    if (!draft.image) throw new Error('请先添加角色图。');
    if (!videoUrl && !draft.videoFile) throw new Error('请先添加动作视频。');
    return {
        ...createNode(id, 'motion-control', 0, 0, '动作迁移'),
        prompt: draft.prompt.trim() || '将参考视频中的动作迁移到角色图，保持角色外观一致。',
        isGenerating: true,
        settings: {
            model: draft.model,
            klingImages: [{ url: draft.image, file: draft.imageFile }],
            // An already hosted video must use its URL; the adapter otherwise uploads the File again.
            klingVideoUrl: videoUrl, klingVideoFile: /^https?:\/\//i.test(videoUrl) ? undefined : draft.videoFile,
            klingMotionControlMode: resolveKlingMotionControlChannel(draft.model) === 'fal' && draft.quality === '4k' ? 'pro' : draft.quality,
            klingMotionControlCharacterOrientation: draft.orientation,
            klingVideoKeepSound: draft.keepSound, klingMotionControlWatermarkEnabled: draft.watermark,
            genUseAliyunOss: draft.useHosting,
        },
    };
}

export function motionTaskView(node: CanvasNode | undefined, history?: HistoryItem, runtime?: NodeRuntimeTaskSnapshot) {
    return node ? studioGenerationTaskView(node, history, runtime) : null;
}

const playableVideo = (url?: string) => {
    const value = String(url || '').trim();
    return value && isLikelyVideoDisplayUrl(value) ? value : '';
};

/** Cold history keeps the poster in `url`. Don't let that wipe the disk original or the hosted video. */
export function mergeMotionHistory(disk: HistoryItem, memory: HistoryItem): HistoryItem {
    return {
        ...disk, ...memory,
        url: playableVideo(memory.url) || playableVideo(disk.url) || memory.url || disk.url,
        originalUrl: playableVideo(memory.originalUrl) || playableVideo(disk.originalUrl) || memory.originalUrl || disk.originalUrl,
        _ossRemoteUrl: playableVideo(memory._ossRemoteUrl) || playableVideo(disk._ossRemoteUrl) || memory._ossRemoteUrl || disk._ossRemoteUrl,
        thumbnailUrl: memory.thumbnailUrl || disk.thumbnailUrl,
        videoPosterUrl: memory.videoPosterUrl || disk.videoPosterUrl,
        _ossThumbnailUrl: memory._ossThumbnailUrl || disk._ossThumbnailUrl,
        _assetId: memory._assetId || disk._assetId,
        _globalOssUrlOnly: memory._globalOssUrlOnly ?? disk._globalOssUrlOnly,
        motionRecipe: memory.motionRecipe || disk.motionRecipe,
        prompt: (memory.prompt || '').length >= (disk.prompt || '').length ? memory.prompt || disk.prompt : disk.prompt,
    };
}

/** Rebuild the composer from this run. Session draft wins; otherwise the saved recipe and prompt. */
export function motionDraftFromHistory(item: HistoryItem, sent?: MotionDraft): MotionDraft {
    if (sent) return { ...sent, imageFile: sent.imageFile, videoFile: sent.videoFile };
    const recipe = item.motionRecipe;
    return {
        ...createMotionDraft(),
        image: recipe?.image || '', imageName: recipe?.image ? '角色图' : '',
        videoUrl: recipe?.videoUrl || '', videoPoster: recipe?.videoPoster || '',
        prompt: item.prompt || '',
        model: recipe?.model || item.apiConfig?.modelId || createMotionDraft().model,
        quality: recipe?.quality === 'pro' || recipe?.quality === '4k' ? recipe.quality : 'std',
        orientation: recipe?.orientation === 'video' ? 'video' : 'image',
        keepSound: recipe?.keepSound === 'no' ? 'no' : 'yes',
        watermark: Boolean(recipe?.watermark),
    };
}

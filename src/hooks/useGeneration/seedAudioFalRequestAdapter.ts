import { getFalPrefix } from '../../utils/falComflyApi';
import {
    SEED_AUDIO_FAL_API_PATH,
    isSeedAudioFalModel,
} from '../../utils/seedAudioFal';
import {
    getSeedAudio15FalApiPath,
    isSeedAudio15FalModel,
} from '../../utils/seedAudio15Fal';

export type SeedAudioFalRequestPlan = {
    endpoint: string;
    modelPath: string;
};

/** Fal 路径。不写节点、不走 generate()。 */
export function planSeedAudioFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    mode?: unknown;
}): SeedAudioFalRequestPlan | null {
    if (isSeedAudioFalModel(params.currentModel)) {
        return {
            modelPath: SEED_AUDIO_FAL_API_PATH,
            endpoint: `${getFalPrefix(params.baseUrl)}/${SEED_AUDIO_FAL_API_PATH}`,
        };
    }
    if (isSeedAudio15FalModel(params.currentModel)) {
        const modelPath = getSeedAudio15FalApiPath(params.mode);
        return {
            modelPath,
            endpoint: `${getFalPrefix(params.baseUrl)}/${modelPath}`,
        };
    }
    return null;
}

/** 从提示词中提取粘贴的公网音/图/视频链接，并从正文移除 */
export function extractSeedAudioPromptHttpRefs(
    text: string,
    opts?: { allowVideo?: boolean },
): { prompt: string; audioUrls: string[]; imageUrls: string[]; videoUrls: string[] } {
    const audioUrls: string[] = [];
    const imageUrls: string[] = [];
    const videoUrls: string[] = [];
    const allowVideo = Boolean(opts?.allowVideo);
    const cleaned = String(text || '').replace(/https?:\/\/[^\s"'<>)\]}]+/gi, (match) => {
        const bare = match.replace(/[.,;:!?，。；：！？]+$/, '');
        const pathPart = bare.split(/[?#]/)[0].toLowerCase();
        if (/\.(mp3|wav|ogg|m4a|aac|flac|opus|pcm)$/.test(pathPart)) {
            audioUrls.push(bare);
            return '';
        }
        if (allowVideo && /\.(mp4|mov|webm|m4v)$/.test(pathPart)) {
            videoUrls.push(bare);
            return '';
        }
        if (/\.(png|jpe?g|webp|gif|bmp)$/.test(pathPart)) {
            imageUrls.push(bare);
            return '';
        }
        return match;
    });
    return {
        prompt: cleaned.replace(/\s+/g, ' ').trim(),
        audioUrls: [...new Set(audioUrls)],
        imageUrls: [...new Set(imageUrls)],
        videoUrls: [...new Set(videoUrls)],
    };
}

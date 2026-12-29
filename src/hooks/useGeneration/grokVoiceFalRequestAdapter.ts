import { getFalPrefix } from '../../utils/falComflyApi';
import {
    GROK_VOICE_FAL_API_PATH,
    GROK_VOICE_FAL_TTS_PATH,
    isGrokVoiceFalModel,
    resolveGrokVoiceFalVoice,
} from '../../utils/grokVoiceFal';

export const GROK_VOICE_FAL_MISSING_AUDIO_ERROR = '请先连接一段用户语音（音频节点或上传音频）';
export const GROK_VOICE_FAL_UNREADABLE_AUDIO_ERROR = '无法读取输入音频，请检查连线或重新上传';

export type GrokVoiceFalRequestPlan = {
    endpoint: string;
    modelPath: string;
};

/** Fal 路径。不写节点、不走 generate()。 */
export function planGrokVoiceFalRequest(params: {
    currentModel: string;
    baseUrl: string;
}): GrokVoiceFalRequestPlan | null {
    if (!isGrokVoiceFalModel(params.currentModel)) return null;
    return {
        modelPath: GROK_VOICE_FAL_API_PATH,
        endpoint: `${getFalPrefix(params.baseUrl)}/${GROK_VOICE_FAL_API_PATH}`,
    };
}

/** 纯文本朗读走同一套 Fal 渠道的 xai/tts/v1。 */
export function planGrokVoiceFalTtsRequest(params: {
    currentModel: string;
    baseUrl: string;
}): GrokVoiceFalRequestPlan | null {
    if (!isGrokVoiceFalModel(params.currentModel)) return null;
    return {
        modelPath: GROK_VOICE_FAL_TTS_PATH,
        endpoint: `${getFalPrefix(params.baseUrl)}/${GROK_VOICE_FAL_TTS_PATH}`,
    };
}

/** 仅组 Fal JSON。audio_url 必填；prompt / voice 有值才发。 */
export function buildGrokVoiceFalPayload(params: {
    audioUrl: string;
    prompt?: string;
    voice?: string;
}): Record<string, unknown> {
    const falPayload: Record<string, unknown> = {
        audio_url: String(params.audioUrl || '').trim(),
    };
    const prompt = String(params.prompt || '').trim();
    if (prompt) falPayload.prompt = prompt;
    const voice = resolveGrokVoiceFalVoice(params.voice);
    if (voice) falPayload.voice = voice;
    return falPayload;
}

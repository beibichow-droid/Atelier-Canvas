import { getFalPrefix } from '../../utils/falComflyApi';
import { sharedEndpointId } from '../../config/endpointConnections';
import {
    MINIMAX_VOICE_CLONE_FAL_API_PATH,
    MINIMAX_VOICE_DESIGN_FAL_API_PATH,
    isMinimaxSpeechFalCloneModel,
    isMinimaxSpeechFalDesignModel,
    isMinimaxSpeechFalModel,
    resolveMinimaxSpeechFalTtsApiPath,
} from '../../utils/minimaxSpeechFal';

export type MinimaxSpeechFalRequestPlan = {
    endpoint: string;
    modelPath: string;
};

/** Fal 路径。不写节点、不走 generate()。 */
export function planMinimaxSpeechFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    mode?: 'tts' | 'voice-clone' | 'voice-design';
}): MinimaxSpeechFalRequestPlan | null {
    if (!isMinimaxSpeechFalModel(params.currentModel)) return null;
    const mode = params.mode
        || (isMinimaxSpeechFalCloneModel(params.currentModel)
            ? 'voice-clone'
            : isMinimaxSpeechFalDesignModel(params.currentModel)
                ? 'voice-design'
                : 'tts');
    const prefix = getFalPrefix(params.baseUrl);
    if (mode !== 'tts' && sharedEndpointId(prefix) === 'comfly') return null;
    const modelPath = mode === 'voice-clone'
        ? MINIMAX_VOICE_CLONE_FAL_API_PATH
        : mode === 'voice-design'
            ? MINIMAX_VOICE_DESIGN_FAL_API_PATH
            : resolveMinimaxSpeechFalTtsApiPath(params.currentModel);
    return {
        modelPath,
        endpoint: `${prefix}/${modelPath}`,
    };
}

export function planMinimaxSpeechFalTtsRequest(params: {
    currentModel: string;
    baseUrl: string;
}): MinimaxSpeechFalRequestPlan | null {
    if (!isMinimaxSpeechFalModel(params.currentModel)) return null;
    const modelPath = resolveMinimaxSpeechFalTtsApiPath(params.currentModel);
    return {
        modelPath,
        endpoint: `${getFalPrefix(params.baseUrl)}/${modelPath}`,
    };
}

import { getFalPrefix } from '../../utils/falComflyApi';
import {
    GEMINI_31_FLASH_TTS_FAL_API_PATH,
    isGemini31FlashTtsFalModel,
} from '../../utils/gemini31FlashTtsFal';

export type Gemini31FlashTtsFalRequestPlan = {
    endpoint: string;
    modelPath: string;
};

/** Fal 路径。不写节点、不走 generate()。 */
export function planGemini31FlashTtsFalRequest(params: {
    currentModel: string;
    baseUrl: string;
}): Gemini31FlashTtsFalRequestPlan | null {
    if (!isGemini31FlashTtsFalModel(params.currentModel)) return null;
    return {
        modelPath: GEMINI_31_FLASH_TTS_FAL_API_PATH,
        endpoint: `${getFalPrefix(params.baseUrl)}/${GEMINI_31_FLASH_TTS_FAL_API_PATH}`,
    };
}

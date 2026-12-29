import { getFalPrefix } from '../../utils/falComflyApi';
import {
    gemini38FlashTtsFalApiPath,
    isGemini38FlashTtsFalModel,
} from '../../utils/gemini38FlashTtsFal';

export type Gemini38FlashTtsFalRequestPlan = {
    endpoint: string;
    modelPath: string;
};

/** Fal 路径。不写节点、不走 generate()。 */
export function planGemini38FlashTtsFalRequest(params: {
    currentModel: string;
    baseUrl: string;
}): Gemini38FlashTtsFalRequestPlan | null {
    if (!isGemini38FlashTtsFalModel(params.currentModel)) return null;
    const modelPath = gemini38FlashTtsFalApiPath(params.currentModel);
    return {
        modelPath,
        endpoint: `${getFalPrefix(params.baseUrl)}/${modelPath}`,
    };
}

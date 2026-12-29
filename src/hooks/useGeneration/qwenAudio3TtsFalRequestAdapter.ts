import { getFalPrefix } from '../../utils/falComflyApi';
import {
    getQwenAudio3TtsFalApiPath,
    isQwenAudio3TtsFalModel,
} from '../../utils/qwenAudio3TtsFal';

export type QwenAudio3TtsFalRequestPlan = {
    endpoint: string;
    modelPath: string;
};

/** Fal 路径。不写节点、不走 generate()。 */
export function planQwenAudio3TtsFalRequest(params: {
    currentModel: string;
    baseUrl: string;
}): QwenAudio3TtsFalRequestPlan | null {
    if (!isQwenAudio3TtsFalModel(params.currentModel)) return null;
    const modelPath = getQwenAudio3TtsFalApiPath(params.currentModel);
    return {
        modelPath,
        endpoint: `${getFalPrefix(params.baseUrl)}/${modelPath}`,
    };
}

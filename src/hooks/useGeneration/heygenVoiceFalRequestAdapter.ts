import { getFalPrefix } from '../../utils/falComflyApi';
import {
    heygenVoiceFalApiPath,
    isHeygenVoiceFalModel,
} from '../../utils/heygenVoiceFal';

export type HeygenVoiceFalRequestPlan = {
    endpoint: string;
    modelPath: string;
};

/** Fal 路径。不写节点、不走 generate()。 */
export function planHeygenVoiceFalRequest(params: {
    currentModel: string;
    baseUrl: string;
}): HeygenVoiceFalRequestPlan | null {
    if (!isHeygenVoiceFalModel(params.currentModel)) return null;
    const modelPath = heygenVoiceFalApiPath(params.currentModel);
    return {
        modelPath,
        endpoint: `${getFalPrefix(params.baseUrl)}/${modelPath}`,
    };
}

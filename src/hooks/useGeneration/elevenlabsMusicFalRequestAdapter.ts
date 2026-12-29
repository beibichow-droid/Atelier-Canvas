import { getFalPrefix } from '../../utils/falComflyApi';
import {
    isElevenlabsMusicFalModel,
    resolveElevenlabsMusicFalApiPath,
} from '../../utils/elevenlabsMusicFal';

export type ElevenlabsMusicFalRequestPlan = {
    endpoint: string;
    modelPath: string;
};

/** Fal 路径。不写节点、不走 generate()。 */
export function planElevenlabsMusicFalRequest(params: {
    currentModel: string;
    baseUrl: string;
}): ElevenlabsMusicFalRequestPlan | null {
    if (!isElevenlabsMusicFalModel(params.currentModel)) return null;
    const modelPath = resolveElevenlabsMusicFalApiPath(params.currentModel);
    return {
        modelPath,
        endpoint: `${getFalPrefix(params.baseUrl)}/${modelPath}`,
    };
}

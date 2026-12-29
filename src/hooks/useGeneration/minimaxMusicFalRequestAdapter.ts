import { getFalPrefix } from '../../utils/falComflyApi';
import {
    isMinimaxMusicFalModel,
    resolveMinimaxMusicFalApiPath,
} from '../../utils/minimaxMusicFal';

export type MinimaxMusicFalRequestPlan = {
    endpoint: string;
    modelPath: string;
};

/** Fal 路径。不写节点、不走 generate()。 */
export function planMinimaxMusicFalRequest(params: {
    currentModel: string;
    baseUrl: string;
}): MinimaxMusicFalRequestPlan | null {
    if (!isMinimaxMusicFalModel(params.currentModel)) return null;
    const modelPath = resolveMinimaxMusicFalApiPath(params.currentModel);
    return {
        modelPath,
        endpoint: `${getFalPrefix(params.baseUrl)}/${modelPath}`,
    };
}

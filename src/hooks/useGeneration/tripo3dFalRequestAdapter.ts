import { getFalPrefix } from '../../utils/falComflyApi';
import {
    isTripo3dFalModel,
    resolveTripo3dFalApiPath,
    resolveTripo3dFalMode,
    type Tripo3dFalMode,
} from '../../utils/tripo3dFal';

export type Tripo3dFalRequestPlan = {
    endpoint: string;
    modelPath: string;
    mode: Tripo3dFalMode;
};

/** Fal 路径。不写节点、不走 generate()。 */
export function planTripo3dFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    imageCount?: number;
}): Tripo3dFalRequestPlan | null {
    if (!isTripo3dFalModel(params.currentModel)) return null;
    const mode = resolveTripo3dFalMode({ imageCount: params.imageCount });
    const modelPath = resolveTripo3dFalApiPath({
        mode,
        imageCount: params.imageCount,
    });
    return {
        mode,
        modelPath,
        endpoint: `${getFalPrefix(params.baseUrl)}/${modelPath}`,
    };
}

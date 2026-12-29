import { getFalPrefix } from '../../utils/falComflyApi';
import {
    isHunyuan3dFalModel,
    resolveHunyuan3dFalApiPath,
    resolveHunyuan3dFalMode,
    type Hunyuan3dFalMode,
} from '../../utils/hunyuan3dFal';

export type Hunyuan3dFalRequestPlan = {
    endpoint: string;
    modelPath: string;
    mode: Hunyuan3dFalMode;
};

/** Fal 路径。不写节点、不走 generate()。 */
export function planHunyuan3dFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    imageCount?: number;
}): Hunyuan3dFalRequestPlan | null {
    if (!isHunyuan3dFalModel(params.currentModel)) return null;
    const mode = resolveHunyuan3dFalMode({
        modelId: params.currentModel,
        imageCount: params.imageCount,
    });
    const modelPath = resolveHunyuan3dFalApiPath({
        modelId: params.currentModel,
        mode,
        imageCount: params.imageCount,
    });
    return {
        mode,
        modelPath,
        endpoint: `${getFalPrefix(params.baseUrl)}/${modelPath}`,
    };
}

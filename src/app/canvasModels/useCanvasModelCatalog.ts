import { useMemo } from 'react';
import type { ApiConfig } from '../../config/api.types';
import { useModelListDisplay } from '../../hooks/useModelListDisplay';
import { usePlatformGroupTokens } from '../../hooks/usePlatformGroupTokens';
import { assembleCanvasModelCatalog } from './canvasModelCatalog';

/**
 * 画布模型目录：组合根装配列表隐藏与平台令牌。
 * 文档 / 视口 / 生成会话仍留在 App。
 */
export function useCanvasModelCatalog(options: {
    apiConfigs: ApiConfig[];
    globalBaseUrl: string;
    filterModels: <T>(items: T[]) => T[];
}) {
    const { apiConfigs, globalBaseUrl, filterModels } = options;

    const {
        isModelHiddenInList,
        setModelHiddenInList,
        clearHiddenModelsInList,
        filterModelListDisplay,
        showHiddenModelsInGenNodes,
        setShowHiddenModelsInGenNodes,
    } = useModelListDisplay();
    const { tokens: platformGroupTokens, pricing: platformPricing } = usePlatformGroupTokens();

    const catalog = useMemo(
        () =>
            assembleCanvasModelCatalog(apiConfigs, {
                filterModels,
                filterModelListDisplay,
                showHiddenModelsInGenNodes,
                isTauri: typeof window !== 'undefined' && '__TAURI__' in window,
                globalBaseUrl,
            }),
        [
            apiConfigs,
            filterModels,
            filterModelListDisplay,
            showHiddenModelsInGenNodes,
            globalBaseUrl,
            platformGroupTokens.length,
        ],
    );

    return {
        ...catalog,
        platformGroupTokens,
        platformPricing,
        isModelHiddenInList,
        setModelHiddenInList,
        clearHiddenModelsInList,
        showHiddenModelsInGenNodes,
        setShowHiddenModelsInGenNodes,
    };
}

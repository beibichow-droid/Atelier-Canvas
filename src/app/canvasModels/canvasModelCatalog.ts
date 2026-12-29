import type { ApiConfig } from '../../config/api.types';
import { GEMINI_WEB_IMAGE_MODELS, GEMINI_WEB_VIDEO_MODELS } from '../../config/geminiWebModels';
import { FLOW_WEB_MODELS } from '../../config/flowWebModels';
import { insertCodexImageInModelList } from '../../utils/codexCanvasGeneration';
import { withCodexChatModels } from '../../utils/codexChat';
import { buildGenNodeApiConfigs, filterCanvasThirdPartyApiConfigs } from '../../utils/platformGroupTokens';

export type CanvasModelCatalogFilters = {
    filterModels: <T>(items: T[]) => T[];
    filterModelListDisplay: <T extends { id: string }>(items: T[]) => T[];
    showHiddenModelsInGenNodes: boolean;
    isTauri: boolean;
    globalBaseUrl: string;
};

export type CanvasModelCatalog = {
    featureFilteredApiConfigs: ApiConfig[];
    displayFilteredApiConfigs: ApiConfig[];
    visibleApiConfigs: ApiConfig[];
    agentApiConfigs: ApiConfig[];
    genNodeApiConfigs: ApiConfig[];
    chatApiConfigs: ApiConfig[];
    visibleImageConfigs: ApiConfig[];
    expandImageConfigs: ApiConfig[];
};

/**
 * 画布模型目录装配：列表隐藏 → 第三方网关 → 绘画节点专用列表。
 * 不拥有文档或生成会话；调用方仍决定把哪份列表交给 Chat / 节点下拉。
 */
export function assembleCanvasModelCatalog(
    apiConfigs: ApiConfig[],
    filters: CanvasModelCatalogFilters,
): CanvasModelCatalog {
    const featureFilteredApiConfigs = (() => {
        const base = filters.filterModels(apiConfigs);
        if (filters.isTauri) return base;
        return base.filter((c) => !String(c.id || '').startsWith('jimeng-cli-'));
    })();

    const displayFilteredApiConfigs = filters.filterModelListDisplay(featureFilteredApiConfigs);

    const visibleApiConfigs = filterCanvasThirdPartyApiConfigs(
        displayFilteredApiConfigs,
        filters.globalBaseUrl,
    );

    const genConfigs = buildGenNodeApiConfigs(
        filters.showHiddenModelsInGenNodes ? featureFilteredApiConfigs : displayFilteredApiConfigs,
        filters.globalBaseUrl,
    );
    const genNodeApiConfigs = insertCodexImageInModelList(genConfigs);
    if (filters.isTauri) genNodeApiConfigs.push(...FLOW_WEB_MODELS, ...GEMINI_WEB_IMAGE_MODELS, ...GEMINI_WEB_VIDEO_MODELS);

    const chatApiConfigs = displayFilteredApiConfigs;

    const expandConfigs = featureFilteredApiConfigs.filter((c) => c.type === 'Image');

    return {
        featureFilteredApiConfigs,
        displayFilteredApiConfigs,
        visibleApiConfigs,
        agentApiConfigs: [...genNodeApiConfigs.filter(c => c.type !== 'Chat'),
            ...(filters.isTauri ? withCodexChatModels(chatApiConfigs.filter(c => c.type === 'Chat')) : chatApiConfigs.filter(c => c.type === 'Chat'))],
        genNodeApiConfigs,
        chatApiConfigs,
        visibleImageConfigs: visibleApiConfigs.filter((c) => c.type === 'Image'),
        expandImageConfigs: expandConfigs,
    };
}

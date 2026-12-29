import React, { useMemo, useSyncExternalStore } from 'react';
import { ArrowUp, Image as ImageIcon, Loader2, MoreHorizontal, Video } from 'lucide-react';
import { apiConfigManager } from '../../../config';
import { sharedEndpointId } from '../../../config/endpointConnections';
import type { ApiConfig } from '../../../config/api.types';
import { getModelProviderDisplayLabel } from '../../../config/api.constants';
import { formatCustomModelLabel, resolveGenModelChannel, stripChannelFromModelLabel } from '../../../utils/genModelChannel';
import { ModelBrandLogo } from '../../UI/ModelBrandLogo';
import { buildGenSizeSummaryLabel } from '../../UI/GenRatioResolutionPopover';
import { resolveToolbarRatioLabelForModel } from '../../../utils/genImageRatioLabel';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';
import { useCompactPromptParams } from '../../../utils/compactPromptParams';
import { getJimengCanvasFixedImageCount } from '../../../utils/jimengCanvasModels';


export type GenFullBottomToolbarChromeProps = {
    isDark: boolean;
    nodeType: string;
    currentModel: string;
    currentModelConfig?: ApiConfig | null;
    ratio?: string;
    resolution?: string;
    batchSize?: number;
    /** 紧凑悬浮态绘画节点：壳期同步展示「词库」以免底栏空一截 */
    showPromptLibraryShortcut?: boolean;
    /** 第三方网关平台组文案（如 Default）；无则不画 */
    platformLabel?: string | null;
    isModelHidden?: boolean;
    /** 生成中：壳期同步转圈，避免 lazy 底栏尚未挂载时仍显示可点箭头 */
    isGeneratingUi?: boolean;
};

/**
 * 底栏轻量壳：无下拉/无副作用，结构与交互底栏同一套 CSS 钩子，
 * 供紧凑提示词「壳先出」与 chunk 未就绪时占位共用；外观对齐完整底栏（尺寸摘要 + 分组名格式 + 圆形发送）。
 */
const subscribeEndpoint = (listener: () => void) => apiConfigManager.subscribe(listener);
const getBaseUrl = () => apiConfigManager.getGlobalBaseUrl();

export function GenFullBottomToolbarChrome({
    isDark,
    nodeType,
    currentModel,
    currentModelConfig,
    ratio,
    resolution,
    showPromptLibraryShortcut = false,
    isModelHidden = false,
    isGeneratingUi = false,
}: GenFullBottomToolbarChromeProps) {
    useUiLanguage();
    const compactPromptParams = useCompactPromptParams();
    const globalBaseUrl = useSyncExternalStore(subscribeEndpoint, getBaseUrl, getBaseUrl);
    const gatewayId = sharedEndpointId(globalBaseUrl);
    const fixedImageCount = nodeType === 'gen-image' ? getJimengCanvasFixedImageCount(currentModel) : undefined;
    const modelLabel = useMemo(() => {
        if (currentModelConfig?.provider) {
            return stripChannelFromModelLabel(
                getModelProviderDisplayLabel(currentModelConfig.provider),
                resolveGenModelChannel(currentModelConfig),
                gatewayId,
            );
        }
        return 'Model';
    }, [currentModelConfig, gatewayId]);

    const ratioLabel = useMemo(
        () => resolveToolbarRatioLabelForModel(currentModel, String(ratio || 'Auto')),
        [currentModel, ratio],
    );
    const sizeLabel = useMemo(
        () =>
            buildGenSizeSummaryLabel({
                ratio: ratioLabel || undefined,
                resolution: resolution ? String(resolution) : undefined,
                extra: fixedImageCount ? tUi('{0} 张', fixedImageCount) : undefined,
            }),
        [ratioLabel, resolution, fixedImageCount],
    );
    const textClass = isDark ? 'text-white' : 'text-gray-900';
    const ghostBtnClass = `node-dropdown-button flex shrink-0 items-center whitespace-nowrap rounded border px-2 py-1 text-[13px] font-medium ${
        isDark
            ? 'border-white/30 bg-transparent text-white'
            : 'border-gray-300 bg-transparent text-gray-900'
    }`;

    return (
        <div
            data-qiaodoumayi-gen-toolbar-chrome="true"
            data-qiaodoumayi-gen-toolbar="true"
            className={`qiaodoumayi-gen-toolbar flex items-center justify-start shrink-0 relative min-h-14 w-full min-w-0 flex-nowrap gap-x-0.5 overflow-visible pointer-events-none select-none p-2 ${textClass}`}
            aria-hidden
        >
            <div
                className="relative overflow-hidden shrink-0 flex-1 min-w-0"
                data-model-select-area
            >
                <span
                    data-qiaodoumayi-gen-model="true"
                    className={`node-dropdown-button flex items-center gap-1 pl-1 py-1 pr-1 rounded text-[10px] border w-full max-w-full ${
                        isDark
                            ? 'bg-transparent text-white border-white/30'
                            : 'bg-transparent text-gray-900 border-gray-300'
                    }`}
                >
                    <ModelBrandLogo
                        modelId={currentModel}
                        kind={nodeType === 'gen-video' ? 'video' : 'image'}
                        isDark={isDark}
                        config={currentModelConfig || undefined}
                        isHidden={isModelHidden}
                        size={13}
                        fallback={
                            nodeType === 'gen-video' ? (
                                <Video size={13} className="shrink-0 block" aria-hidden />
                            ) : (
                                <ImageIcon size={13} className="shrink-0 block" aria-hidden />
                            )
                        }
                    />
                    <span className="min-w-0 flex-1 truncate font-medium leading-none self-center">
                        {formatCustomModelLabel(modelLabel, currentModelConfig, true)}
                    </span>
                </span>
            </div>

            {sizeLabel ? (
                <div className="qiaodoumayi-gen-size-beside-model shrink-0 flex items-center gap-1 overflow-visible">
                    <span className="qiaodoumayi-gen-model-size-divider" aria-hidden />
                    <span className={`${ghostBtnClass} font-medium leading-none`}>
                        <span>{sizeLabel}</span>
                    </span>
                    <span className="qiaodoumayi-gen-model-size-divider" aria-hidden />
                </div>
            ) : null}

            {showPromptLibraryShortcut ? (
                <button type="button" tabIndex={-1} className={ghostBtnClass}>
                    {tUi("词库")}</button>
            ) : null}

            <div className="qiaodoumayi-gen-params-fold" data-gen-params-fold="true">
                {compactPromptParams ? <span className={`${ghostBtnClass} qiaodoumayi-gen-params-fold-trigger`}>
                    <MoreHorizontal size={14} strokeWidth={2} className="qiaodoumayi-gen-params-fold-icon" aria-hidden />
                </span> : null}
            </div>

            <span className="qiaodoumayi-gen-submit-wrap inline-flex items-center shrink-0 ml-0.5 gap-0.5">
                <span aria-hidden className="h-7 w-7" />
                <span
                    aria-hidden
                    className={`qiaodoumayi-gen-submit p-1.5 rounded-md border shrink-0 ${
                        isGeneratingUi ? 'opacity-70' : ''
                    } ${
                        isDark
                            ? 'bg-transparent text-white border-white/30'
                            : 'bg-transparent text-gray-900 border-gray-300'
                    }`}
                >
                    {isGeneratingUi ? (
                        <Loader2 size={16} className="animate-spin" />
                    ) : (
                        <ArrowUp size={16} strokeWidth={2.5} />
                    )}
                </span>
            </span>
        </div>
    );
}

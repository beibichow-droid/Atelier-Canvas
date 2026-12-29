import React from 'react';
import type { CanvasNode } from '../../../types';
import type { MediaHostingProvider } from '../../../utils/mediaHostingOss';
import { PlatformGroupPicker } from '../../UI/PlatformGroupPicker';
import { GenGenOssToggle } from './GenGenOssToggle';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';
import { isFlowWebModel } from '../../../config/flowWebModels';
import { useWebChannelStatus } from '../../../app/workspaceBrowser/webChannelStatus';

export type GenModelApiFooterProps = {
    node: CanvasNode;
    isDark: boolean;
    currentModel: string;
    modelName: string;
    uiResolution?: string;
    nodePlatformGroup: string;
    showThirdPartyPlatformUi: boolean;
    isGenNodeToolbarCompact: boolean;
    genUseAliyunOss: boolean;
    globalOssUploadEnabled: boolean;
    ossConfigured: boolean;
    mediaHostingProvider: MediaHostingProvider;
    getLatestSettings: () => Record<string, unknown> | undefined;
    onGenUseAliyunOssChange: (next: boolean) => void;
    updateNode: (nodeId: string, updates: Partial<CanvasNode>) => void;
};

/**
 * 方案三：模型下拉面板底部的紧凑 API 路由与传图脚注栏。
 * 把底栏外露的渠道分组（Fal/自动/模型 Key/自定义 Key）与 B64/OSS 传图开关收口到此处，
 * 避免底栏堆叠过多底层技术控件，同时不叠第三层悬浮弹窗。
 */
export function GenModelApiFooter({
    node,
    isDark,
    currentModel,
    modelName,
    uiResolution,
    nodePlatformGroup,
    showThirdPartyPlatformUi,
    isGenNodeToolbarCompact,
    genUseAliyunOss,
    globalOssUploadEnabled,
    ossConfigured,
    mediaHostingProvider,
    getLatestSettings,
    onGenUseAliyunOssChange,
    updateNode,
}: GenModelApiFooterProps) {
    useUiLanguage();
    const webStatus = useWebChannelStatus();
    const modelId = String(currentModel || '');
    const webChannel = isFlowWebModel(modelId) ? 'flow-web' : modelId.startsWith('gemini-web') ? 'gemini-web' : null;
    const channelStatus = webStatus && webChannel ? webStatus[webChannel] : null;
    const isMediaGenNode = node.type === 'gen-image' || node.type === 'gen-video';
    const isB64 = Boolean(node.settings?.ossImageBase64);
    const showOssControl = node.type === 'gen-image' && !globalOssUploadEnabled && ossConfigured;

    if (!showThirdPartyPlatformUi && !isMediaGenNode) return null;

    const transferControls = isMediaGenNode ? (
        <div
            className="flex shrink-0 items-center gap-1"
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
        >
            {channelStatus ? (
                <span
                    className={`inline-flex h-6 items-center gap-1.5 px-1.5 text-[10.5px] ${
                        channelStatus.ready
                            ? isDark ? 'text-emerald-300' : 'text-emerald-600'
                            : isDark ? 'text-amber-300' : 'text-amber-600'
                    }`}
                    title={tUi(channelStatus.label)}
                >
                    <span className={`model-channel-status-dot${channelStatus.ready ? ' is-ready' : ''}`} style={{ marginLeft: 0 }} aria-hidden="true" />
                    <span className="whitespace-nowrap">{tUi(channelStatus.ready ? '已连接' : '未连接')}</span>
                </span>
            ) : null}
            <button
                type="button"
                role="switch"
                aria-checked={isB64}
                title={tUi("图片改用 Base64 发送到 API，视频仍走链接")}
                onClick={() => {
                    updateNode(node.id, {
                        settings: { ...(node.settings || {}), ossImageBase64: !isB64 },
                    });
                }}
                className={`inline-flex h-6 items-center gap-1 rounded-md px-2 text-[10.5px] font-mono transition-colors ${
                    isB64
                        ? isDark
                            ? 'bg-white/[0.15] text-white font-medium'
                            : 'bg-zinc-900 text-white font-medium'
                        : isDark
                            ? 'bg-white/[0.04] text-zinc-400 hover:bg-white/[0.09] hover:text-zinc-200'
                            : 'bg-zinc-900/[0.04] text-zinc-500 hover:bg-zinc-900/[0.08] hover:text-zinc-800'
                }`}
            >
                <span
                    className={`h-1.5 w-1.5 rounded-full ${
                        isB64 ? 'bg-emerald-400' : 'bg-zinc-500/70'
                    }`}
                    aria-hidden="true"
                />
                <span>B64</span>
            </button>
            {showOssControl ? (
                <GenGenOssToggle
                    node={node}
                    isDark={isDark}
                    isGenNodeToolbarCompact={isGenNodeToolbarCompact}
                    genUseAliyunOss={genUseAliyunOss}
                    globalOssUploadEnabled={globalOssUploadEnabled}
                    ossConfigured={ossConfigured}
                    mediaHostingProvider={mediaHostingProvider}
                    getLatestSettings={getLatestSettings}
                    onGenUseAliyunOssChange={onGenUseAliyunOssChange}
                    updateNode={updateNode}
                />
            ) : null}
        </div>
    ) : null;

    return (
        <div
            data-gen-model-api-footer="true"
            className={`border-t px-2.5 py-2 ${
                isDark
                    ? 'border-white/[0.08] bg-white/[0.02]'
                    : 'border-zinc-900/[0.08] bg-zinc-900/[0.02]'
            }`}
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
        >
            {showThirdPartyPlatformUi ? (
                <PlatformGroupPicker
                    nodeId={node.id}
                    platformGroup={nodePlatformGroup}
                    modelName={modelName}
                    modelId={currentModel}
                    modelConfigId={currentModel}
                    uiResolution={uiResolution}
                    isDark={isDark}
                    nodeSettings={node.settings as Record<string, unknown> | undefined}
                    updateNode={updateNode}
                    inline
                    minimalInline
                    inlineTrailingSlot={transferControls}
                />
            ) : (
                <div className="flex items-center justify-between gap-2 px-1">
                    <span className={`text-[11px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                        {tUi("传图方式")}
                    </span>
                    {transferControls}
                </div>
            )}
        </div>
    );
}

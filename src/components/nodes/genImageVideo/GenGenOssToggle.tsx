import React from 'react';
import type { CanvasNode } from '../../../types';
import {
    getMediaHostingNodeToggleLabel,
    getMediaHostingNodeToggleTitle,
    type MediaHostingProvider,
} from '../../../utils/mediaHostingOss';
import { compactGenImageOssToolbarLabel } from '../../../utils/genImageToolbarLayout';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


export type GenGenOssToggleProps = {
    node: CanvasNode;
    isDark: boolean;
    isGenNodeToolbarCompact: boolean;
    genUseAliyunOss: boolean;
    globalOssUploadEnabled: boolean;
    ossConfigured: boolean;
    mediaHostingProvider: MediaHostingProvider;
    getLatestSettings: () => Record<string, unknown> | undefined;
    onGenUseAliyunOssChange: (next: boolean) => void;
    updateNode: (nodeId: string, updates: Partial<CanvasNode>) => void;
};

/** AI 绘画/视频底栏 OSS 开关（本地缓存模式：绘画在张数后，视频在首尾帧前）——样式与 Chat 联网/七牛云胶囊一致 */
export function GenGenOssToggle({
    node,
    isDark,
    isGenNodeToolbarCompact,
    genUseAliyunOss,
    globalOssUploadEnabled,
    ossConfigured,
    mediaHostingProvider,
    getLatestSettings,
    onGenUseAliyunOssChange,
    updateNode,
}: GenGenOssToggleProps) {
    useUiLanguage();
    if (node.type !== 'gen-image' && node.type !== 'gen-video') return null;
    if (globalOssUploadEnabled || !ossConfigured) return null;

    const fullOssLabel = getMediaHostingNodeToggleLabel(mediaHostingProvider);
    const ossDisplayLabel = compactGenImageOssToolbarLabel(fullOssLabel, isGenNodeToolbarCompact);

    return (
        <label
            className={`sketch-chat-web-chip${isDark ? ' sketch-chat-web-chip--dark' : ''}`}
            onMouseDown={(e) => e.stopPropagation()}
            title={getMediaHostingNodeToggleTitle(mediaHostingProvider)}
        >
            <input
                type="checkbox"
                checked={genUseAliyunOss}
                onChange={(e) => {
                    const next = e.target.checked;
                    onGenUseAliyunOssChange(next);
                    const latest = { ...(getLatestSettings() || {}) };
                    updateNode(node.id, {
                        settings: { ...latest, genUseAliyunOss: next },
                    });
                }}
                className="h-3 w-3 cursor-pointer"
            />
            <span className="whitespace-nowrap" title={fullOssLabel}>
                {tUi(ossDisplayLabel)}
            </span>
        </label>
    );
}

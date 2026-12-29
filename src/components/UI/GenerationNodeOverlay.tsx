import React from 'react';
import { useGenerationNodeAnimationMode } from '../../hooks/useGenerationNodeAnimationMode';
import { QiaodoumayiStarfieldOverlay } from './QiaodoumayiStarfieldOverlay';
import { SimpleGenerationStatusOverlay } from './SimpleGenerationStatusOverlay';
import { ThinkingGenerationOverlay } from './ThinkingGenerationOverlay';
import { BlocksGenerationOverlay } from './BlocksGenerationOverlay';
import { ProgressGenerationOverlay } from './ProgressGenerationOverlay';
import { ViewfinderGenerationOverlay } from './ViewfinderGenerationOverlay';
import { FlowGenerationOverlay } from './FlowGenerationOverlay';
import { QiaodoumayiGenerationOverlay, type QiaodoumayiGenerationOverlayProps } from './QiaodoumayiGenerationOverlay';

export interface GenerationNodeOverlayProps extends QiaodoumayiGenerationOverlayProps {
    isDark?: boolean;
    label?: string;
    progress?: number | null;
    hasUnderlyingContent?: boolean;
    onCancel?: (e: React.MouseEvent) => void;
    /** 节点提示词；目前只有「流光」会显示 */
    prompt?: string;
}

/**
 * 功能菜单三选：简约 / 点阵 / 星闪 / 思考 / 积木 / 进度 / 取景。
 * 模式存在模块里，发送态仍由 setNodeGeneratingVisual 点亮。
 */
export const GenerationNodeOverlay: React.FC<GenerationNodeOverlayProps> = React.memo((props) => {
    const mode = useGenerationNodeAnimationMode();
    const {
        isDark = true,
        label,
        progress,
        hasUnderlyingContent,
        onCancel,
        src,
        className,
        prompt,
        ...qiaodoumayi
    } = props;

    if (mode === 'off') {
        return (
            <SimpleGenerationStatusOverlay
                isDark={isDark}
                label={label}
                progress={progress}
                hasUnderlyingContent={hasUnderlyingContent ?? Boolean(src?.trim())}
                onCancel={onCancel}
                className={className}
            />
        );
    }

    if (mode === 'flow') {
        return (
            <FlowGenerationOverlay
                seed={qiaodoumayi.seed}
                isDark={isDark}
                label={label}
                progress={progress}
                hasUnderlyingContent={hasUnderlyingContent ?? Boolean(src?.trim())}
                onCancel={onCancel}
                className={className}
                prompt={prompt}
            />
        );
    }

    if (mode === 'viewfinder') {
        return (
            <ViewfinderGenerationOverlay
                isDark={isDark}
                label={label}
                progress={progress}
                hasUnderlyingContent={hasUnderlyingContent ?? Boolean(src?.trim())}
                onCancel={onCancel}
                className={className}
            />
        );
    }

    if (mode === 'progress') {
        return (
            <ProgressGenerationOverlay
                isDark={isDark}
                label={label}
                progress={progress}
                hasUnderlyingContent={hasUnderlyingContent ?? Boolean(src?.trim())}
                onCancel={onCancel}
                className={className}
            />
        );
    }

    if (mode === 'blocks') {
        return (
            <BlocksGenerationOverlay
                isDark={isDark}
                label={label}
                progress={progress}
                hasUnderlyingContent={hasUnderlyingContent ?? Boolean(src?.trim())}
                onCancel={onCancel}
                className={className}
            />
        );
    }

    if (mode === 'thinking') {
        return (
            <ThinkingGenerationOverlay
                isDark={isDark}
                label={label}
                progress={progress}
                hasUnderlyingContent={hasUnderlyingContent ?? Boolean(src?.trim())}
                onCancel={onCancel}
                className={className}
            />
        );
    }

    if (mode === 'starfield') {
        return (
            <QiaodoumayiStarfieldOverlay
                seed={qiaodoumayi.seed}
                src={src}
                mediaType={qiaodoumayi.mediaType}
                progressFillRef={qiaodoumayi.progressFillRef}
                progressThinBarRef={qiaodoumayi.progressThinBarRef}
                className={className}
            />
        );
    }

    return (
        <QiaodoumayiGenerationOverlay
            {...qiaodoumayi}
            src={src}
            className={className}
        />
    );
});

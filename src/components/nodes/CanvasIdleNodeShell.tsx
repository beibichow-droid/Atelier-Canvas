import React, { memo } from 'react';
import type { CanvasNode } from '../../types';
import { sanitizeCanvasDisplayText } from '../../utils/canvasDisplayText';
import { pickOssVideoImagePosterUrl } from '../../utils/globalOssMaterial';
import { CanvasMediaThumbShell } from './CanvasMediaThumbShell';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type IdleShellKind = 'text' | 'agent' | 'video-input';

export interface CanvasIdleNodeShellProps {
    node: CanvasNode;
    isDark: boolean;
    kind: IdleShellKind;
}

function compactLine(value: unknown, fallback: string): string {
    return sanitizeCanvasDisplayText(value, fallback).slice(0, 1200);
}

function getTextSummary(node: CanvasNode): string {
    const settings = (node.settings || {}) as Record<string, unknown>;
    return compactLine(
        settings.text || node.prompt || node.content,
        '点击节点编辑文字',
    );
}

function getAgentSummary(node: CanvasNode): string {
    const settings = (node.settings || {}) as Record<string, unknown>;
    return compactLine(
        settings.outputContent || settings.userPrompt || settings.systemPrompt || node.prompt,
        '点击节点配置 Agent',
    );
}

function getVideoPoster(node: CanvasNode): string {
    const settings = (node.settings || {}) as Record<string, unknown>;
    const frames = Array.isArray(node.frames) ? node.frames : [];
    return pickOssVideoImagePosterUrl(
        node.videoPosterUrl,
        typeof settings.videoPosterUrl === 'string' ? settings.videoPosterUrl : '',
        node.thumbnailUrl,
        frames[0]?.url,
    );
}

function CanvasIdleNodeShellComponent({ node, isDark, kind }: CanvasIdleNodeShellProps) {
    useUiLanguage();
    const baseClass = isDark
        ? 'bg-[#1f1f1f] text-zinc-200'
        : 'bg-white text-zinc-800';

    if (kind === 'video-input') {
        const poster = getVideoPoster(node);
        const frameCount = Array.isArray(node.frames) ? node.frames.length : 0;
        const duration = node.videoMeta?.duration;
        const meta = [
            typeof duration === 'number' && Number.isFinite(duration) ? `${duration.toFixed(1)}s` : '',
            frameCount > 0 ? `${frameCount} 帧` : '',
        ].filter(Boolean).join(' · ');

        return (
            <div
                data-canvas-idle-node-shell="video-input"
                className={`relative h-full w-full overflow-hidden rounded-2xl pointer-events-auto ${baseClass}`}
            >
                <CanvasMediaThumbShell
                    src={poster}
                    isDark={isDark}
                    nodeType="video-input"
                    nodeId={node.id}
                    worldWidth={node.width}
                    worldHeight={node.height}
                    emptyHint="点击节点查看视频"
                />
                <div
                    className={`pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 px-3 py-2 text-[11px] ${
                        isDark ? 'bg-black/70 text-zinc-200' : 'bg-white/85 text-zinc-700'
                    }`}
                >
                    <span className="truncate">{compactLine(node.nodeName, '视频输入')}</span>
                    {meta ? <span className="shrink-0 opacity-75">{meta}</span> : null}
                </div>
            </div>
        );
    }

    const isAgent = kind === 'agent';
    const title = compactLine(node.nodeName, isAgent ? 'Agent' : '文字');
    const summary = isAgent ? getAgentSummary(node) : getTextSummary(node);
    const settings = (node.settings || {}) as Record<string, unknown>;
    const referenceCount = Array.isArray(settings.inputItemOrder)
        ? settings.inputItemOrder.length
        : 0;

    return (
        <div
            data-canvas-idle-node-shell={kind}
            className={`relative flex h-full w-full flex-col overflow-hidden rounded-2xl pointer-events-auto ${baseClass}`}
            style={{ contain: 'layout paint style' }}
        >
            <div
                className={`flex shrink-0 items-center justify-between gap-3 border-b px-3 py-2 text-[11px] ${
                    isDark ? 'border-white/10 text-zinc-400' : 'border-zinc-200 text-zinc-500'
                }`}
            >
                <span className="truncate font-medium">{title}</span>
                <span className="shrink-0 opacity-70">
                    {isAgent ? 'Agent' : tUi("文字")}{referenceCount > 0 ? tUi(" · {0} 个引用", referenceCount) : ''}
                </span>
            </div>
            <div
                className={`min-h-0 flex-1 overflow-hidden whitespace-pre-wrap break-words px-3 py-3 text-[13px] leading-5 ${
                    isDark ? 'text-zinc-300' : 'text-zinc-700'
                }`}
                style={{
                    display: '-webkit-box',
                    WebkitBoxOrient: 'vertical',
                    WebkitLineClamp: Math.max(3, Math.min(12, Math.floor((node.height - 52) / 20))),
                }}
            >
                {summary}
            </div>
        </div>
    );
}

function areEqual(prev: CanvasIdleNodeShellProps, next: CanvasIdleNodeShellProps): boolean {
    return (
        prev.kind === next.kind &&
        prev.isDark === next.isDark &&
        prev.node.id === next.node.id &&
        prev.node.nodeName === next.node.nodeName &&
        prev.node.prompt === next.node.prompt &&
        prev.node.content === next.node.content &&
        prev.node.thumbnailUrl === next.node.thumbnailUrl &&
        prev.node.videoPosterUrl === next.node.videoPosterUrl &&
        prev.node.videoMeta === next.node.videoMeta &&
        prev.node.frames === next.node.frames &&
        prev.node.settings === next.node.settings &&
        prev.node.width === next.node.width &&
        prev.node.height === next.node.height
    );
}

export const CanvasIdleNodeShell = memo(CanvasIdleNodeShellComponent, areEqual);


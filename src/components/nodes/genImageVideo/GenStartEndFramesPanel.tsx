import React, { useState } from 'react';
import type { CanvasNode } from '../../../types';
import { isGenVideoFramesMode, isGenVideoFirstFrameOnly } from '../../../utils/genVideoFramesConnection';
import {
    GEN_PROMPT_APPLY_TEXT_EVENT,
    buildGenPromptTextWithInsert,
    getGenNodePromptEditorElement,
    type GenPromptApplyTextDetail,
} from '../../../utils/genNodePromptContentEditable';
import {
    restoreGenPromptInsertCursor,
    saveGenPromptCursorPos,
} from '../../../utils/promptEditableCursor';
import { referenceStripSlotTag } from '../../../utils/referenceStripAtTag';
import { LazyImage } from './LazyGenImage';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


export type GenStartEndFramesPanelProps = {
    node: CanvasNode;
    isDark: boolean;
    currentModel: string;
    connectingTarget: string | null;
    connectingInputType: string | null;
    /** 由父组件按 connections 解析后传入，保证连线即时刷新 */
    startFrameUrl: string | null;
    endFrameUrl: string | null;
    onInputMouseDown: (e: React.MouseEvent, inputType: string) => void;
    onInputMouseUp: (e: React.MouseEvent, inputType: string) => void;
    /** 缩略条同行内嵌：无下边距、shrink-0 */
    inline?: boolean;
    /** 点击 ⇄ 互换首尾帧（沿用画布连线 inputType） */
    onSwapFrames?: () => void;
    /** 取消首/尾帧连线 */
    onRemoveFrame?: (inputType: 'veo_start' | 'veo_end', e: React.MouseEvent) => void;
    /** 点击有图槽位时写入提示词 @N（与参考条一致） */
    onUpdatePrompt?: (prompt: string) => void;
};

function insertFramePromptTag(opts: {
    nodeId: string;
    currentModel: string;
    position1Based: number;
    onUpdatePrompt?: (prompt: string) => void;
}) {
    const { nodeId, currentModel, position1Based, onUpdatePrompt } = opts;
    if (!onUpdatePrompt) return;
    const editable = getGenNodePromptEditorElement(nodeId);
    if (!editable) return;
    const suffix = referenceStripSlotTag(position1Based);
    const { text, cursor } = buildGenPromptTextWithInsert(editable, suffix);
    const syncedText = text.replace(/\s+(@(?:图片|视频|音频)?\d+)/g, '$1');
    editable.dataset.cursorPos = String(cursor);
    editable.dispatchEvent(
        new CustomEvent<GenPromptApplyTextDetail>(GEN_PROMPT_APPLY_TEXT_EVENT, {
            detail: {
                text: syncedText,
                cursor,
                pillUpgrade: true,
            },
        }),
    );
    onUpdatePrompt(syncedText);
    editable.focus({ preventScroll: true });
    restoreGenPromptInsertCursor(editable);
}

function FrameSlot({
    label,
    badge,
    position1Based,
    inputType,
    imageUrl,
    isDark,
    connecting,
    nodeId,
    currentModel,
    onInputMouseDown,
    onInputMouseUp,
    onRemoveFrame,
    onUpdatePrompt,
}: {
    label: string;
    badge: string;
    position1Based: number;
    inputType: 'veo_start' | 'veo_end';
    imageUrl: string | null;
    isDark: boolean;
    connecting: boolean;
    nodeId: string;
    currentModel: string;
    onInputMouseDown: (e: React.MouseEvent, inputType: string) => void;
    onInputMouseUp: (e: React.MouseEvent, inputType: string) => void;
    onRemoveFrame?: (inputType: 'veo_start' | 'veo_end', e: React.MouseEvent) => void;
    onUpdatePrompt?: (prompt: string) => void;
}) {
    useUiLanguage();
    const [hovered, setHovered] = useState(false);

    return (
        <div
            data-input-type={inputType}
            title={imageUrl ? tUi("{0}（点击插入提示词）", label) : label}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            onMouseUp={(e) => onInputMouseUp(e, inputType)}
            className="relative h-9 w-9 shrink-0 touch-none select-none"
        >
            {imageUrl ? (
                <>
                    <span
                        className={`pointer-events-none absolute left-0 top-0 z-[3] flex h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border text-[8px] font-semibold leading-none shadow-sm ${
                            isDark
                                ? 'border-zinc-500/80 bg-[#1f1f1f] text-white'
                                : 'border-zinc-300 bg-zinc-100 text-zinc-800'
                        }`}
                    >
                        {badge}
                    </span>
                    {onRemoveFrame ? (
                        <button
                            type="button"
                            onMouseDown={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                            }}
                            onClick={(e) => {
                                e.stopPropagation();
                                onRemoveFrame(inputType, e);
                            }}
                            className={`absolute right-0 top-0 z-[4] flex h-3.5 w-3.5 translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full transition-opacity ${
                                hovered ? 'opacity-100' : 'opacity-0'
                            } ${isDark ? 'bg-red-600 hover:bg-red-500' : 'bg-red-500 hover:bg-red-600'} text-white shadow-lg`}
                            title={tUi("取消引用")}
                        >
                            <svg
                                width="6"
                                height="6"
                                viewBox="0 0 8 8"
                                fill="none"
                                xmlns="http://www.w3.org/2000/svg"
                                aria-hidden
                            >
                                <path
                                    d="M1 1L7 7M7 1L1 7"
                                    stroke="currentColor"
                                    strokeWidth="1.5"
                                    strokeLinecap="round"
                                />
                            </svg>
                        </button>
                    ) : null}
                    <div
                        className={`relative h-9 w-9 cursor-pointer overflow-hidden rounded-lg border ${
                            connecting
                                ? isDark
                                    ? 'border-white/55 ring-2 ring-white/25'
                                    : 'border-emerald-500 ring-2 ring-emerald-300/50'
                                : isDark
                                  ? 'border-white/25 bg-black/30'
                                  : 'border-zinc-300 bg-zinc-100'
                        }`}
                        onMouseDown={(e) => {
                            // 阻止提示词失焦，保住光标；否则输入文字后再点插不进 @ 关系 pill
                            e.preventDefault();
                            e.stopPropagation();
                            const editable = getGenNodePromptEditorElement(nodeId);
                            if (editable) saveGenPromptCursorPos(editable);
                        }}
                        onClick={(e) => {
                            e.stopPropagation();
                            insertFramePromptTag({
                                nodeId,
                                currentModel,
                                position1Based,
                                onUpdatePrompt,
                            });
                        }}
                    >
                        <LazyImage src={imageUrl} className="h-full w-full object-cover" alt={label} isDark={isDark} />
                    </div>
                </>
            ) : (
                <div
                    className={`flex h-9 w-9 cursor-pointer items-center justify-center overflow-hidden rounded-lg border transition-colors ${
                        connecting
                            ? isDark
                                ? 'border-white/55 bg-white/10 ring-2 ring-white/25'
                                : 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-300/50'
                            : isDark
                              ? 'border-white/20 bg-white/[0.04] hover:border-white/35 hover:bg-white/[0.07]'
                              : 'border-zinc-300 bg-zinc-50 hover:border-zinc-400 hover:bg-zinc-100'
                    }`}
                    onMouseDown={(e) => {
                        e.stopPropagation();
                        onInputMouseDown(e, inputType);
                    }}
                >
                    <span className={`text-[16px] leading-none ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>+</span>
                </div>
            )}
        </div>
    );
}

export function GenStartEndFramesPanel({
    node,
    isDark,
    currentModel,
    connectingTarget,
    connectingInputType,
    startFrameUrl,
    endFrameUrl,
    onInputMouseDown,
    onInputMouseUp,
    inline = false,
    onSwapFrames,
    onRemoveFrame,
    onUpdatePrompt,
}: GenStartEndFramesPanelProps) {
    useUiLanguage();
    if (node.type !== 'gen-video' || !isGenVideoFramesMode(node)) {
        return null;
    }

    const startFrame = startFrameUrl;
    const endFrame = endFrameUrl;
    const firstOnly = isGenVideoFirstFrameOnly(node);

    return (
        <div
            className={`flex shrink-0 items-center gap-1.5 ${inline ? '' : 'mb-1.5 px-0.5'}`}
            onMouseDown={(e) => e.stopPropagation()}
        >
            <FrameSlot
                label={tUi("首帧")}
                badge="1"
                position1Based={1}
                inputType="veo_start"
                imageUrl={startFrame}
                isDark={isDark}
                connecting={connectingTarget === node.id && connectingInputType === 'veo_start'}
                nodeId={node.id}
                currentModel={currentModel}
                onInputMouseDown={onInputMouseDown}
                onInputMouseUp={onInputMouseUp}
                onRemoveFrame={onRemoveFrame}
                onUpdatePrompt={onUpdatePrompt}
            />
            {!firstOnly && <><button
                type="button"
                className={`select-none px-0.5 text-[13px] ${isDark ? 'text-zinc-500 hover:text-zinc-300' : 'text-zinc-400 hover:text-zinc-600'}`}
                title={tUi("互换首尾帧")}
                aria-label={tUi("互换首尾帧")}
                disabled={!startFrame && !endFrame}
                onClick={(e) => {
                    e.stopPropagation();
                    onSwapFrames?.();
                }}
                onMouseDown={(e) => {
                    // 同样保住提示词焦点，避免点 ⇄ 打断正在输入的光标
                    e.preventDefault();
                    e.stopPropagation();
                }}
            >
                ⇄
            </button>
            <FrameSlot
                label={tUi("尾帧")}
                badge="2"
                position1Based={2}
                inputType="veo_end"
                imageUrl={endFrame}
                isDark={isDark}
                connecting={connectingTarget === node.id && connectingInputType === 'veo_end'}
                nodeId={node.id}
                currentModel={currentModel}
                onInputMouseDown={onInputMouseDown}
                onInputMouseUp={onInputMouseUp}
                onRemoveFrame={onRemoveFrame}
                onUpdatePrompt={onUpdatePrompt}
            /></>}
        </div>
    );
}

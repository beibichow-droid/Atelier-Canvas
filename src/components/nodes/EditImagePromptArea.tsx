import React from 'react';
import { ArrowUp, Loader2 } from 'lucide-react';
import type { AssetAtMentionItem } from '../UI/PromptTextareaWithAssetAtMention';
import type { PromptReferenceDisplayItem } from '../../utils/referenceStripAtTag';
import { PromptInputWithTags } from './genImageVideo/PromptInputWithTags';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export interface EditImagePromptAreaProps {
    nodeId: string;
    inputRef: React.RefObject<HTMLDivElement | null>;
    value: string;
    onChange: (value: string) => void;
    isDark: boolean;
    isEditingImage: boolean;
    editImageModelId: string;
    onSubmit: () => void;
    promptExpanded: boolean;
    onPromptExpandedChange: (expanded: boolean) => void;
    onComposerPopupToggle?: () => void;
    expandControlOnReferenceStrip?: boolean;
    onExpandControlChange?: (control: React.ReactNode) => void;
    alwaysShowExpandControl?: boolean;
    /** 为 false 时隐藏提示词下方发送钮（发送改挂底栏，对齐绘画节点） */
    showSubmitButton?: boolean;
    assetItems: AssetAtMentionItem[];
    assetCategories: string[];
    onSelectAsset: (item: AssetAtMentionItem) => void | Promise<void>;
    referenceItems: PromptReferenceDisplayItem[];
    onPasteReferenceUrl?: (url: string) => void | Promise<void>;
}

export const EditImagePromptArea: React.FC<EditImagePromptAreaProps> = ({
    nodeId,
    inputRef,
    value,
    onChange,
    isDark,
    isEditingImage,
    editImageModelId,
    onSubmit,
    promptExpanded,
    onPromptExpandedChange,
    onComposerPopupToggle,
    expandControlOnReferenceStrip = false,
    onExpandControlChange,
    alwaysShowExpandControl = false,
    showSubmitButton = true,
    assetItems,
    assetCategories,
    onSelectAsset,
    referenceItems,
    onPasteReferenceUrl,
}) => {
    useUiLanguage();
    const submitDisabled = isEditingImage || !editImageModelId;

    return (
        <div className="flex w-full min-w-0 flex-col">
            <PromptInputWithTags
                nodeId={`edit-image-${nodeId}`}
                nodeType="gen-image"
                value={value}
                onChange={onChange}
                placeholder={tUi("输入提示词...")}
                isDark={isDark}
                assetAtMentionItems={assetItems}
                assetAtMentionCategories={assetCategories}
                onSelectAssetAtMention={onSelectAsset}
                promptExpanded={promptExpanded}
                onPromptExpandedChange={onPromptExpandedChange}
                onComposerPopupToggle={onComposerPopupToggle}
                compactFloatingPromptPanel
                expandControlOnReferenceStrip={expandControlOnReferenceStrip}
                onExpandControlChange={onExpandControlChange}
                alwaysShowExpandControl={alwaysShowExpandControl}
                promptReferenceItems={referenceItems}
                onCmdEnterSubmit={onSubmit}
                editorRef={inputRef}
                disabled={isEditingImage}
                onPasteReferenceUrl={onPasteReferenceUrl}
            />
            {showSubmitButton ? (
                <div className="mt-1 flex w-full shrink-0 items-center justify-end">
                    <button
                        type="button"
                        className={`shrink-0 rounded-md border p-1.5 transition-all active:scale-95 ${
                            submitDisabled
                                ? isDark
                                    ? 'cursor-not-allowed border-white/15 text-zinc-500'
                                    : 'cursor-not-allowed border-zinc-200 text-zinc-400'
                                : isDark
                                  ? 'border-white/30 bg-transparent text-white hover:bg-white/5'
                                  : 'border-gray-300 bg-transparent text-gray-900 hover:bg-black/5'
                        }`}
                        disabled={submitDisabled}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                            e.stopPropagation();
                            if (!submitDisabled) onSubmit();
                        }}
                        title={isEditingImage ? tUi("改图生成中") : tUi("开始改图（Ctrl+Enter）")}
                    >
                        {isEditingImage ? (
                            <Loader2 size={12} className="animate-spin" />
                        ) : (
                            <ArrowUp size={12} />
                        )}
                    </button>
                </div>
            ) : null}
        </div>
    );
};

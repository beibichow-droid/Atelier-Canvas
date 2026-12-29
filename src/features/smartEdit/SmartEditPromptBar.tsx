import { useMemo, useState } from 'react';
import { ArrowUp } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import { getResolutionsForModel } from '../../config/api.constants';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { MarkerPreviewTrigger } from './MarkerPreviewCard';
import { SMART_EDIT_MARKER_CHROME, type SmartEditMarker, type SmartEditPromptSegment } from './types';
import { promptHasContent, updateTextSegment } from './promptDocument';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


function MarkerTokenChip({ number, onRemove }: { number: number; onRemove: () => void }) {
    useUiLanguage();
    return (
        <button
            type="button"
            className="inline-flex h-4 shrink-0 items-center rounded-full pr-1.5 text-[11px] font-semibold text-white"
            style={{ backgroundColor: SMART_EDIT_MARKER_CHROME }}
            title={tUi("悬停预览，点击移除")}
            onClick={onRemove}
        >
            <span className="mr-1 flex h-4 w-4 items-center justify-center rounded-full bg-white text-[10px] leading-none text-[#009EFA]">
                {number || '•'}
            </span>
            {tUi("标记")}{number || ''}
        </button>
    );
}

export function SmartEditPromptBar(props: {
    segments: SmartEditPromptSegment[];
    markers: SmartEditMarker[];
    imageUrl: string;
    sourceWidth: number;
    sourceHeight: number;
    previewMarkerId: string | null;
    modelId: string;
    resolution: string;
    models: ApiConfig[];
    submitting: boolean;
    hasAnnotations: boolean;
    showMarkerHint?: boolean;
    onSegmentsChange: (segments: SmartEditPromptSegment[]) => void;
    onRemoveMarker: (markerId: string) => void;
    onPreviewConsumed: () => void;
    onModelChange: (modelId: string) => void;
    onResolutionChange: (resolution: string) => void;
    onSubmit: () => void;
    submitLabel?: string;
    isDark?: boolean;
    embedded?: boolean;
}) {
    useUiLanguage();
    const isDark = props.isDark !== false;
    const [openMenu, setOpenMenu] = useState<'resolution' | null>(null);
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const resolutions = useMemo(() => getResolutionsForModel(props.modelId), [props.modelId]);
    const canSubmit = (promptHasContent(props.segments) || props.hasAnnotations) && !props.submitting;
    const empty = !promptHasContent(props.segments);
    const lastTextIndex = (() => {
        for (let index = props.segments.length - 1; index >= 0; index -= 1) {
            if (props.segments[index]?.type === 'text') return index;
        }
        return 0;
    })();
    const markerById = useMemo(() => {
        const map = new Map<string, SmartEditMarker>();
        for (const marker of props.markers) map.set(marker.id, marker);
        return map;
    }, [props.markers]);

    return (
        <div data-smart-edit-composer className={`flex flex-col items-stretch gap-1.5 ${props.embedded ? 'w-full max-w-full' : 'w-[min(760px,calc(100vw-48px))]'}`}>
            {props.showMarkerHint ? (
                <p className={`px-3 ${props.embedded ? 'text-left' : 'text-right'} text-[11px] leading-snug ${isDark ? 'text-white/45' : 'text-zinc-400'}`}>
                    {props.embedded ? tUi("标记定位适用于即梦模型") : tUi("只有即梦模型才认可这个逻辑坐标")}
                </p>
            ) : null}
            <div
                data-smart-edit-composer-body
                className={`pointer-events-auto flex gap-2 ${props.embedded ? 'flex-col items-stretch rounded-2xl border px-3 py-2' : 'items-center rounded-full px-3 py-1.5'} ${
                    isDark
                        ? props.embedded ? 'border-white/10 bg-[#222222]' : 'bg-[rgba(34,34,34,.78)] backdrop-blur-xl'
                        : 'border border-black/10 bg-white'
                }`}
            >
            <div data-smart-edit-prompt className={`relative flex min-w-0 flex-1 items-center gap-1 overflow-x-auto ${props.embedded ? 'min-h-[42px] px-0.5' : ''}`}>
                {props.segments.map((segment, index) => {
                    if (segment.type === 'marker') {
                        const marker = markerById.get(segment.markerId);
                        if (!marker) return null;
                        return (
                            <MarkerPreviewTrigger
                                key={`${segment.markerId}-${index}`}
                                marker={marker}
                                imageUrl={props.imageUrl}
                                sourceWidth={props.sourceWidth}
                                sourceHeight={props.sourceHeight}
                                forceOpen={props.previewMarkerId === marker.id}
                                onForceOpenConsumed={props.onPreviewConsumed}
                            >
                                <MarkerTokenChip
                                    number={marker.markerIndex}
                                    onRemove={() => props.onRemoveMarker(marker.id)}
                                />
                            </MarkerPreviewTrigger>
                        );
                    }
                    return (
                        <input
                            key={`text-${index}`}
                            value={segment.text}
                            onChange={(event) =>
                                props.onSegmentsChange(updateTextSegment(props.segments, index, event.target.value))
                            }
                            onKeyDown={(event) => {
                                // 光标在输入框开头按 Backspace，删除前面的标记
                                if (event.key === 'Backspace' && !event.nativeEvent.isComposing) {
                                    const el = event.currentTarget;
                                    const prev = props.segments[index - 1];
                                    if (el.selectionStart === 0 && el.selectionEnd === 0 && prev?.type === 'marker') {
                                        event.preventDefault();
                                        props.onRemoveMarker(prev.markerId);
                                        return;
                                    }
                                }
                                if (event.key === 'Enter' && !event.shiftKey) {
                                    event.preventDefault();
                                    if (canSubmit) props.onSubmit();
                                }
                            }}
                            placeholder={
                                empty && index === lastTextIndex
                                    ? tUi("描述你想改的内容，可用标记指出位置")
                                    : ''
                            }
                            className={`${
                                index === lastTextIndex ? 'min-w-[120px] flex-1' : 'w-[8px] min-w-[8px]'
                            } bg-transparent ${props.embedded ? 'text-[13px]' : 'text-[14px]'} outline-none ${
                                isDark
                                    ? 'text-white placeholder:text-white/35'
                                    : 'text-zinc-900 placeholder:text-zinc-400'
                            }`}
                            style={
                                index !== lastTextIndex && segment.text
                                    ? { width: `${Math.max(8, segment.text.length * 14)}px`, minWidth: 8 }
                                    : undefined
                            }
                        />
                    );
                })}
            </div>
            <div data-smart-edit-parameters className={props.embedded ? 'flex min-w-0 items-center gap-2' : 'contents'}>
            <div className="relative max-w-[168px] shrink-0" data-model-select-area>
                <ChatModelDropdown
                    scopeId="smart-edit-prompt"
                    dropdownType="smart-edit-image-model"
                    value={props.modelId}
                    models={props.models}
                    isDark={isDark}
                    logoKind="image"
                    activeDropdown={activeDropdown}
                    setActiveDropdown={setActiveDropdown}
                    onSelect={props.onModelChange}
                    menuPlacement="above"
                    menuAlign="end"
                    showChannelBar
                    channelKind="gen"
                    menuMaxHeight={360}
                    buttonVariant="bare"
                    className="!flex-none !overflow-visible w-auto max-w-[168px]"
                    menuZIndex={10120}
                />
            </div>
            {resolutions.length > 0 ? (
                <div className="relative">
                    <button
                        type="button"
                        className={`h-8 rounded-full px-2.5 text-[12px] ${
                            isDark ? 'text-white/80 hover:bg-white/8' : 'text-zinc-600 hover:bg-zinc-100'
                        }`}
                        onClick={() => setOpenMenu((value) => (value === 'resolution' ? null : 'resolution'))}
                    >
                        {props.resolution || resolutions[0]}
                    </button>
                    {openMenu === 'resolution' ? (
                        <div
                            className={`absolute bottom-full right-0 mb-2 min-w-[72px] overflow-hidden rounded-xl py-1 ${
                                isDark ? 'bg-[#202022]' : 'border border-black/10 bg-white'
                            }`}
                        >
                            {resolutions.map((item) => (
                                <button
                                    key={item}
                                    type="button"
                                    className={`block w-full px-3 py-1.5 text-left text-[12px] ${
                                        item === props.resolution
                                            ? isDark
                                                ? 'bg-white/12 text-white'
                                                : 'bg-[#18181b] text-white'
                                            : isDark
                                              ? 'text-white/75 hover:bg-white/8'
                                              : 'text-zinc-600 hover:bg-zinc-100'
                                    }`}
                                    onClick={() => {
                                        props.onResolutionChange(item);
                                        setOpenMenu(null);
                                    }}
                                >
                                    {item}
                                </button>
                            ))}
                        </div>
                    ) : null}
                </div>
            ) : null}
            <button
                type="button"
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-opacity disabled:opacity-35 ${props.embedded ? 'ml-auto' : ''} ${
                    isDark ? 'bg-white text-zinc-900' : 'bg-[#18181b] text-white'
                }`}
                aria-label={props.submitLabel || tUi("创建下游绘画节点")}
                disabled={!canSubmit}
                onClick={props.onSubmit}
            >
                <ArrowUp size={16} strokeWidth={2.2} />
            </button>
            </div>
            </div>
        </div>
    );
}

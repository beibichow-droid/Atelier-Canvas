/**
 * GPT 5.6 推理强度：与视觉反推 Gemini 格式下拉同一套 Portal / 底栏交互
 */
import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { scrollDropdownMenuToSelected, DROPDOWN_OPTION_SELECTED_ATTR } from '../../utils/dropdownScrollToSelected';
import {
    getReasoningEffortOptionsForModel,
    normalizeReasoningEffortForModel,
    usesClaudeAdaptiveThinking,
    usesClaudeThinkingSendModel,
    usesGeminiThinkingSendModel,
    usesGeminiVariantSendModel,
    type ReasoningEffort,
    type ReasoningEffortOption,
} from '../../utils/reasoningEffort';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { isOpenRouterModel } from '../../config/openRouterModels';


export interface ReasoningEffortDropdownProps {
    optionsOverride?: ReasoningEffortOption[];
    unavailableMessage?: string;
    onRetry?: () => void;
    nodeId: string;
    dropdownType: string;
    value: ReasoningEffort;
    isDark: boolean;
    activeDropdown: { nodeId: string; type: string } | null;
    setActiveDropdown: React.Dispatch<React.SetStateAction<{ nodeId: string; type: string } | null>>;
    onSelect: (effort: ReasoningEffort) => void;
    buttonClassName?: string;
    /** above：向上；below：向下；auto：按视口空间自动。底栏默认向上。 */
    menuPlacement?: 'above' | 'below' | 'auto';
    /** start：菜单左缘对齐按钮；end：右缘对齐（右侧触发器避免被裁切） */
    menuAlign?: 'start' | 'end';
    modelId?: string;
    modelName?: string;
    menuZIndex?: number;
    menuClassName?: string;
    buttonVariant?: 'default' | 'bare';
}

export function ReasoningEffortDropdown({
    optionsOverride,
    unavailableMessage,
    onRetry,
    nodeId,
    dropdownType,
    value,
    isDark,
    activeDropdown,
    setActiveDropdown,
    onSelect,
    buttonClassName = '',
    menuPlacement = 'above',
    menuAlign = 'start',
    modelId,
    modelName,
    menuZIndex = 9999,
    menuClassName = '',
    buttonVariant = 'default',
}: ReasoningEffortDropdownProps) {
    useUiLanguage();
    const options = optionsOverride || getReasoningEffortOptionsForModel(modelId, modelName);
    const effort = optionsOverride ? (options.some((o) => o.value === value) ? value : options[0]?.value) : normalizeReasoningEffortForModel(modelId, value, modelName);
    const openRouter = isOpenRouterModel(modelId);
    const geminiThinking = !openRouter && usesGeminiThinkingSendModel(modelId, modelName);
    const geminiVariant = !openRouter && usesGeminiVariantSendModel(modelId, modelName);
    const claudeThinking = !openRouter && usesClaudeThinkingSendModel(modelId, modelName);
    const effortLabel = options.length ? options.find((opt) => opt.value === effort)?.label || '高' : '思考等级';
    const formatEffortLabel = (label: string) => (label === '关闭' && !geminiThinking ? '关闭思考' : label);
    const isOpen = activeDropdown?.nodeId === nodeId && activeDropdown.type === dropdownType;
    const buttonRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const placementRef = useRef<'below' | 'above'>('above');
    const menuMinWidthRef = useRef(160);

    const lockPlacement = useCallback(() => {
        const btn = buttonRef.current;
        if (!btn || typeof window === 'undefined') return;
        const rect = btn.getBoundingClientRect();
        const gap = 4;
        const viewportPad = 8;
        const estimatedMenuHeight = options.length * 36 + 36;
        const spaceBelow = window.innerHeight - rect.bottom - gap - viewportPad;
        const spaceAbove = rect.top - gap - viewportPad;
        if (menuPlacement === 'below') {
            placementRef.current = 'below';
        } else if (menuPlacement === 'above') {
            placementRef.current = 'above';
        } else {
            placementRef.current =
                spaceBelow >= estimatedMenuHeight || spaceBelow >= spaceAbove ? 'below' : 'above';
        }
        menuMinWidthRef.current = Math.max(rect.width, 168);
    }, [menuPlacement, options.length]);

    const syncMenuPosition = useCallback(() => {
        const btn = buttonRef.current;
        const menu = menuRef.current;
        if (!btn || !menu || typeof window === 'undefined') return;
        const rect = btn.getBoundingClientRect();
        const gap = 4;
        const viewportPad = 8;
        const openBelow = placementRef.current === 'below';
        menu.style.position = 'fixed';
        menu.style.minWidth = `${menuMinWidthRef.current}px`;
        menu.style.maxWidth = 'calc(100vw - 16px)';
        menu.style.zIndex = String(menuZIndex);
        menu.style.visibility = 'visible';
        const menuWidth = Math.min(
            Math.max(menu.offsetWidth || menuMinWidthRef.current, menuMinWidthRef.current),
            window.innerWidth - viewportPad * 2,
        );
        const preferredLeft = menuAlign === 'end' ? rect.right - menuWidth : rect.left;
        const maxLeft = window.innerWidth - viewportPad - menuWidth;
        menu.style.left = `${Math.min(Math.max(preferredLeft, viewportPad), Math.max(viewportPad, maxLeft))}px`;
        if (openBelow) {
            menu.style.top = `${rect.bottom + gap}px`;
            menu.style.bottom = '';
            menu.style.maxHeight = `${Math.max(window.innerHeight - rect.bottom - gap - viewportPad, 120)}px`;
        } else {
            menu.style.top = '';
            menu.style.bottom = `${window.innerHeight - rect.top + gap}px`;
            menu.style.maxHeight = `${Math.max(rect.top - gap - viewportPad, 120)}px`;
        }
    }, [menuAlign, menuZIndex]);

    useLayoutEffect(() => {
        if (!isOpen) return;
        lockPlacement();
        syncMenuPosition();
        scrollDropdownMenuToSelected(menuRef.current);
        let rafId = 0;
        const tick = () => {
            syncMenuPosition();
            rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(rafId);
    }, [isOpen, lockPlacement, syncMenuPosition, effort]);

    useEffect(() => {
        if (!isOpen) return;
        const handlePointerDownOutside = (event: MouseEvent) => {
            const target = event.target as Node | null;
            if (!target) return;
            if (buttonRef.current?.contains(target)) return;
            if (menuRef.current?.contains(target)) return;
            setActiveDropdown(null);
        };
        document.addEventListener('mousedown', handlePointerDownOutside, true);
        return () => document.removeEventListener('mousedown', handlePointerDownOutside, true);
    }, [isOpen, setActiveDropdown]);

    const menuContent = isOpen ? (
        <div
            ref={menuRef}
            className={`node-dropdown-menu rounded-xl shadow-xl p-1.5 border overflow-y-auto scrollbar-hide ${
                isDark ? 'bg-[#1f1f1f] border-zinc-700' : 'bg-white border-zinc-200'
            } ${isDark ? 'is-dark' : ''} ${menuClassName}`}
            style={{ position: 'fixed', visibility: 'hidden', zIndex: menuZIndex }}
            onMouseDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
        >
            <div
                className={`px-2 pt-1 pb-1.5 text-[10px] font-medium tracking-wide ${
                    isDark ? 'text-zinc-500' : 'text-zinc-400'
                }`}
            >
                {claudeThinking ? tUi("思考模式") : geminiThinking ? tUi("思考等级") : geminiVariant ? tUi("型号") : tUi("推理强度")}
            </div>
            {options.length === 0 && <div className="px-2 py-1 text-xs max-w-64">
                <p role="status">{unavailableMessage || tUi("暂未读取到此模型的思考档位")}</p>
                {onRetry && <button type="button" className="mt-2 underline" onClick={(e) => { e.stopPropagation(); onRetry(); }}>{tUi("重新读取档位")}</button>}
            </div>}
            {options.map((opt) => {
                const selected = effort === opt.value;
                return (
                    <button
                        key={opt.value}
                        type="button"
                        {...(selected ? { [DROPDOWN_OPTION_SELECTED_ATTR]: 'true' as const } : {})}
                        onClick={(e) => {
                            e.stopPropagation();
                            onSelect(opt.value);
                            setActiveDropdown(null);
                        }}
                        className={`w-full flex items-start justify-between gap-2 px-2 py-1.5 rounded-lg text-left text-xs transition-colors ${
                            isDark
                                ? 'hover:bg-zinc-800/90 text-zinc-300'
                                : 'hover:bg-zinc-100 text-zinc-700'
                        } ${selected ? (isDark ? 'bg-zinc-800 text-white' : 'bg-zinc-100 text-zinc-900') : ''}`}
                    >
                        <span className="min-w-0 flex flex-col">
                            <span className="font-medium whitespace-nowrap">{tUi(formatEffortLabel(opt.label))}</span>
                            {opt.description ? (
                                <span
                                    className={`mt-0.5 text-[10px] leading-tight ${
                                        isDark ? 'text-zinc-500' : 'text-zinc-400'
                                    }`}
                                >
                                    {tUi(opt.description)}
                                </span>
                            ) : null}
                        </span>
                        {selected ? <Check size={13} className="mt-0.5 shrink-0 opacity-90" /> : null}
                    </button>
                );
            })}
        </div>
    ) : null;

    return (
        <div className="relative overflow-visible shrink-0" data-model-select-area>
            <button
                ref={buttonRef}
                type="button"
                title={
                    openRouter ? 'OpenRouter 思考等级；仅显示当前模型支持的档位，思考与正文共用输出额度' : optionsOverride ? tUi("思考等级：控制 Codex 的推理深度") : usesClaudeAdaptiveThinking(modelId, modelName)
                        ? tUi("思考常开；档位越高通常思考越深，思考与正文共用输出额度")
                        : claudeThinking
                        ? tUi("思考模式：关闭发底模，思考发 -thinking 模型")
                        : geminiThinking
                          ? tUi("思考等级：关闭发底模，其余档位发送 thinking 模型")
                          : geminiVariant
                            ? tUi("型号：切换 Pro / Flash / Lite，发送对应模型")
                            : tUi("推理强度：写入 Responses API reasoning.effort")
                }
                onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setActiveDropdown(isOpen ? null : { nodeId, type: dropdownType });
                }}
                onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                }}
                className={`node-dropdown-button flex items-center gap-1 rounded text-xs transition-colors outline-none cursor-pointer ${
                    buttonVariant === 'bare'
                        ? `border-0 bg-transparent px-1 py-1 ${
                              isDark ? 'text-white/75 hover:text-white' : 'text-zinc-700 hover:text-zinc-900'
                          }`
                        : `px-2 py-1 border ${
                              isDark
                                  ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
                                  : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
                          }`
                } ${buttonClassName}`}
            >
                <span className="truncate max-w-[72px]">{tUi(formatEffortLabel(effortLabel))}</span>
                <ChevronDown size={10} className={`shrink-0 opacity-70 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>
            {menuContent && typeof document !== 'undefined' ? createPortal(menuContent, document.body) : null}
        </div>
    );
}

import { RoundedSelect } from '../UI/RoundedSelect';
import { resolveModelConfigApiKey } from '../../utils/savedApiKeys';
/**
 * 从 Skill 生成工作流 - 弹窗
 * 输入 Skill 文本，选择模型，调用大模型解析后在画布上创建节点与分组。
 */

import React, { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, ChevronDown, RefreshCw } from 'lucide-react';
import { Modal } from '../UI/Modal';
import { callSkillToWorkflow, callSkillToWorkflowContinue, tryParseSkillToWorkflowContentWithError, convertContentToWorkflowJson, type SkillToWorkflowResult } from '../../services/skillToWorkflow.service';
import { getSavedSkills, SAVED_SKILLS_CHANGED_EVENT, type SavedSkillItem } from '../../config/savedSkills';
import { scrollDropdownMenuToSelected, DROPDOWN_OPTION_SELECTED_ATTR } from '../../utils/dropdownScrollToSelected';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface ApiConfigOption {
    id: string;
    provider?: string;
    modelName?: string;
    type?: string;
    key?: string;
    url?: string;
}

interface SkillToWorkflowModalProps {
    isOpen: boolean;
    onClose: () => void;
    isDark: boolean;
    /** 打开时预填的 Skill 文本（如从 Chat 传入） */
    initialText?: string;
    /** Chat 类型 API 配置列表 */
    apiConfigs: ApiConfigOption[];
    /** 当前选中的 Chat 模型 id */
    chatModel: string;
    /** 全局 API Key，与画布 Chat 一致：当所选模型未配置 key 时使用 */
    globalApiKey?: string;
    /** 解析成功后，在画布上逐节点创建并分组（可异步）；由父组件实现 */
    onCreateWorkflow: (result: SkillToWorkflowResult) => void | Promise<void>;
    /** 解析或请求失败时由父组件展示错误 */
    onError: (message: string) => void;
}

export const SkillToWorkflowModal: React.FC<SkillToWorkflowModalProps> = ({
    isOpen,
    onClose,
    isDark,
    initialText = '',
    apiConfigs,
    chatModel,
    globalApiKey = '',
    onCreateWorkflow,
    onError,
}) => {
    useUiLanguage();
    const [skillText, setSkillText] = useState('');
    const [modelId, setModelId] = useState(chatModel);
    const [isGenerating, setIsGenerating] = useState(false);
    /** 从当前结果创建时若本地解析失败，调大模型智能转换 */
    const [isConverting, setIsConverting] = useState(false);
    /** 流式接收的解析结果文案，用于“提示词流式输入”展示 */
    const [streamingContent, setStreamingContent] = useState('');
    const [modelSelectOpen, setModelSelectOpen] = useState(false);
    /** Skill 库：本地已保存的 Skill 列表，用于从此处直接选取填入 */
    const [savedSkillsList, setSavedSkillsList] = useState<SavedSkillItem[]>([]);
    const [skillLibOpen, setSkillLibOpen] = useState(false);
    const [skillLibPosition, setSkillLibPosition] = useState<{ top?: number; bottom?: number; left: number; width: number; maxHeight: number } | null>(null);
    const skillLibRef = useRef<HTMLDivElement>(null);
    const skillLibListRef = useRef<HTMLUListElement>(null);
    const [dropdownPosition, setDropdownPosition] = useState<{
        top?: number;
        bottom?: number;
        left: number;
        width: number;
        maxHeight: number;
    } | null>(null);
    const modelSelectRef = useRef<HTMLDivElement>(null);
    const dropdownListRef = useRef<HTMLUListElement>(null);

    useEffect(() => {
        if (!isOpen) {
            setModelSelectOpen(false);
            setSkillLibOpen(false);
        }
    }, [isOpen]);

    useLayoutEffect(() => {
        if (!modelSelectOpen) {
            setDropdownPosition(null);
            return;
        }
        const el = modelSelectRef.current;
        if (el) {
            const rect = el.getBoundingClientRect();
            const gap = 8;
            const spaceBelow = window.innerHeight - rect.bottom - gap;
            const spaceAbove = rect.top - gap;
            const maxH = 400;
            if (spaceAbove > spaceBelow && spaceBelow < 200) {
                setDropdownPosition({
                    bottom: window.innerHeight - rect.top + 4,
                    left: rect.left,
                    width: rect.width,
                    maxHeight: Math.min(maxH, spaceAbove),
                });
            } else {
                setDropdownPosition({
                    top: rect.bottom + 4,
                    left: rect.left,
                    width: rect.width,
                    maxHeight: Math.min(maxH, Math.max(spaceBelow, 240)),
                });
            }
        }
        const handleScrollOrResize = (e: Event) => {
            if (e.type === 'resize') {
                setModelSelectOpen(false);
                return;
            }
            // 在下拉列表内滚动时不关闭，方便用滚轮上下选择
            if (e.target && dropdownListRef.current?.contains(e.target as Node)) return;
            setModelSelectOpen(false);
        };
        window.addEventListener('scroll', handleScrollOrResize, true);
        window.addEventListener('resize', handleScrollOrResize);
        return () => {
            window.removeEventListener('scroll', handleScrollOrResize, true);
            window.removeEventListener('resize', handleScrollOrResize);
        };
    }, [modelSelectOpen]);

    useLayoutEffect(() => {
        if (!modelSelectOpen || !dropdownPosition) return;
        scrollDropdownMenuToSelected(dropdownListRef.current);
    }, [modelSelectOpen, dropdownPosition, modelId]);

    useLayoutEffect(() => {
        if (!skillLibOpen) {
            setSkillLibPosition(null);
            return;
        }
        const el = skillLibRef.current;
        if (el) {
            const rect = el.getBoundingClientRect();
            const gap = 8;
            const spaceBelow = window.innerHeight - rect.bottom - gap;
            const maxH = 280;
            setSkillLibPosition({
                top: rect.bottom + 4,
                left: rect.left,
                width: rect.width,
                maxHeight: Math.min(maxH, Math.max(spaceBelow, 160)),
            });
        }
        const handleScrollOrResize = (e: Event) => {
            if (e.type === 'resize') {
                setSkillLibOpen(false);
                return;
            }
            // 在下拉列表内滚动（滚轮/拖动滑杆）时不关闭
            if (e.target && skillLibListRef.current?.contains(e.target as Node)) return;
            setSkillLibOpen(false);
        };
        window.addEventListener('scroll', handleScrollOrResize, true);
        window.addEventListener('resize', handleScrollOrResize);
        return () => {
            window.removeEventListener('scroll', handleScrollOrResize, true);
            window.removeEventListener('resize', handleScrollOrResize);
        };
    }, [skillLibOpen]);
    useEffect(() => {
        if (!modelSelectOpen) return;
        const handleClickOutside = (e: MouseEvent) => {
            const target = e.target as Node;
            if (
                modelSelectRef.current?.contains(target) ||
                dropdownListRef.current?.contains(target)
            ) return;
            setModelSelectOpen(false);
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [modelSelectOpen]);

    useEffect(() => {
        if (!skillLibOpen) return;
        const handleClickOutside = (e: MouseEvent) => {
            const target = e.target as Node;
            if (skillLibRef.current?.contains(target) || skillLibListRef.current?.contains(target)) return;
            setSkillLibOpen(false);
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [skillLibOpen]);

    const chatConfigs = apiConfigs.filter((c) => c.type === 'Chat');
    const currentConfig = chatConfigs.find((c) => c.id === modelId) || chatConfigs[0];

    useEffect(() => {
        if (isOpen) {
            setSkillText(initialText);
            setModelId(chatModel);
            setSavedSkillsList(getSavedSkills());
        }
    }, [isOpen, initialText, chatModel]);

    useEffect(() => {
        const onSavedSkillsChanged = () => setSavedSkillsList(getSavedSkills());
        window.addEventListener(SAVED_SKILLS_CHANGED_EVENT, onSavedSkillsChanged);
        return () => window.removeEventListener(SAVED_SKILLS_CHANGED_EVENT, onSavedSkillsChanged);
    }, []);

    /** 将底层报错转为对用户友好的提示（尤其切换不同 Chat 模型时的网络/接口错误） */
    const getFriendlyErrorMessage = useCallback((err: unknown): string => {
        const raw = err instanceof Error ? err.message : String(err);
        if (!raw || raw === '[object Object]') {
            return '请求失败，请检查网络或到设置中确认该模型的 API 地址与 Key 后重试。';
        }
        const lower = raw.toLowerCase();
        if (lower.includes('err_connection_closed') || lower.includes('connection closed') || lower.includes('failed to fetch') || lower.includes('network')) {
            return '当前模型接口连接失败，请检查网络或到设置中确认该模型的 API 地址与 Key 是否正确。';
        }
        if (lower.includes('401') || lower.includes('unauthorized')) {
            return 'API Key 无效或已过期，请在设置中检查该模型的 Key。';
        }
        if (lower.includes('404') || lower.includes('not found')) {
            return '当前模型接口地址不可用，请在设置中检查该模型的 API 地址。';
        }
        if (lower.includes('timeout') || lower.includes('timed out')) {
            return '请求超时，请稍后重试或更换模型。';
        }
        if (lower.includes('返回格式') || lower.includes('parse') || lower.includes('json')) {
            return '模型返回格式有误，请重试或精简 Skill 内容后再生成。';
        }
        if (lower.includes('step') || lower.includes('node') || lower.includes('workflow') || lower.includes('create')) {
            return '创建工作流时出错，请重试。若仍失败可尝试精简 Skill 内容或更换模型。';
        }
        if (raw.length > 120) {
            return '请求失败，请检查网络或该模型的 API 设置后重试。';
        }
        return raw;
    }, []);

    const handleGenerate = useCallback(async () => {
        const text = skillText.trim();
        if (!text) {
            onError('请先输入 Skill 内容');
            return;
        }
        // 与画布 Chat 一致：优先用所选模型的 key，否则用全局 API Key
        const apiKey = resolveModelConfigApiKey(currentConfig, globalApiKey);
        if (!apiKey) {
            onError('请先在设置中配置对话模型的 API Key');
            return;
        }
        const baseUrl = (currentConfig?.url || 'https://ai.comfly.chat').replace(/\/+$/, '');
        const model = currentConfig?.modelName || 'gpt-5.5';

        setIsGenerating(true);
        setStreamingContent('');
        try {
            const result = await callSkillToWorkflow({
                skillText: text,
                apiKey,
                baseUrl,
                model,
                onStreamChunk: (partial) => setStreamingContent(partial),
            });
            await Promise.resolve(onCreateWorkflow(result));
            setStreamingContent('');
            onClose();
        } catch (err) {
            onError(getFriendlyErrorMessage(err));
            // 出错时保留流式内容，不清空
        } finally {
            setIsGenerating(false);
        }
    }, [skillText, currentConfig, globalApiKey, onCreateWorkflow, onClose, onError, getFriendlyErrorMessage]);

    /** 根据当前流式内容续写，成功后创建工作流并关闭，失败则保留内容并提示 */
    const handleContinue = useCallback(async () => {
        const text = skillText.trim();
        if (!text || !streamingContent) return;
        const apiKey = resolveModelConfigApiKey(currentConfig, globalApiKey);
        if (!apiKey) {
            onError('请先在设置中配置对话模型的 API Key');
            return;
        }
        const baseUrl = (currentConfig?.url || 'https://ai.comfly.chat').replace(/\/+$/, '');
        const model = currentConfig?.modelName || 'gpt-5.5';

        setIsGenerating(true);
        try {
            const result = await callSkillToWorkflowContinue({
                skillText: text,
                apiKey,
                baseUrl,
                model,
                existingContent: streamingContent,
                onStreamChunk: (partial) => setStreamingContent(partial),
            });
            await Promise.resolve(onCreateWorkflow(result));
            setStreamingContent('');
            onClose();
        } catch (err) {
            onError(getFriendlyErrorMessage(err));
        } finally {
            setIsGenerating(false);
        }
    }, [skillText, streamingContent, currentConfig, globalApiKey, onCreateWorkflow, onClose, onError, getFriendlyErrorMessage]);

    /** 从当前解析结果手动创建工作流（不重新请求接口），解析成功则创建并关闭 */
    const handleCreateFromCurrentContent = useCallback(async () => {
        if (!streamingContent?.trim()) return;
        const apiKey = resolveModelConfigApiKey(currentConfig, globalApiKey);
        const baseUrl = (currentConfig?.url || 'https://ai.comfly.chat').replace(/\/+$/, '');
        const model = currentConfig?.modelName || 'gpt-5.5';

        const { result: localResult, errorMessage } = tryParseSkillToWorkflowContentWithError(streamingContent);
        if (localResult) {
            try {
                await Promise.resolve(onCreateWorkflow(localResult));
                setStreamingContent('');
                onClose();
            } catch (err) {
                onError(getFriendlyErrorMessage(err));
            }
            return;
        }

        if (!apiKey || chatConfigs.length === 0) {
            onError(errorMessage || '当前解析结果无法识别为有效工作流，可尝试续写或重新生成');
            return;
        }

        setIsConverting(true);
        try {
            const converted = await convertContentToWorkflowJson({
                content: streamingContent,
                apiKey,
                baseUrl,
                model,
                onStreamChunk: (partial) => setStreamingContent(partial),
            });
            const { result: convertedResult, errorMessage: convertErr } = tryParseSkillToWorkflowContentWithError(converted);
            if (convertedResult) {
                await Promise.resolve(onCreateWorkflow(convertedResult));
                setStreamingContent('');
                onClose();
            } else {
                onError(convertErr || '智能转换后仍无法解析为工作流，请尝试续写或精简内容');
                setStreamingContent(converted);
            }
        } catch (err) {
            onError(getFriendlyErrorMessage(err));
        } finally {
            setIsConverting(false);
        }
    }, [streamingContent, currentConfig, globalApiKey, chatConfigs.length, onCreateWorkflow, onClose, onError, getFriendlyErrorMessage]);

    const handlePasteFromClipboard = useCallback(() => {
        navigator.clipboard.readText().then((text) => {
            if (text?.trim()) setStreamingContent(text.trim());
        }).catch(() => onError('无法读取剪贴板，请确保已允许剪贴板权限'));
    }, [onError]);

    return (
        <Modal isOpen={isOpen} onClose={onClose} title={tUi("从 Skill 生成工作流")} theme={isDark ? 'dark' : 'light'}>
            <div className={`p-5 flex flex-col gap-4 ${isDark ? 'bg-[#09090b]' : 'bg-white'}`}>
                <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                        {isDark ? (
                            <>
                                <div ref={skillLibRef} className="flex-1 min-w-0 relative">
                                    <button
                                        type="button"
                                        onClick={() => !isGenerating && setSkillLibOpen((v) => !v)}
                                        disabled={isGenerating}
                                        className={`w-full px-3 py-2 rounded-lg text-sm outline-none flex items-center justify-between gap-2 text-left bg-transparent text-zinc-200 border border-zinc-700 focus:ring-2 focus:ring-zinc-400/60 focus:ring-inset`}
                                    >
                                        <span className="truncate">
                                            {savedSkillsList.length === 0 ? tUi("暂无") : tUi("选择…")}
                                        </span>
                                        <ChevronDown size={16} className={`shrink-0 transition-transform ${skillLibOpen ? 'rotate-180' : ''}`} />
                                    </button>
                                </div>
                                {skillLibOpen && skillLibPosition &&
                                    createPortal(
                                        <ul
                                            ref={skillLibListRef}
                                            role="listbox"
                                            onWheel={(e) => e.stopPropagation()}
                                            style={{
                                                position: 'fixed',
                                                top: skillLibPosition.top,
                                                left: skillLibPosition.left,
                                                width: skillLibPosition.width,
                                                maxHeight: skillLibPosition.maxHeight,
                                            }}
                                            className="py-1 rounded-lg shadow-xl overflow-y-auto minimal-scrollbar z-[101] bg-black border border-zinc-800"
                                        >
                                            {savedSkillsList.length === 0 ? (
                                                <li className="px-3 py-2 text-sm text-zinc-500">{tUi("暂无")}</li>
                                            ) : (
                                                savedSkillsList.map((s) => (
                                                    <li key={s.id}>
                                                        <button
                                                            type="button"
                                                            role="option"
                                                            onClick={() => {
                                                                setSkillText(s.content);
                                                                setSkillLibOpen(false);
                                                            }}
                                                            className="w-full px-3 py-2 text-left text-sm text-zinc-200 hover:bg-zinc-900 focus:bg-zinc-900 focus:outline-none"
                                                        >
                                                            {s.name}
                                                        </button>
                                                    </li>
                                                ))
                                            )}
                                        </ul>,
                                        document.body
                                    )}
                            </>
                        ) : (
                            <RoundedSelect isDark={isDark}
                                value=""
                                onValueChange={(selectedValue) => {
                                    const id = selectedValue;
                                    if (!id) return;
                                    const skill = savedSkillsList.find((s) => s.id === id);
                                    if (skill) setSkillText(skill.content);
                                }}
                                disabled={isGenerating}
                                className="flex-1 min-w-0 px-3 py-2 rounded-lg text-sm outline-none bg-white border border-zinc-300 text-zinc-900 focus:border-blue-400 focus:ring-1 focus:ring-blue-400/30"
                            >
                                <option value="">{savedSkillsList.length === 0 ? tUi("暂无") : tUi("选择…")}</option>
                                {savedSkillsList.map((s) => (
                                    <option key={s.id} value={s.id}>{s.name}</option>
                                ))}
                            </RoundedSelect>
                        )}
                        <button
                            type="button"
                            onClick={() => setSavedSkillsList(getSavedSkills())}
                            disabled={isGenerating}
                            title={tUi("刷新 Skill 库")}
                            className={`p-2 rounded-lg shrink-0 ${isDark ? 'text-zinc-400 hover:bg-zinc-800' : 'text-zinc-600 hover:bg-zinc-100'}`}
                        >
                            <RefreshCw size={16} />
                        </button>
                    </div>
                </div>
                <div>
                    <label className={`block text-xs font-medium mb-1 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                        {tUi("Skill 内容")}</label>
                    <textarea
                        value={skillText}
                        onChange={(e) => setSkillText(e.target.value)}
                        placeholder={tUi("粘贴 Skill 全文或描述")}
                        className={`w-full min-h-[200px] px-3 py-2 rounded-lg text-sm resize-y overflow-y-auto minimal-scrollbar outline-none ${
                            isDark
                                ? 'bg-transparent text-zinc-200 placeholder:text-zinc-500 border-0 focus:ring-2 focus:ring-zinc-400/60 focus:ring-inset'
                                : 'bg-white border border-zinc-300 text-zinc-900 placeholder:text-zinc-400 focus:border-blue-400 focus:ring-1 focus:ring-blue-400/30'
                        }`}
                        disabled={isGenerating}
                    />
                </div>
                {(streamingContent || !isGenerating) && (
                    <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                            <label className={`text-xs font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                                {isGenerating ? tUi("解析中（流式）") : tUi("解析结果")}
                            </label>
                            {!isGenerating && (
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={handlePasteFromClipboard}
                                        disabled={isConverting}
                                        className={`text-xs px-2 py-1 rounded ${isDark ? 'text-zinc-300 hover:bg-zinc-800' : 'text-blue-600 hover:bg-blue-50'}`}
                                    >
                                        {tUi("粘贴")}</button>
                                    <button
                                        type="button"
                                        onClick={handleCreateFromCurrentContent}
                                        disabled={!streamingContent?.trim() || isConverting}
                                        className={`text-xs px-2 py-1 rounded flex items-center gap-1 ${isDark ? 'text-zinc-300 hover:bg-zinc-800' : 'text-blue-600 hover:bg-blue-50'}`}
                                    >
                                        {isConverting ? (
                                            <>
                                                <Loader2 size={12} className="animate-spin shrink-0" />
                                                {tUi("智能转换中…")}</>
                                        ) : (
                                            tUi("从当前结果创建")
                                        )}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleContinue}
                                        disabled={chatConfigs.length === 0 || !streamingContent?.trim() || isConverting}
                                        className={`text-xs px-2 py-1 rounded ${isDark ? 'text-zinc-300 hover:bg-zinc-800' : 'text-blue-600 hover:bg-blue-50'}`}
                                    >
                                        {tUi("续写")}</button>
                                </div>
                            )}
                        </div>
                        <div
                            className={`w-full max-h-[280px] overflow-y-auto rounded-lg px-3 py-2 text-xs font-mono whitespace-pre-wrap break-words minimal-scrollbar ${
                                isDark
                                    ? 'bg-transparent text-zinc-300 border-0'
                                    : 'bg-zinc-50 border border-zinc-300 text-zinc-700'
                            }`}
                        >
                            {streamingContent || (
                                <span className={isDark ? 'text-zinc-500' : 'text-zinc-400'}>
                                    {tUi("解析结果将在此显示")}</span>
                            )}
                        </div>
                    </div>
                )}
                <div ref={modelSelectRef} className="relative">
                    <label className={`block text-xs font-medium mb-1 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                        {tUi("解析用模型")}</label>
                    <button
                        type="button"
                        onClick={() => !isGenerating && setModelSelectOpen((v) => !v)}
                        disabled={isGenerating}
                        className={`w-full px-3 py-2 rounded-lg text-sm outline-none flex items-center justify-between gap-2 ${
                            isDark
                                ? 'bg-transparent text-zinc-200 border-0 focus:ring-2 focus:ring-zinc-400/60 focus:ring-inset'
                                : 'bg-white border border-zinc-300 text-zinc-900 focus:border-blue-400 focus:ring-1 focus:ring-blue-400/30'
                        }`}
                    >
                        <span className="truncate">
                            {chatConfigs.length === 0
                                ? tUi("请先在设置中添加对话模型")
                                : (currentConfig && (currentConfig.provider || currentConfig.modelName || currentConfig.id)) || modelId}
                        </span>
                        <ChevronDown size={16} className={`shrink-0 transition-transform ${modelSelectOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {modelSelectOpen && dropdownPosition && chatConfigs.length > 0 &&
                        createPortal(
                            <ul
                                ref={dropdownListRef}
                                role="listbox"
                                style={{
                                    position: 'fixed',
                                    ...(dropdownPosition.top != null
                                        ? { top: dropdownPosition.top }
                                        : { bottom: dropdownPosition!.bottom }),
                                    left: dropdownPosition.left,
                                    width: dropdownPosition.width,
                                    maxHeight: dropdownPosition.maxHeight,
                                }}
                                className={`py-1 rounded-lg shadow-xl overflow-y-auto minimal-scrollbar z-[101] ${
                                    isDark ? 'bg-black border border-zinc-800' : 'bg-white border border-zinc-200'
                                }`}
                            >
                                {chatConfigs.map((c) => (
                                    <li key={c.id}>
                                        <button
                                            type="button"
                                            role="option"
                                            {...(c.id === modelId ? { [DROPDOWN_OPTION_SELECTED_ATTR]: 'true' as const } : {})}
                                            onClick={() => {
                                                setModelId(c.id);
                                                setModelSelectOpen(false);
                                            }}
                                            className={`w-full px-3 py-2 text-left text-sm ${
                                                c.id === modelId
                                                    ? isDark
                                                        ? 'bg-black text-white'
                                                        : 'bg-blue-50 text-blue-700'
                                                    : isDark
                                                        ? 'text-zinc-200 hover:bg-black'
                                                        : 'text-zinc-800 hover:bg-zinc-100'
                                            }`}
                                        >
                                            {c.provider || c.modelName || c.id}
                                        </button>
                                    </li>
                                ))}
                            </ul>,
                            document.body
                        )}
                </div>
                <div className="flex justify-end gap-2 pt-2">
                    <button
                        type="button"
                        onClick={onClose}
                        className={`px-4 py-2 rounded-lg text-sm ${
                            isDark
                                ? 'text-zinc-400 hover:bg-zinc-800'
                                : 'text-zinc-600 hover:bg-zinc-100'
                        }`}
                        disabled={isGenerating}
                    >
                        {tUi("取消")}</button>
                    <button
                        type="button"
                        onClick={handleGenerate}
                        disabled={isGenerating || chatConfigs.length === 0}
                        className={`px-4 py-2 rounded-lg text-sm disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 ${
                            isDark
                                ? 'text-zinc-300 hover:text-white hover:bg-zinc-800/80'
                                : 'bg-blue-600 text-white hover:bg-blue-700'
                        }`}
                    >
                        {isGenerating ? (
                            <>
                                <Loader2 size={16} className="animate-spin shrink-0" />
                                {tUi("生成中…")}</>
                        ) : (
                            tUi("生成工作流")
                        )}
                    </button>
                </div>
            </div>
        </Modal>
    );
};

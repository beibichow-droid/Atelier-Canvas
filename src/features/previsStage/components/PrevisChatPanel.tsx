import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Clapperboard, Footprints, Loader2, Plus, Square, Users, X } from 'lucide-react';
import type { ApiConfig } from '../../../config/api.types';
import { apiConfigManager } from '../../../config/api.manager';
import { codexEffortOptions, isCodexChatModel, useCodexChatCatalog, withCodexChatModels } from '../../../utils/codexChat';
import { getModelSettings } from '../../../utils/modelSettingsMemory';
import { PLATFORM_GROUP_AUTO, PLATFORM_GROUP_MODEL_KEY, shouldShowGatewayKeyPicker } from '../../../utils/platformGroupTokens';
import { useOpenRouterSendPlatform } from '../../../hooks/usePlatformGroupTokens';
import { getReasoningEffortOptionsForModel, loadChatReasoningEffort, normalizeReasoningEffortForModel, resolveMergedChatModelSelection, saveChatReasoningEffort, supportsReasoningEffortForModel, type ReasoningEffort } from '../../../utils/reasoningEffort';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../../components/UI/ChatModelDropdown';
import { PlatformGroupPicker } from '../../../components/UI/PlatformGroupPicker';
import type { PrevisChatEntry } from '../previsStagePersistence';
import type { PrevisAgentProgress } from '../previsAgentRequest';
import { tUi } from '../../../i18n/uiLanguage';

const STARTERS = [
    { icon: Users, title: '双人对话走位', detail: '两人隔桌对坐，三个机位正反打', prompt: '搭一个咖啡馆角落：两个人隔着一张方桌相对而坐，旁边有窗和盆栽。做三个镜头：先全景交代关系 3 秒，再给左边人物过肩 3 秒，最后给右边人物过肩 3 秒。' },
    { icon: Footprints, title: '跟拍长镜头', detail: '主角穿过街道，镜头一镜到底', prompt: '搭一条街道：两侧有建筑、路灯和树，主角从街道一头走到另一头，大约 8 秒。镜头从主角侧后方跟随，最后绕到正面停住，一镜到底。' },
    { icon: Clapperboard, title: '产品环绕', detail: '展台主体 + 360° 环绕', prompt: '搭一个圆形矮展台，中间放一个由几何体组成的香水瓶，暗色背景，左侧暖光。做一个 10 秒的 360 度环绕镜头。' },
];
const WIDTH_KEY = 'previs-stage-chat-width';
const INPUT_KEY = 'previs-stage-composer-height';
const WIDTH_RANGE = [320, 720] as const;
const INPUT_RANGE = [56, 360] as const;
const clamp = (value: number, [min, max]: readonly [number, number]) => Math.min(max, Math.max(min, value));
const readSize = (key: string, fallback: number, range: readonly [number, number]) => {
    const value = Number(window.localStorage.getItem(key));
    return Number.isFinite(value) && value > 0 ? clamp(value, range) : fallback;
};

/** 拖动手柄：按下后跟随指针改尺寸，松开时写入本地偏好。 */
function useDragSize(key: string, fallback: number, range: readonly [number, number], axis: 'x' | 'y') {
    const [size, setSize] = useState(() => readSize(key, fallback, range));
    const [dragging, setDragging] = useState(false);
    const onPointerDown = (event: React.PointerEvent<HTMLElement>) => {
        if (event.button !== 0) return;
        event.preventDefault();
        const handle = event.currentTarget;
        handle.setPointerCapture(event.pointerId);
        const origin = axis === 'x' ? event.clientX : event.clientY;
        const start = size;
        let latest = start;
        setDragging(true);
        // 手柄在面板左边 / 输入框上边，向左、向上拖都是变大。
        const move = (e: PointerEvent) => { latest = clamp(start + origin - (axis === 'x' ? e.clientX : e.clientY), range); setSize(latest); };
        const up = () => {
            handle.removeEventListener('pointermove', move);
            handle.removeEventListener('pointerup', up);
            handle.removeEventListener('pointercancel', up);
            setDragging(false);
            window.localStorage.setItem(key, String(Math.round(latest)));
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', up);
        handle.addEventListener('pointercancel', up);
    };
    const reset = () => { setSize(fallback); window.localStorage.removeItem(key); };
    return { size, dragging, onPointerDown, reset };
}

const STAGE_LABELS: Record<PrevisAgentProgress['stage'], string> = { connecting: '正在连接模型', thinking: '模型正在思考', generating: '正在编排场景', applying: '正在校验并写入场景' };

interface Props {
    apiConfigs: ApiConfig[];
    chatModel: string;
    globalApiKey: string;
    messages: PrevisChatEntry[];
    busy: boolean;
    progress: PrevisAgentProgress | null;
    onSend: (prompt: string, config: ApiConfig, platformGroup: string) => void;
    onStop: () => void;
    onUndoEntry: (id: string) => void;
    onCheckShots: () => void;
    onNewChat: () => void;
    onClose: () => void;
}

/** 右侧导演助手：用画布已配置的对话模型编排场景，每次回复整批写入并可单独撤回。 */
export function PrevisChatPanel({ apiConfigs, chatModel, globalApiKey: _key, messages, busy, progress, onSend, onStop, onUndoEntry, onCheckShots, onNewChat, onClose }: Props) {
    const models = withCodexChatModels(apiConfigs.filter(c => c.type === 'Chat' && c.enabled !== false));
    const [modelId, setModelId] = useState(() => {
        const current = resolveMergedChatModelSelection(chatModel).id;
        return models.some(m => m.id === current) ? current : models[0]?.id ?? '';
    });
    const [platformGroup, setPlatformGroup] = useState(() => getModelSettings(modelId)?.platformGroup || PLATFORM_GROUP_AUTO);
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [prompt, setPrompt] = useState('');
    const [elapsed, setElapsed] = useState(0);
    const width = useDragSize(WIDTH_KEY, 400, WIDTH_RANGE, 'x');
    const inputHeight = useDragSize(INPUT_KEY, 56, INPUT_RANGE, 'y');
    const scrollRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);
    useOpenRouterSendPlatform();
    const selected = models.find(m => m.id === modelId);
    const showKeyPicker = !!selected && !isCodexChatModel(selected.id) && shouldShowGatewayKeyPicker(selected, apiConfigManager.getGlobalBaseUrl());
    // 思维档位与主对话共用一份设置（发送时由传输层读取），菜单里显示当前模型可选的档位。
    const [effortValue, setEffortValue] = useState<ReasoningEffort>(() => loadChatReasoningEffort());
    const codexSelected = isCodexChatModel(modelId);
    const codexCatalog = useCodexChatCatalog(codexSelected);
    const codexModel = codexCatalog.catalog?.models.find(m => `codex-chat:${m.model}` === modelId);
    const codexOptions = useMemo(() => codexEffortOptions(codexModel), [codexModel]);
    const pickEffort = (next: ReasoningEffort) => { setEffortValue(next); saveChatReasoningEffort(next); };
    useEffect(() => {
        if (codexModel && codexOptions.length && !codexOptions.some(o => o.value === effortValue)) pickEffort(codexModel.defaultReasoningEffort);
    }, [codexModel, codexOptions, effortValue]);
    const effort = selected && (codexSelected || supportsReasoningEffortForModel(selected.id, selected.modelName)) ? {
        value: codexSelected ? effortValue : normalizeReasoningEffortForModel(selected.id, effortValue, selected.modelName),
        options: codexSelected ? codexOptions : getReasoningEffortOptionsForModel(selected.id, selected.modelName),
        onSelect: pickEffort,
        unavailableMessage: codexSelected ? (codexCatalog.loading ? '正在读取 Codex 思考档位…' : codexCatalog.error || '当前 Codex 未提供此模型的思考档位') : undefined,
        onRetry: codexSelected ? codexCatalog.refresh : undefined,
    } : undefined;
    useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight }); }, [messages.length, busy, progress?.stage]);
    useEffect(() => {
        if (!busy) { setElapsed(0); return; }
        const started = Date.now();
        const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
        return () => window.clearInterval(timer);
    }, [busy]);
    const send = (text = prompt) => {
        if (busy || !text.trim() || !selected) return;
        onSend(text.trim(), selected, showKeyPicker ? platformGroup : PLATFORM_GROUP_MODEL_KEY);
        setPrompt('');
    };
    return (
        <aside className="previs-chat" style={{ width: width.size }} data-resizing={width.dragging || inputHeight.dragging || undefined}
            onPointerDown={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()} aria-label={tUi('导演助手')}>
            <div className="previs-chat-resize" role="separator" aria-orientation="vertical" aria-label={tUi('拖动调整对话栏宽度')}
                title={tUi('拖动调整宽度，双击恢复')} data-active={width.dragging || undefined}
                onPointerDown={width.onPointerDown} onDoubleClick={width.reset} />
            <div className="previs-chat-head">
                <h2>{tUi('导演助手')}</h2>
                <button type="button" className="previs-icon-btn" onClick={onNewChat} disabled={busy} title={tUi('新建对话')} aria-label={tUi('新建对话')}><Plus size={16} strokeWidth={1.25} /></button>
                <button type="button" className="previs-icon-btn" onClick={onClose} title={tUi('收起对话')} aria-label={tUi('收起对话')}><X size={16} strokeWidth={1.25} /></button>
            </div>
            <div ref={scrollRef} className="previs-chat-scroll">
                {messages.length === 0 ? (
                    <div className="previs-chat-hello">
                        <h3>{tUi('搭场景，预演镜头')}</h3>
                        <p>{tUi('描述谁在哪里、做什么、镜头怎么看，助手会摆好白模、动线和机位。')}</p>
                        {STARTERS.map(item => (
                            <button key={item.title} type="button" className="previs-chat-card" disabled={!selected} onClick={() => { setPrompt(tUi(item.prompt)); inputRef.current?.focus(); }}>
                                <i><item.icon size={18} strokeWidth={1.25} /></i>
                                <span><b>{tUi(item.title)}</b><small>{tUi(item.detail)}</small></span>
                            </button>
                        ))}
                    </div>
                ) : messages.map(entry => (
                    <div key={entry.id} className="previs-msg" data-role={entry.role}>
                        <div className={entry.error ? 'previs-msg-error' : undefined}>
                            {entry.content}
                            {entry.imageUrl ? <img src={entry.imageUrl} alt={tUi('镜头抽查')} /> : null}
                        </div>
                        {entry.meta ? <div className="previs-msg-meta">{entry.meta}</div> : null}
                        {entry.undoable && !busy ? (
                            <div className="previs-msg-actions">
                                <button type="button" onClick={() => onUndoEntry(entry.id)}>{tUi('撤回这一步')}</button>
                                <button type="button" onClick={onCheckShots}>{tUi('抽查镜头画面')}</button>
                            </div>
                        ) : null}
                    </div>
                ))}
                {busy && progress ? (
                    <div className="previs-chat-status" role="status" aria-live="polite">
                        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <Loader2 size={13} className="animate-spin" />{tUi(STAGE_LABELS[progress.stage])}
                            <span style={{ marginLeft: 'auto' }}>{tUi('{0} 秒', elapsed)}</span>
                        </span>
                        {progress.receivedChars ? <div>{tUi('已接收 {0} 字，完整校验后整批写入', progress.receivedChars.toLocaleString())}</div> : null}
                        {progress.reasoning ? <pre>{progress.reasoning.slice(-1200)}</pre> : null}
                    </div>
                ) : null}
            </div>
            <div className="previs-composer">
                <div className="previs-composer-resize" role="separator" aria-orientation="horizontal" aria-label={tUi('拖动调整输入框高度')}
                    title={tUi('拖动调整高度，双击恢复')} data-active={inputHeight.dragging || undefined}
                    onPointerDown={inputHeight.onPointerDown} onDoubleClick={inputHeight.reset} />
                <textarea ref={inputRef} value={prompt} style={{ height: inputHeight.size }} maxLength={3000} disabled={busy} aria-label={tUi('描述场景或镜头')}
                    placeholder={tUi(selected ? '输入想预演的内容，Enter 发送，Shift+Enter 换行' : '请先在 API 设置里配置对话模型')}
                    onChange={e => setPrompt(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
                <div className="previs-composer-bar">
                    <ChatModelDropdown scopeId="previs-stage" value={modelId} models={models} isDark showChannelBar
                        activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown}
                        onSelect={id => { setModelId(id); setPlatformGroup(getModelSettings(id)?.platformGroup || PLATFORM_GROUP_AUTO); }}
                        disabled={busy} buttonTitle={tUi('选择模型')} buttonVariant="bare" menuPlacement="above" menuMaxHeight={360}
                        menuZIndex={100100} menuClassName="smart-build-model-menu" className="!flex-none !overflow-visible min-w-0 max-w-[55%]" effort={effort} />
                    {showKeyPicker && selected ? <PlatformGroupPicker nodeId="previs-stage" platformGroup={platformGroup}
                        modelName={selected.modelName || selected.id} modelId={selected.id} modelConfigId={selected.id}
                        isDark compact buttonVariant="bare" menuPlacement="above" menuClassName="smart-build-model-menu"
                        className={`max-w-[35%] ${busy ? 'pointer-events-none opacity-50' : ''}`} onGroupChange={setPlatformGroup} /> : null}
                    {busy
                        ? <button type="button" className="previs-send" onClick={onStop} aria-label={tUi('停止')} title={tUi('停止')}><Square size={12} fill="currentColor" strokeWidth={0} /></button>
                        : <button type="button" className="previs-send" disabled={!prompt.trim() || !selected} onClick={() => send()} aria-label={tUi('发送')} title={tUi('发送')}><ArrowUp size={16} /></button>}
                </div>
            </div>
            <div className="previs-chat-foot">{tUi('每次回复整批写入场景，可一键撤回；画面需自行抽查确认')}</div>
        </aside>
    );
}

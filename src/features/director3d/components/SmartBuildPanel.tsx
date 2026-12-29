import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Loader2, X } from 'lucide-react';
import type { ApiConfig } from '../../../config/api.types';
import { isCodexChatModel, withCodexChatModels } from '../../../utils/codexChat';
import { getModelSettings } from '../../../utils/modelSettingsMemory';
import { PLATFORM_GROUP_AUTO, PLATFORM_GROUP_MODEL_KEY, shouldShowGatewayKeyPicker } from '../../../utils/platformGroupTokens';
import { useOpenRouterSendPlatform } from '../../../hooks/usePlatformGroupTokens';
import { resolveMergedChatModelSelection } from '../../../utils/reasoningEffort';
import { apiConfigManager } from '../../../config/api.manager';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../../components/UI/ChatModelDropdown';
import { PlatformGroupPicker } from '../../../components/UI/PlatformGroupPicker';
import { Typewriter } from '../../../app/studioShell/Typewriter';
import type { Director3DPersistedState } from '../director3dPersistence';
import { parseSmartBuildScene, type SmartBuildMode, type SmartBuildStyle } from '../smartBuildScene';
import { requestSmartBuild, type SmartBuildProgress } from '../smartBuildRequest';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';
import { JimengDirectorPanel, type JimengDirectorHandle } from './JimengDirectorPanel';


const examples = [
    { label: '产品展台', prompt: '为画布搭建一个产品镜头预演：圆形矮展台上放一只由简单几何体组成的香水瓶，深灰背景，左侧暖光、右侧冷色轮廓光，无人物。8秒缓慢环绕，完整展示瓶身。' },
    { label: '对话走位', prompt: '搭建双人对话的分镜空间：两人隔着一张桌子相对而坐，侧边留出机位通道，背景只放矮墙和门框。使用全景机位交代人物关系，布景保持简洁。' },
    { label: '悬浮小岛', prompt: '搭建一座悬浮小岛的概念预演，用几何体组合倒锥形岩石和扁平草地，上方放一棵树和一座小型拱门。无人物，12秒从远景推进，随后绕到侧面，保持一镜到底。' },
];
const blockoutExamples = [
    { label: '双发飞机', prompt: '用基础几何体搭一架双发运输机雏形：细长机身、圆锥机鼻、左右宽主翼、两台翼下发动机、水平尾翼和单垂尾，机头朝前。保留约12米机长与16米翼展的比例，灰白色机身，背景简洁，从前侧斜上方看完整轮廓。' },
    { label: '双垂尾战机', prompt: '组合一架双垂尾战机的粗模：尖机鼻、扁长机身、深色座舱、左右后掠主翼、水平尾翼、两片外倾垂尾和两个尾喷口。优先轮廓与左右对称，不做细小零件，不挂武器。12秒从前侧环绕一周，完整展示雏形。' },
    { label: '履带坦克', prompt: '用简单形体搭一辆坦克雏形：低矮宽车体、左右两条深色履带、每侧少量轮子、上方炮塔和向前伸出的长炮管。橄榄绿色，部件连接自然，只表现外轮廓，无内部构造，无人物和复杂背景，从前侧斜上方看完整主体。' },
];
const cameraExamples = [
    { label: '360° 环绕', prompt: '以当前机位为起点，围绕主体顺时针环绕一周，12秒一镜到底，自动生成镜头关键帧。' },
    { label: '一镜到底', prompt: '以当前机位为起点，先推进4秒，再环绕主体8秒，最后拉远4秒，连续一镜到底。' },
    { label: '复制机位与 K 帧', prompt: '复制当前机位及其全部关键帧，保留原机位，命名为镜头副本。' },
];
const suggestions = {
    auto: ['搭一个产品展台，让镜头绕过主体，试试轮廓光…', '摆好两个人的对话位置，留出镜头移动的空间…', '把悬浮小岛搭成粗略布景，再做一段推进镜头…'],
    blockout: ['用简单形体搭一架双发飞机，先看机身与翼展比例…', '搭一架双垂尾战机：尖机鼻、后掠翼、深色座舱…', '组合一辆履带坦克，车体低一些，炮塔轮廓清楚…'],
    camera: ['从当前机位出发，先推进，再绕到主体侧面…', '绕主体一周，用 12 秒看看各个角度的构图…', '复制当前机位和 K 帧，留一版镜头做对比…'],
};
const progressLabels: Record<SmartBuildProgress['stage'], string> = { connecting: '正在连接模型', thinking: '模型正在思考', generating: '正在生成方案', validating: '正在校验场景与关键帧' };

interface Props {
    apiConfigs: ApiConfig[];
    chatModel: string;
    globalApiKey: string;
    scene: Director3DPersistedState;
    onApply: (scene: Director3DPersistedState) => void;
    onClose: () => void;
    onSendImage?: (url: string, name: string) => void | Promise<void>;
    onSendMedia?: (url: string, kind: 'image' | 'video', name: string) => void | Promise<void>;
}

export function SmartBuildPanel({ apiConfigs, chatModel, globalApiKey, scene, onApply, onClose, onSendImage, onSendMedia }: Props) {
    useUiLanguage();
    const models = withCodexChatModels(apiConfigs.filter(c => c.type === 'Chat' && c.enabled !== false));
    const [modelId, setModelId] = useState(() => {
        const current = resolveMergedChatModelSelection(chatModel).id;
        return models.some(m => m.id === current) ? current : models[0]?.id ?? '';
    });
    const [platformGroup, setPlatformGroup] = useState(() => getModelSettings(modelId)?.platformGroup || PLATFORM_GROUP_AUTO);
    const selectedModel = models.find(m => m.id === modelId);
    useOpenRouterSendPlatform();
    const showKeyPicker = !!selectedModel && !isCodexChatModel(selectedModel.id) && shouldShowGatewayKeyPicker(selectedModel, apiConfigManager.getGlobalBaseUrl());
    const [prompt, setPrompt] = useState('');
    const [mode, setMode] = useState<SmartBuildMode>('scene');
    const [style, setStyle] = useState<SmartBuildStyle>('auto');
    const [execution, setExecution] = useState<'local' | 'jimeng'>('local');
    const buildStyle = execution === 'jimeng' ? 'blockout' : style;
    const [cliWorking, setCliWorking] = useState(false);
    const jimengRef = useRef<JimengDirectorHandle>(null);
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [progress, setProgress] = useState<SmartBuildProgress>({ stage: 'connecting' });
    const [elapsed, setElapsed] = useState(0);
    const [idleSeconds, setIdleSeconds] = useState(0);
    const startedAt = useRef(0);
    const updatedAt = useRef(0);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const controller = useRef<AbortController | null>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);
    const stopRef = useRef<HTMLButtonElement>(null);
    const close = () => { controller.current?.abort(); onClose(); };
    useEffect(() => {
        const previous = document.activeElement as HTMLElement | null;
        inputRef.current?.focus();
        return () => { controller.current?.abort(); previous?.focus(); };
    }, []);
    useEffect(() => { if (busy) stopRef.current?.focus(); }, [busy]);
    useEffect(() => {
        if (!busy) return;
        const timer = window.setInterval(() => {
            setElapsed(Math.floor((Date.now() - startedAt.current) / 1000));
            setIdleSeconds(Math.floor((Date.now() - updatedAt.current) / 1000));
        }, 1000);
        return () => window.clearInterval(timer);
    }, [busy]);

    const generate = async () => {
        if (controller.current || !prompt.trim()) return;
        const config = selectedModel;
        if (!config) { setError('请选择已配置的 LLM 模型'); return; }
        if (execution === 'jimeng') {
            try { if (!jimengRef.current) throw new Error('即梦面板尚未准备好'); jimengRef.current.assertReady(mode); }
            catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); return; }
        }
        const request = new AbortController();
        controller.current = request;
        startedAt.current = updatedAt.current = Date.now();
        setElapsed(0); setIdleSeconds(0); setProgress({ stage: 'connecting' }); setActiveDropdown(null);
        setBusy(true); setError('');
        try {
            const content = await requestSmartBuild(config, prompt, globalApiKey, request.signal, {
                mode, style: execution === 'jimeng' ? 'blockout' : style, scene, execution, platformGroup: showKeyPicker ? platformGroup : PLATFORM_GROUP_MODEL_KEY,
                onProgress: next => {
                    if (controller.current !== request || request.signal.aborted) return;
                    updatedAt.current = Date.now(); setIdleSeconds(0);
                    setProgress(previous => ({ ...previous, ...next }));
                } });
            if (request.signal.aborted) return;
            const generated = parseSmartBuildScene(content, scene, mode, execution === 'jimeng' ? 'blockout' : style);
            if (execution === 'jimeng') {
                if (!jimengRef.current) throw new Error('即梦面板尚未准备好');
                await jimengRef.current.publish(generated, prompt, request.signal);
                if (!request.signal.aborted) onClose();
            } else {
                onApply(generated);
                onClose();
            }
        } catch (cause) {
            if (!request.signal.aborted) setError(cause instanceof Error ? cause.message : '搭建失败，请重试');
        } finally {
            if (controller.current === request) { controller.current = null; setBusy(false); }
        }
    };

    return <div className="director-smart-build-overlay"
        onPointerDown={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}
        onKeyDown={e => {
            e.stopPropagation();
            if (e.key === 'Escape') { e.preventDefault(); if (activeDropdown) setActiveDropdown(null); else close(); }
            if (e.key === 'Tab') {
                const controls = [...Array.from(panelRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), textarea:not(:disabled), select:not(:disabled), summary') ?? []),
                    ...Array.from(document.querySelectorAll<HTMLElement>('.smart-build-model-menu button:not(:disabled), .jimeng-director-select-menu button:not(:disabled), [data-platform-group-picker-menu] button:not(:disabled)'))];
                const index = controls.indexOf(document.activeElement as HTMLElement);
                e.preventDefault();
                controls[(index + (e.shiftKey ? -1 : 1) + controls.length) % controls.length]?.focus();
            }
        }}>
        <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="smart-build-title"
            className="director-smart-build">
            <div className="director-smart-build-heading">
                <span className="director-smart-build-orb" aria-hidden="true" />
                <h2 id="smart-build-title">{tUi("智能搭建")}</h2>
                <button type="button" onClick={close} aria-label={tUi("关闭智能搭建")} className="director-smart-build-close"><X size={18} /></button>
            </div>
            <p className="director-smart-build-subtitle">{tUi("把创意搭成可编辑的空间、主体和镜头。")}</p>
            <div role="group" aria-label="导演台执行方式" className="mb-3 flex justify-center gap-2">
                {(['local', 'jimeng'] as const).map(value => <button key={value} type="button" aria-pressed={execution === value}
                    onClick={() => { setExecution(value); setError(''); }} disabled={busy || cliWorking} className={`rounded-md px-3 py-1.5 text-xs ${execution === value ? 'bg-white/10 text-zinc-100' : 'text-zinc-500'} disabled:opacity-40`}>
                    {value === 'local' ? '本地导演台' : '即梦 CLI'}</button>)}
            </div>
            <div className="director-smart-build-composer">
                <div className="relative">
                    <textarea ref={inputRef} aria-label={tUi("场景描述")} aria-describedby="smart-build-hint" value={prompt} disabled={busy} maxLength={3000}
                        onChange={e => setPrompt(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) { e.preventDefault(); void generate(); } }}
                        className="director-smart-build-input" />
                    {!prompt && !busy && <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 text-[13px] leading-6 text-zinc-500">
                        <Typewriter key={mode === 'camera' ? mode : buildStyle} text={suggestions[mode === 'camera' ? mode : buildStyle]} />
                    </div>}
                </div>
                <div className="director-smart-build-actions">
                    <ChatModelDropdown scopeId="smart-build" value={modelId} models={models} isDark showChannelBar
                        activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown}
                        onSelect={id => { setModelId(id); setPlatformGroup(getModelSettings(id)?.platformGroup || PLATFORM_GROUP_AUTO); }}
                        disabled={busy} buttonTitle="选择搭建模型" buttonVariant="bare" menuPlacement="above" menuMaxHeight={360}
                        menuZIndex={100100} menuClassName="smart-build-model-menu" className="!flex-none !overflow-visible min-w-0 max-w-[48%]" />
                    {showKeyPicker && selectedModel ? <PlatformGroupPicker nodeId="smart-build" platformGroup={platformGroup}
                        modelName={selectedModel.modelName || selectedModel.id} modelId={selectedModel.id} modelConfigId={selectedModel.id}
                        isDark compact buttonVariant="bare" menuPlacement="above" menuClassName="smart-build-model-menu"
                        className={`max-w-[38%] ${busy ? 'pointer-events-none opacity-50' : ''}`} onGroupChange={setPlatformGroup} /> : null}
                    {busy ? <button ref={stopRef} type="button" onClick={() => { controller.current?.abort(); if (execution === 'local') { controller.current = null; setBusy(false); } }}
                        className="director-smart-build-send is-busy" aria-label={tUi("停止")} title={tUi("停止")}><Loader2 size={16} className="animate-spin" /></button>
                        : <button type="button" disabled={!prompt.trim() || !modelId || cliWorking} onClick={() => void generate()}
                            className="director-smart-build-send" aria-label={mode === 'camera' ? tUi("生成运镜") : buildStyle === 'blockout' ? tUi("生成雏形") : tUi("开始搭建")} title={mode === 'camera' ? tUi("生成运镜") : buildStyle === 'blockout' ? tUi("生成雏形") : tUi("开始搭建")}><ArrowUp size={18} /></button>}
                </div>
            </div>
            <div className="director-smart-build-dock">
                <div role="group" aria-label={tUi("搭建方式")} className="flex flex-wrap gap-1">
                    {(['scene', 'camera'] as const).map(value => <button key={value} type="button" disabled={busy} aria-pressed={mode === value}
                        onClick={() => { setMode(value); setError(''); }}
                        className={`rounded-md px-3 py-1.5 text-xs transition ${mode === value ? 'bg-white/10 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'} disabled:opacity-50`}>
                        {value === 'scene' ? tUi("搭建场景") : tUi("编排镜头")}</button>)}
                </div>
                {mode === 'scene' && execution === 'local' && <div role="group" aria-label={tUi("场景生成方式")} className="flex gap-1">
                    {(['auto', 'blockout'] as const).map(value => <button key={value} type="button" disabled={busy} aria-pressed={style === value}
                        onClick={() => { setStyle(value); setError(''); }}
                        className={`rounded-md px-2 py-1.5 text-[11px] transition ${style === value ? 'bg-white/[0.06] text-zinc-200' : 'text-zinc-500 hover:text-zinc-300'} disabled:opacity-50`}>
                        {value === 'auto' ? tUi("自动布景") : tUi("几何雏形")}</button>)}
                </div>}
            </div>
            {execution === 'jimeng' && <JimengDirectorPanel ref={jimengRef} scene={scene} busy={busy} onWorkingChange={setCliWorking} onApply={onApply} onComplete={onClose} onSendImage={onSendImage} onSendMedia={onSendMedia} />}
            <p id="smart-build-hint" className="director-smart-build-hint">{mode === 'camera' ? tUi("描述镜头如何移动，自动落到时间线。")
                : buildStyle === 'blockout' ? tUi("由模型拆分形体，先搭出轮廓和比例。") : tUi("用素材布置空间，缺少的主体由几何体搭建。")}</p>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
                {(mode === 'camera' ? cameraExamples : buildStyle === 'blockout' ? blockoutExamples : examples).map(example => <button type="button" key={tUi(example.label)} disabled={busy} onClick={() => { setPrompt(example.prompt); inputRef.current?.focus(); }}
                    className="rounded-full border border-white/[0.08] px-3 py-1 text-[11px] text-zinc-400 hover:bg-white/5 disabled:opacity-40">{tUi(example.label)}</button>)}
            </div>
            {error && <p role="alert" className="mt-3 whitespace-pre-wrap text-xs leading-5 text-red-300">{error}</p>}
            {busy && <div role="status" aria-live="polite" className="mt-4 rounded-xl border border-white/[0.08] bg-black/10 p-3">
                <div className="flex items-center justify-between gap-3 text-xs text-zinc-300">
                    <span className="flex items-center gap-2"><Loader2 size={13} className="animate-spin" />{tUi(progressLabels[progress.stage])}</span>
                    <span className="tabular-nums text-zinc-500">{tUi("已用 ")}{elapsed}{tUi(" 秒")}</span>
                </div>
                <p className="mt-2 text-[11px] leading-5 text-zinc-500">{progress.receivedChars
                    ? tUi("已接收 {0} 字 · 完整校验后写入{1}", progress.receivedChars.toLocaleString(), mode === 'camera' ? '机位和关键帧' : '场景')
                    : progress.reasoning ? tUi("正在接收模型思考内容，完成后生成可编辑方案。") : tUi("等待模型返回内容，部分渠道会在思考结束后统一返回。")}
                    {idleSeconds >= 20 && tUi(" 已有 {0} 秒未收到新内容，可继续等待或停止重试。", idleSeconds)}</p>
                {progress.summary && <p className="mt-2 text-xs leading-5 text-zinc-300">{progress.summary}</p>}
                {progress.reasoning && <details open className="mt-2 text-[11px] text-zinc-400">
                    <summary className="cursor-pointer">{tUi("模型返回的思考")}</summary>
                    <pre className="mt-2 max-h-28 overflow-y-auto whitespace-pre-wrap break-words font-sans leading-5">{progress.reasoning.slice(-6000)}</pre>
                </details>}
            </div>}
            <p className="mt-4 text-center text-[10px] leading-4 text-zinc-500">{mode === 'scene'
                ? buildStyle === 'blockout' ? tUi("生成可编辑的几何部件与运镜，替换当前布景，可撤销。") : tUi("生成可编辑场景与运镜，替换当前布景，可撤销。")
                : tUi("新增机位并自动生成或复制 K 帧，保留原有布景，可撤销。")}</p>
        </div>
    </div>;
}

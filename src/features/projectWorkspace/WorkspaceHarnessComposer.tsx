import { ArrowUp, FileText, Image as ImageIcon, Music2, Plus, Square, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { SessionHarnessPresetPopover } from '../../components/panels/SessionHarnessPresetPopover';
import { CREATIVE_DESK_PRESET } from '../../utils/sessionHarness';
import { ChatAgentSkillPicker } from '../../components/panels/ChatAgentSkillPicker';
import { AttachmentChip } from '../../components/panels/AttachmentChip';
import { HarnessSkillPackagePicker } from '../../components/panels/HarnessSkillPackagePicker';
import { appendChatAttachmentFiles, CHAT_FILE_ACCEPT, CHAT_MAX_ATTACHMENTS, type ChatPanelAttachmentFile, type SetChatFilesFn } from '../../components/panels/chatAttachmentFiles';
import { LOCAL_SKILL_AUDIO_EXTS } from '../../utils/localSkillAssetKinds';
import { apiConfigManager } from '../../config';
import { useModelListDisplay } from '../../hooks/useModelListDisplay';
import { saveChatAgentGenPrefs, saveChatAgentVideoPrefs } from '../../utils/chatAgentGenPrefs';
import { isAntigravityModel } from '../../config/antigravityModels';
import { codexEffortOptions, isCodexChatModel, useCodexChatCatalog } from '../../utils/codexChat';
import { getReasoningEffortOptionsForModel, normalizeReasoningEffortForModel, supportsReasoningEffortForModel } from '../../utils/reasoningEffort';
import { currentHarnessImagePrefs, currentHarnessVideoPrefs } from '../../app/studioShell/studioHarnessImages';
import { StudioHarnessImagePrefs } from '../../app/studioShell/StudioHarnessImagePrefs';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { readComposerPending, writeComposerText } from './workspaceComposerMemory';
import { useWorkspaceMediaUrl } from './useWorkspaceMediaUrl';
import type { WorkspaceChatReference } from './workspaceChatReference';
import { WorkspaceAskModeMenu } from './WorkspaceAskModeMenu';
import type { WorkspaceChatSettings } from './workspaceHarnessTypes';
import { workspaceChatModels } from './workspaceHarnessStore';

const HEIGHT_KEY = 'qiaodoumayi_project_workspace_input_height';
const MIN_INPUT = 44;
const WORKSPACE_ATTACHMENT_ACCEPT = `${CHAT_FILE_ACCEPT},${LOCAL_SKILL_AUDIO_EXTS.map(ext => `.${ext}`).join(',')}`;

function readInputHeight(): number {
    try { const value = Number(localStorage.getItem(HEIGHT_KEY)); return Number.isFinite(value) && value >= MIN_INPUT ? value : 0; } catch { return 0; }
}
function saveInputHeight(value: number): void {
    try { if (value) localStorage.setItem(HEIGHT_KEY, String(value)); else localStorage.removeItem(HEIGHT_KEY); } catch { /* 存不下只影响下次打开 */ }
}

function WorkspaceReferenceChip({ reference, rootPath, onRemove, showThumb, hideThumb }: {
    reference: WorkspaceChatReference;
    rootPath: string | null;
    onRemove: (id: string) => void;
    showThumb: (src: string, anchor: HTMLElement) => void;
    hideThumb: () => void;
}) {
    const image = reference.media?.kind === 'image' ? reference.media : undefined;
    const { url } = useWorkspaceMediaUrl(image, rootPath, 'thumb');
    const Icon = reference.kind === '音频' ? Music2 : reference.kind === '图片' ? ImageIcon : FileText;
    return <span className="pw-ref-chip" title={reference.hint}
        onMouseEnter={event => showThumb(url, event.currentTarget)} onMouseLeave={hideThumb}>
        {url ? <img src={url} alt="" /> : <Icon size={12} aria-hidden />}
        <span>{reference.name}</span>
        <button type="button" aria-label={tUi('移除 {0}', reference.name)} onClick={() => { hideThumb(); onRemove(reference.id); }}><X size={11} /></button>
    </span>;
}

/**
 * 输入条。两行：上面是输入框和引用，下面是工具：
 * 左：附件、模型（渠道下拉）、Key、思考强度，执行方式 / 生图 / 生视频 / Skill 只显示图标；右：停止 / 发送（白色）。
 */
export function WorkspaceHarnessComposer({ settings, onSettings, references, onRemoveReference, files, onFiles, busy, isDark, onSend, onCancel, notice, seed, scope, rootPath, draftKey = 'desk' }: {
    settings: WorkspaceChatSettings;
    /** 当前会话范围与工作区目录，技能包的制作文件夹按它们建立。 */
    scope?: string;
    rootPath?: string | null;
    onSettings: (patch: Partial<WorkspaceChatSettings>) => void;
    references: readonly WorkspaceChatReference[];
    onRemoveReference: (id: string) => void;
    files: ChatPanelAttachmentFile[];
    onFiles: SetChatFilesFn;
    busy: boolean;
    isDark: boolean;
    onSend: (text: string) => boolean;
    onCancel: () => void;
    notice?: ReactNode;
    /** 外部预填输入框（右键「作为参考生成」）；id 变化时写入一次。 */
    seed?: { id: number; text: string } | null;
    /** 当前对话。未发送的文字按它保留，切走再回来还在。 */
    draftKey?: string;
}) {
    useUiLanguage();
    const [draft, setDraft] = useState(() => readComposerPending(draftKey).text);
    const textRef = useRef(draft);
    const writeDraft = (text: string) => {
        textRef.current = text;
        writeComposerText(draftKey, text);
        setDraft(text);
    };
    useEffect(() => {
        const stored = readComposerPending(draftKey).text;
        textRef.current = stored;
        setDraft(stored);
        return () => { writeComposerText(draftKey, textRef.current); };
    }, [draftKey]);
    const [active, setActive] = useState<ChatModelDropdownActive>(null);
    const [imagePrefs, setImagePrefs] = useState(currentHarnessImagePrefs);
    const [videoPrefs, setVideoPrefs] = useState(currentHarnessVideoPrefs);
    const input = useRef<HTMLInputElement>(null);
    const composing = useRef(false);
    const form = useRef<HTMLFormElement>(null);
    const [inputHeight, setInputHeight] = useState(readInputHeight);
    const [thumbPop, setThumbPop] = useState<{ src: string; left: number; top: number } | null>(null);
    const showThumb = (src: string | undefined, anchor: HTMLElement) => {
        if (!src) return;
        const rect = anchor.getBoundingClientRect();
        setThumbPop({ src, left: rect.left, top: Math.max(8, rect.top - 168) });
    };
    useEffect(() => {
        if (!seed) return;
        writeDraft(seed.text);
        requestAnimationFrame(() => {
            const textarea = form.current?.querySelector('textarea');
            textarea?.focus();
            textarea?.setSelectionRange(seed.text.length, seed.text.length);
        });
    }, [seed]);
    const { isModelHiddenInList } = useModelListDisplay();
    const models = useMemo(() => workspaceChatModels(settings.modelId).filter(model => model.id === settings.modelId || !isModelHiddenInList(model.id)), [settings.modelId, isModelHiddenInList]);
    const selected = models.find(model => model.id === settings.modelId);
    const codex = isCodexChatModel(settings.modelId);
    const codexCatalog = useCodexChatCatalog(codex);
    const codexOptions = useMemo(() => codexEffortOptions(codexCatalog.catalog?.models.find(item => `codex-chat:${item.model}` === settings.modelId)), [codexCatalog.catalog, settings.modelId]);
    const showEffort = codex || supportsReasoningEffortForModel(settings.modelId, selected?.modelName);
    const canSend = !busy && (!!draft.trim() || files.length > 0 || references.length > 0);

    const submit = () => {
        if (!canSend) return;
        if (onSend(draft.trim())) writeDraft('');
    };
    const addFiles = (picked: File[]) => {
        if (!picked.length) return;
        void appendChatAttachmentFiles(picked, files.length, onFiles, { warnUnsupported: true, allowAudio: true });
    };

    // 拖动输入条上沿调高度：往上拉变高，最高不超过对话栏的 70%。双击恢复自动高度。
    const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        const textarea = form.current?.querySelector('textarea');
        const column = form.current?.parentElement;
        if (!textarea || !column) return;
        event.preventDefault();
        const handle = event.currentTarget;
        handle.setPointerCapture(event.pointerId);
        const startY = event.clientY, startHeight = textarea.getBoundingClientRect().height;
        const max = Math.max(MIN_INPUT, column.clientHeight * 0.7 - 80);
        let next = startHeight;
        const move = (e: PointerEvent) => {
            next = Math.round(Math.min(max, Math.max(MIN_INPUT, startHeight + startY - e.clientY)));
            textarea.style.height = `${next}px`;
        };
        const end = () => {
            handle.removeEventListener('pointermove', move);
            handle.removeEventListener('pointerup', end);
            handle.removeEventListener('pointercancel', end);
            setInputHeight(next);
            saveInputHeight(next);
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', end);
        handle.addEventListener('pointercancel', end);
    };

    return (
        <form ref={form} className={`pw-harness-composer${inputHeight ? ' is-sized' : ''}`} onSubmit={event => { event.preventDefault(); submit(); }}
            onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); }}
            onDrop={event => { if (!event.dataTransfer.files.length) return; event.preventDefault(); addFiles(Array.from(event.dataTransfer.files)); }}>
            <div className="pw-harness-composer__grip" role="separator" aria-orientation="horizontal" aria-label={tUi('拖动调整输入框高度，双击恢复')}
                onPointerDown={startResize} onDoubleClick={() => { setInputHeight(0); saveInputHeight(0); }} />
            {notice}
            {references.length || files.length ? (
                <div className="pw-harness-composer__refs" aria-label={tUi('已附加')}>
                    {references.map(reference => <WorkspaceReferenceChip key={reference.id} reference={reference} rootPath={rootPath ?? null}
                        onRemove={onRemoveReference} showThumb={showThumb} hideThumb={() => setThumbPop(null)} />)}
                    {files.map((file, index) => (
                        <span key={`${file.name}-${index}`} className="pw-ref-attach" onMouseEnter={event => showThumb(file.isImage ? file.preview || file.url : undefined, event.currentTarget)} onMouseLeave={() => setThumbPop(null)}>
                            <AttachmentChip name={file.displayName || file.name} src={file.isImage ? file.preview || file.url : undefined}
                                progress={file._pendingToken ? (file._uploadProgress ?? undefined) : undefined}
                                status={file._pendingToken ? 'uploading' : 'ready'}
                                onRemove={() => { setThumbPop(null); onFiles(current => current.filter((_, i) => i !== index)); }} />
                        </span>
                    ))}
                </div>
            ) : null}
            {thumbPop ? createPortal(<span className="pw-ref-pop" style={{ left: thumbPop.left, top: thumbPop.top }}><img src={thumbPop.src} alt="" /></span>, document.body) : null}
            <textarea value={draft} rows={2} aria-label={tUi('对话输入')} style={inputHeight ? { height: inputHeight } : undefined}
                placeholder={busy ? tUi('正在执行…') : tUi('描述要修改或生成的内容，可先从左侧引用文件')}
                onChange={event => writeDraft(event.target.value)}
                onCompositionStart={() => { composing.current = true; }}
                onCompositionEnd={() => { composing.current = false; }}
                onPaste={event => { const pasted = Array.from(event.clipboardData.files); if (pasted.length) { event.preventDefault(); addFiles(pasted); } }}
                onKeyDown={event => {
                    if (event.key === 'Enter' && !event.shiftKey && !composing.current && !event.nativeEvent.isComposing) { event.preventDefault(); submit(); }
                }} />
            <div className="pw-harness-composer__bar">
                <div className="pw-harness-composer__tools">
                    <button type="button" className="harness-composer-action is-icon" aria-label={tUi('添加附件（最多 {0} 个）', CHAT_MAX_ATTACHMENTS)} disabled={busy} onClick={() => input.current?.click()}>
                        <Plus size={15} />
                    </button>
                    <input ref={input} type="file" accept={WORKSPACE_ATTACHMENT_ACCEPT} multiple hidden onChange={event => { const picked = Array.from(event.target.files || []); event.target.value = ''; addFiles(picked); }} />
                    <ChatModelDropdown scopeId="project-workspace" dropdownType="project-workspace-model" value={settings.modelId} models={models}
                        isDark={isDark} activeDropdown={active} setActiveDropdown={setActive} onSelect={modelId => onSettings({ modelId })}
                        isModelHiddenInList={isModelHiddenInList} variant="harness" menuPlacement="auto" menuMaxHeight={360} showChannelBar
                        buttonVariant="bare" disabled={busy} className="pw-model-picker !flex-none"
                        effort={showEffort ? {
                            value: codex ? settings.effort : normalizeReasoningEffortForModel(settings.modelId, settings.effort, selected?.modelName),
                            options: codex ? codexOptions : getReasoningEffortOptionsForModel(settings.modelId, selected?.modelName),
                            onSelect: effort => onSettings({ effort }),
                            unavailableMessage: codex ? (codexCatalog.loading ? '正在读取 Codex 思考档位…' : codexCatalog.error || '当前 Codex 未提供此模型的思考档位，请检测 Chat 连接') : undefined,
                            onRetry: codex ? codexCatalog.refresh : undefined,
                        } : undefined} />
                    {selected && !codex && !isAntigravityModel(settings.modelId) ? (
                        <PlatformGroupPicker nodeId="project-workspace" platformGroup={settings.platformGroup || ''} modelName={selected.modelName}
                            modelId={settings.modelId} modelConfigId={settings.modelId} isDark={isDark} onGroupChange={platformGroup => onSettings({ platformGroup })}
                            compact truncateHead3 truncateHeadLen={5} buttonVariant="bare" persistModelSettings={false} menuPlacement="above"
                            disabled={busy} className="pw-key-picker" menuClassName="studio-content-menu" />
                    ) : null}
                    <span className="pw-icon-tools">
                    <SessionHarnessPresetPopover disabled={busy} value={settings.preset || CREATIVE_DESK_PRESET} onChange={preset => onSettings({ preset })} iconOnly isDark={isDark} />
                    <WorkspaceAskModeMenu value={settings.askMode} onChange={askMode => onSettings({ askMode })} isDark={isDark} disabled={busy} />
                    <StudioHarnessImagePrefs prefs={imagePrefs} onChange={next => { setImagePrefs(next); saveChatAgentGenPrefs(next); }}
                        imageConfigs={apiConfigManager.getConfigsByType('Image')} isDark={isDark} />
                    <StudioHarnessImagePrefs prefs={videoPrefs} onChange={next => { setVideoPrefs(next); saveChatAgentVideoPrefs(next); }}
                        imageConfigs={[]} videoConfigs={apiConfigManager.getConfigsByType('Video')} isDark={isDark} />
                    <ChatAgentSkillPicker variant="harness" isDark={isDark} value={settings.canvasSkillId} menuPlacement="auto" disabled={busy}
                        onChange={id => onSettings({ canvasSkillId: id || undefined, ...(id ? { skillPackageId: undefined } : {}) })} title={tUi('选择本次对话使用的 Skill')} />
                    <HarnessSkillPackagePicker value={settings.skillPackageId} scope={scope} rootPath={rootPath} isDark={isDark} disabled={busy}
                        onChange={id => onSettings({ skillPackageId: id || undefined, ...(id ? { canvasSkillId: undefined } : {}) })} />
                    </span>
                </div>
                {busy ? (
                    <button type="button" className="pw-send-white is-stop" aria-label={tUi('停止')} onClick={onCancel}><Square size={11} fill="currentColor" /></button>
                ) : (
                    <button type="submit" className="pw-send-white" aria-label={tUi('发送 (Enter)')} disabled={!canSend}><ArrowUp size={15} /></button>
                )}
            </div>
        </form>
    );
}

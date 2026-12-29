import { StudioBotRoleEditor } from './StudioBotRoleEditor';
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, ArrowUp, AtSign, BookOpen, ChevronDown, ChevronRight, Clock3, Copy, FileText, FolderOpen, LoaderCircle, Maximize2, MessagesSquare, Minimize2, PanelRight, Pencil, Plus, Search, Settings2, Sparkles, Square, Users, X } from 'lucide-react';
import { ChatLocalSkillFilesDrawer, collectLocalSkillSessionRelPaths } from '../../components/panels/ChatLocalSkillFilesDrawer';
import { renderStudioMarkdown } from '../../utils/studioMarkdown';
import { StudioDocumentPreview } from './StudioDocumentPreview';
import type { StudioHomeLocalSkillMessage } from './studioHomeLocalSkillMessages';
import { GitHubSourceLink } from '../../components/UI/GitHubSourceLink';
import { appendChatAttachmentFiles, type ChatPanelAttachmentFile } from '../../components/panels/chatAttachmentFiles';
import { useChatAssetAtMention } from '../../hooks/useChatAssetAtMention';
import { GenPromptAtMentionDropdown } from '../../components/nodes/genImageVideo/GenPromptAtMentionDropdown';
import { listCanvasLibrarySkills, listWorkspaceSkills, loadCanvasLibrarySkill, loadWorkspaceSkill } from '../../utils/localSkillInstructions';
import { listSharedHarnessSkills, loadSharedHarnessSkill } from '../../utils/harnessSkillImport';
import { pickLocalSkillDirectory, resolveLocalSkillClickTarget, revealLocalSkillPath } from '../../utils/localSkillWorkspace';
import { copyTextToClipboard } from '../../utils/copyTextToClipboard';
import { toastError } from '../../utils/toastStore';
import { LOCAL_SKILL_PERMISSION_OPTIONS } from '../../utils/localSkillPermission';
import { StudioHarnessSkills } from './StudioHarnessSkills';
import { useStudioContentTheme } from './studioContentTheme';
import { botRunScope, resumeBotTask, sendBotTask, stopBotTask } from './studioBotRuntime';
import { HARNESS_BROWSER_OPEN } from '../workspaceBrowser/workspaceBrowserAgent';
import { botKind, botTaskChatId, directBotChatId, botIsRunning, botIsWorking, botAttachmentSnapshot, primaryStudioBotId, openBotConversation, recentBotConversations, botConversationTitle, selectBotConversation, configureBotConversation, configureStudioBot, getStudioBots, loadStudioBots, registerStudioBotWorkspace, updateStudioBots, useStudioBots, type BotProfile, type BotConversation } from './studioBots';
import { BotAvatar, BotAvatarPicker, DEFAULT_BOT_LOOK } from './StudioBotAvatar';
import { BOT_KIND_LABELS, CreateBotForm } from './StudioBotForms';
import { StudioBotWorkspacePicker } from './StudioBotWorkspacePicker';
import { StudioBotSelect } from './StudioBotSelect';
import { StudioBotGroupPanel, StudioBotRecipients } from './StudioBotGroups';
import { activeBotMention, StudioBotMentionInput } from './StudioBotMentionInput';
import { getCursorOffsetInGenPromptEditable, setCursorToOffsetInEditable } from '../../utils/promptEditableCursor';
import { extractGenNodePromptFromContentEditable } from '../../utils/genNodePromptContentEditable';
import { StudioBotChatPicker } from './StudioBotConversations';
import { StudioBotComposerMenu } from './StudioBotComposerMenu';
import { StudioBotSchedulesPage } from './StudioBotSchedulesPage';
import { BotTranscript, BotUserMessage, BOT_STATUS } from './StudioBotTranscript';
import { BotDetailsSections } from './StudioBotDetails';
import { StudioBotIdentityEditor } from './StudioBotIdentityEditor';
import { StudioBotAttachments, appendBotMaterial, appendBotMaterialDrop } from './StudioBotAttachments';
import { StudioBotConversationMenu } from './StudioBotConversationMenu';
import { StudioBotMemoryDialog } from './StudioBotMemoryDialog';
import { StudioBotModelControls } from './StudioBotModelControls';
import { StudioBotTools, type BotToolRequest } from './StudioBotTools';
import { StudioBotDivider } from './StudioBotDivider';
import { StudioBotComposerResize } from './StudioBotComposerResize';
import { StudioBotGenerationModels, StudioBotMediaSettings } from './StudioBotGenerationModels';
import { StudioBotQuestions } from './StudioBotQuestions';
import { BOT_MEDIA_FILE, formatBotArtifactName, type BotResource } from './studioBotPresentation';
import './studioBots.css';
import '../../features/inspiration/inspiration.css';

const running = botIsRunning;
const report = (error: unknown) => toastError(error instanceof Error ? error.message : String(error));

type ReadableSkill = { path: string; name: string; description: string };

function skillDocument(content: string) {
    const body = content.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '').trim();
    return body || content.trim();
}

/** Strip leaked YAML frontmatter and markdown heading noise from skill list summaries. */
function cleanSkillSummary(raw: string): string {
    const text = String(raw || '').trim();
    if (!text) return '暂无简介';
    const descMatch = text.match(/description:\s*(?:\|[+-]?\s*|>[+-]?\s*)?['"]?(.+?)(?:\s+[a-z_]+:|\s*---|$)/i);
    const base = /^---/.test(text) && descMatch ? descMatch[1] : text.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '');
    return base
        .replace(/[#*_`>]+/g, ' ')
        .replace(/^[\s|'-]+|[\s'"]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim() || '暂无简介';
}

function isDocumentFocusResource(resource: BotResource): boolean {
    if (resource.kind === 'attachment' && resource.file) return true;
    return resource.kind === 'files' && !!resource.path && resource.path !== '.' && !BOT_MEDIA_FILE.test(resource.path);
}

function BotDocumentFocusOverlay({ request, fallbackRoot, messages, isDark, onClose, onSplit }: {
    request: BotToolRequest;
    fallbackRoot: string;
    messages: StudioHomeLocalSkillMessage[];
    isDark: boolean;
    onClose: () => void;
    onSplit: () => void;
}) {
    const rootPath = request.rootPath || fallbackRoot;
    const label = request.kind === 'attachment' && request.file ? request.file.name : formatBotArtifactName(request.path || '文档');
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) {
                event.preventDefault();
                event.stopPropagation();
                onClose();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);
    const splitButton = <button type="button" className="studio-bot-doc-focus-split" onClick={onSplit}><PanelRight size={13} />分栏查看</button>;
    return <div className="studio-bot-doc-focus" role="dialog" aria-modal="false" aria-label={`${label} 文档预览`}>
        <div className="studio-bot-doc-focus-body">
            {request.kind === 'attachment' && resourceFile(request)
                ? <StudioDocumentPreview key={request.token} file={request.file!} headerExtra={splitButton} onClose={onClose} />
                : <ChatLocalSkillFilesDrawer key={`${rootPath}:${request.path}`} coding inline focusMode rootPath={rootPath} rightOffset={0} isDark={isDark}
                    request={{ relPath: request.path || '.', token: request.token }}
                    sessionRelPaths={collectLocalSkillSessionRelPaths(messages)}
                    renderMarkdown={renderStudioMarkdown} headerExtra={splitButton} onClose={onClose}
                    onRevealInExplorer={rel => { void revealLocalSkillPath(resolveLocalSkillClickTarget(rootPath, rel)).catch(report); }} />}
        </div>
    </div>;
}

const resourceFile = (request: BotToolRequest) => !!request.file;

function SkillReader({ skill, rootPath, onClose }: { skill: ReadableSkill; rootPath?: string; onClose: () => void }) {
    const { vars } = useStudioContentTheme();
    const dialog = useRef<HTMLDialogElement>(null);
    const expand = useRef<HTMLButtonElement>(null);
    const [loaded, setLoaded] = useState<{ content: string; error: string } | null>(null);
    const [expanded, setExpanded] = useState(false);
    const [notice, setNotice] = useState('');
    useEffect(() => { dialog.current?.showModal(); }, []);
    useEffect(() => {
        let cancelled = false;
        const load = skill.path.startsWith('canvas:') ? loadCanvasLibrarySkill(skill.path)
            : skill.path.startsWith('shared:') ? loadSharedHarnessSkill(skill.path)
                : rootPath ? loadWorkspaceSkill(rootPath, skill.path) : Promise.reject(new Error('当前没有工作区，无法读取这个技能'));
        void load.then(file => { if (!cancelled) setLoaded({ content: skillDocument(file.content), error: '' }); }).catch(error => { if (!cancelled) setLoaded({ content: '', error: error instanceof Error ? error.message : String(error) }); });
        return () => { cancelled = true; };
    }, [skill.path, rootPath]);
    const close = () => { if (expanded) { setExpanded(false); expand.current?.focus(); } else onClose(); };
    return createPortal(<dialog ref={dialog} style={vars as React.CSSProperties} className={`studio-bot-skill-reader inspiration-dialog${expanded ? ' is-prompt-expanded' : ''}`} aria-label={`${skill.name} 技能正文`} onCancel={event => { event.preventDefault(); close(); }} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
        <header><strong>{skill.name}</strong><span>{skill.description}</span><button type="button" aria-label="关闭技能阅读" onClick={onClose}><X size={18} /></button></header>
        <div className="inspiration-detail studio-bot-skill-reader-body">
            <section className="inspiration-prompt-panel" aria-label="完整提示词">
                <div className="inspiration-prompt-heading">
                    <div><FileText size={14} /><strong>完整提示词</strong>{expanded && <span title={skill.name}>{skill.name}</span>}</div>
                    <div>
                        <button type="button" disabled={!loaded?.content} onClick={event => { const text = loaded?.content; if (!text) return; void copyTextToClipboard(text, event.currentTarget.closest('dialog') || undefined).then(() => setNotice('提示词已复制')).catch(() => setNotice('复制失败，请选中下方提示词复制')); }}><Copy size={14} />复制</button>
                        <button ref={expand} type="button" aria-label={expanded ? '收起提示词' : '展开提示词'} title={expanded ? '收起提示词（Esc）' : '展开提示词'} aria-expanded={expanded} aria-controls="studio-skill-prompt" onClick={() => setExpanded(value => !value)}>{expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
                    </div>
                </div>
                {loaded?.error ? <p role="alert">{loaded.error}</p> : <pre id="studio-skill-prompt" tabIndex={0}>{loaded ? loaded.content || '这个技能还没有正文。' : '正在读取技能…'}</pre>}
                {notice && <p className="inspiration-detail-notice" role="status">{notice}</p>}
            </section>
        </div>
    </dialog>, document.body);
}

function SkillManager({ rootPath, busy, onClose }: { rootPath?: string; busy?: boolean; onClose: () => void }) {
    const { vars } = useStudioContentTheme();
    const dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => { dialog.current?.showModal(); }, []);
    return createPortal(<dialog ref={dialog} style={vars as React.CSSProperties} className="studio-bot-skill-manager-dialog studio-harness-settings" aria-label="管理技能" onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
        <header><strong>管理技能</strong><button type="button" aria-label="关闭技能管理" onClick={onClose}><X size={18} /></button></header>
        <div className="studio-bot-skill-manager-body"><StudioHarnessSkills rootPath={rootPath} busy={busy} /></div>
    </dialog>, document.body);
}

function BotSettings({ bot, busy, initialSection = 'details', onClose, onSchedule, onPreview, onOpenIdentity }: { bot: BotProfile; busy: boolean; initialSection?: 'details' | 'settings' | 'skills'; onClose: () => void; onSchedule: () => void; onPreview: (root: string, path: string) => void; onOpenIdentity: () => void }) {
    const state = useStudioBots();
    const [section, setSection] = useState<'details' | 'activity' | 'identity' | 'settings' | 'agents' | 'skills'>(initialSection);
    const [memoryOpen, setMemoryOpen] = useState(false);
    const [skills, setSkills] = useState<Array<{ path: string; name: string; description: string }>>([]);
    const [query, setQuery] = useState('');
    const [onlyBound, setOnlyBound] = useState(false);
    const [manage, setManage] = useState(false);
    const [reading, setReading] = useState<ReadableSkill | null>(null);
    const [skillsExpanded, setSkillsExpanded] = useState(false);
    const skillsExpand = useRef<HTMLButtonElement>(null);
    const skillsExpandedRef = useRef(skillsExpanded); skillsExpandedRef.current = skillsExpanded;
    const [revision, setRevision] = useState(0);
    const [loadError, setLoadError] = useState('');
    const [name, setName] = useState(bot.name), [showLook, setShowLook] = useState(false);
    useEffect(() => setName(bot.name), [bot.name]);
    const panel = useRef<HTMLElement>(null);
    useEffect(() => {
        const previous = document.activeElement as HTMLElement;
        panel.current?.focus({ preventScroll: true });
        const key = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('[data-bot-resizing], [data-bot-media-prefs], [data-platform-group-picker-menu]') && !document.querySelector('.studio-bot-memory-dialog[open], .node-dropdown-menu, [data-bot-workspace-menu], [data-asset-at-mention-dropdown], .sketch-lightbox-overlay, dialog[open]')) { if (skillsExpandedRef.current) { setSkillsExpanded(false); skillsExpand.current?.focus(); } else onClose(); } };
        document.addEventListener('keydown', key);
        return () => { document.removeEventListener('keydown', key); if (previous?.isConnected) previous.focus({ preventScroll: true }); };
    }, [onClose]);
    useEffect(() => { if (section !== 'skills') setSkillsExpanded(false); }, [section]);
    useEffect(() => {
        let cancelled = false;
        void Promise.allSettled([listCanvasLibrarySkills(), listSharedHarnessSkills(), state.rootPath ? listWorkspaceSkills(state.rootPath) : Promise.resolve([])]).then(results => {
            if (cancelled) return;
            setSkills(results.flatMap(result => result.status === 'fulfilled' ? result.value.filter(skill => !('enabled' in skill) || skill.enabled) : []));
            const missing = results.flatMap((result, index) => result.status === 'rejected' ? [['画布', '共享', '工作区'][index]] : []);
            setLoadError(missing.length ? `${missing.join('、')}技能暂时无法读取` : '');
        });
        return () => { cancelled = true; };
    }, [state.rootPath, revision]);
    const change = (patch: Parameters<typeof configureStudioBot>[1]) => { try { configureStudioBot(bot.id, patch); } catch (error) { report(error); } };
    const isWorking = state.tasks.some(task => botIsWorking(task.status) && task.runs.some(run => run.botId === bot.id && botIsWorking(run.status)));
    const isTopTab = section === 'details' || section === 'activity' || section === 'identity';
    return <aside ref={panel} tabIndex={-1} className={`studio-bot-settings${section === 'skills' && skillsExpanded ? ' is-skills-expanded' : ''}`} role="complementary" aria-label={`${bot.name}详情`}>
        <header>{isTopTab ? <span /> : <button type="button" className="studio-bot-icon-button" aria-label="返回 Bot 详情" onClick={() => setSection('details')}><ArrowLeft size={17} /></button>}<span>{({ details: '', activity: '', identity: '', settings: '编辑资料', agents: '协作与分工', skills: '技能库' })[section]}</span><div><button type="button" className="studio-bot-icon-button" aria-label="关闭 Bot 详情" onClick={onClose}><X size={17} /></button></div></header>
        <div className={`studio-bot-settings-scroll${section === 'skills' ? ' is-skills' : ''}`}>
            {section !== 'skills' && <div className="studio-bot-settings-avatar"><div className="studio-bot-avatar-wrap"><BotAvatar look={bot.avatar} size={78} chief={botKind(bot) === 'chief'} active={isWorking} />{isTopTab && <button type="button" className="studio-bot-avatar-edit" aria-label="编辑 Bot 设置" title="编辑头像与资料" onClick={() => setSection('settings')}><Pencil size={13} /></button>}</div><strong>{bot.name}</strong><span className={`studio-bot-live-status${isWorking ? ' is-working' : ''}`}><i aria-hidden="true" />{isWorking ? '工作中' : '就绪'}{bot.role ? ` · ${bot.role}` : ''}</span>{section === 'settings' && <button type="button" className="studio-bot-text-button" disabled={busy} onClick={() => setShowLook(!showLook)}>{showLook ? '收起形象' : '修改形象'}</button>}</div>}
            {section !== 'settings' && section !== 'skills' && <BotDetailsSections bot={bot} busy={busy} section={section} onSection={value => value === 'memory' ? setMemoryOpen(true) : setSection(value)} onSchedule={onSchedule} onPreview={onPreview} onOpenIdentity={onOpenIdentity} />}
            {section === 'settings' && <fieldset className="studio-bot-settings-form" disabled={busy}>
                {showLook && <BotAvatarPicker value={bot.avatar || DEFAULT_BOT_LOOK} onChange={avatar => change({ avatar })} onError={report} />}
                <div className="studio-bot-group-surface is-config">
                    <div className="studio-bot-config-block"><label className="studio-bot-field-item">名称<input aria-label="名称" value={name} maxLength={40} onChange={event => setName(event.target.value)} onBlur={() => { try { configureStudioBot(bot.id, { name }); } catch (error) { report(error); setName(bot.name); } }} /></label></div>
                    <div className="studio-bot-config-block"><label className="studio-bot-field-item">角色标签<input aria-label="角色标签" value={bot.role} maxLength={60} onChange={event => change({ role: event.target.value })} /></label></div>
                    <div className="studio-bot-config-block"><span className="studio-bot-config-label">工作类型</span><StudioBotSelect label="Bot 工作类型" value={botKind(bot)} onSelect={kind => change({ kind: kind as BotProfile['kind'] })} disabled={busy} options={Object.entries(BOT_KIND_LABELS).map(([value, label]) => ({ value, label }))} /></div>
                    <div className="studio-bot-config-block"><StudioBotRoleEditor bot={{ ...bot, name }} disabled={busy} onChange={instructions => change({ instructions })} /></div>
                </div>
                <div className="studio-bot-group-surface is-config">
                    <div className="studio-bot-config-block"><span className="studio-bot-config-label">对话模型</span><StudioBotModelControls bot={bot} disabled={busy} /></div>
                </div>
                {botKind(bot) !== 'chief' && <details className="studio-bot-settings-fold">
                    <summary><span>生成偏好</span><small>图片 · 视频 · 音乐</small><ChevronDown size={15} /></summary>
                    <div className="studio-bot-settings-fold-body"><StudioBotMediaSettings bot={bot} disabled={busy} onChange={change} /></div>
                </details>}
                <div className="studio-bot-group-surface">
                    <button type="button" className="studio-bot-detail-row" onClick={() => setSection('skills')}><Sparkles size={15} /><span>技能</span><small>{bot.skills.length ? `${bot.skills.length} 个已绑定` : '浏览绑定'}</small><ChevronRight size={14} /></button>
                </div>
            </fieldset>}
            {section === 'skills' && <>
                <div className="studio-bot-skill-toolbar">
                    <div className="studio-bot-skill-search"><Search size={14} /><input placeholder="搜索技能名称或说明" aria-label="搜索已有技能" value={query} onChange={event => setQuery(event.target.value)} /></div>
                    <div className="studio-bot-skill-toolbar-row">
                        <div className="studio-bot-skill-pills"><button type="button" aria-pressed={!onlyBound} onClick={() => setOnlyBound(false)}>全部 {skills.length}</button><button type="button" aria-pressed={onlyBound} onClick={() => setOnlyBound(true)}>已绑定 {bot.skills.length}</button></div>
                        <div className="studio-bot-skill-toolbar-actions"><button ref={skillsExpand} type="button" className="studio-bot-skill-expand" aria-label={skillsExpanded ? '收起技能浏览' : '展开技能浏览'} title={skillsExpanded ? '收起技能浏览（Esc）' : '展开技能浏览'} aria-expanded={skillsExpanded} onClick={() => setSkillsExpanded(value => !value)}>{skillsExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}</button><button type="button" onClick={() => setManage(true)}>管理</button></div>
                    </div>
                </div>
                {loadError && <p className="studio-bot-muted" role="alert">{loadError} <button type="button" className="studio-bot-text-button" onClick={() => setRevision(value => value + 1)}>重试</button></p>}
                <div className="studio-bot-skill-list" tabIndex={0} aria-label="浏览技能列表">{skills.filter(skill => (!onlyBound || bot.skills.some(item => item.path === skill.path)) && `${skill.name} ${skill.description}`.toLowerCase().includes(query.toLowerCase())).map(skill => {
                    const summary = cleanSkillSummary(skill.description);
                    return <div className="studio-bot-skill-row" key={skill.path}><label title={summary}><input type="checkbox" disabled={busy} checked={bot.skills.some(item => item.path === skill.path)} onChange={event => change({ skills: event.target.checked ? [...bot.skills, { path: skill.path, name: skill.name }] : bot.skills.filter(item => item.path !== skill.path) })} /><span><strong>{skill.name}</strong><small>{summary}</small></span></label><button type="button" className="studio-bot-skill-read" aria-label={`阅读 ${skill.name}`} onClick={() => setReading(skill)}><BookOpen size={13} />阅读</button></div>;
                })}</div>
                {!loadError && !skills.length && <p className="studio-bot-muted">还没有可用技能，可在“管理”中导入。未绑定技能时仍能使用基础工具。</p>}
                {bot.skills.filter(skill => !skills.some(item => item.path === skill.path)).map(skill => <button type="button" key={skill.path} className="studio-bot-text-button" onClick={() => change({ skills: bot.skills.filter(item => item.path !== skill.path) })}>{skill.name} · 暂未找到，点击移除绑定</button>)}
            </>}
        </div>
        <footer>{busy ? '任务运行中，完成后可修改配置' : '设置自动保存，下次任务生效'}</footer>
        {memoryOpen && <StudioBotMemoryDialog owner={{ id: bot.id, name: bot.name }} onClose={() => setMemoryOpen(false)} />}
        {reading && <SkillReader skill={reading} rootPath={state.rootPath} onClose={() => setReading(null)} />}
        {manage && <SkillManager rootPath={state.rootPath} busy={busy} onClose={() => { setManage(false); setRevision(value => value + 1); }} />}
    </aside>;
}

export default function StudioBotsPage() {
    const state = useStudioBots();
    const { isDark } = useStudioContentTheme();
    const chat = state.conversations.find(item => item.id === state.selectedChatId) || state.conversations[0];
    const bot = state.profiles.find(profile => profile.id === chat.adminId) || state.profiles.find(profile => chat.memberIds.includes(profile.id)) || state.profiles[0];
    const group = chat.kind === 'group';
    const [view, setView] = useState<'chat' | 'create-bot' | 'create-group' | 'search' | 'new-chat' | 'reference' | 'schedules'>('chat');
    const [groupPanel, setGroupPanel] = useState<'details' | 'settings' | null>(null);
    const closeGroup = useCallback(() => setGroupPanel(null), []);
    const closeForm = useCallback(() => setView('chat'), []);
    const [settingsId, setSettingsId] = useState<string | null>(null);
    const [settingsSection, setSettingsSection] = useState<'details' | 'settings' | 'skills'>('details');
    useEffect(() => { if (!settingsId) setSettingsSection('details'); else setGroupPanel(null); }, [settingsId]);
    const closeSettings = useCallback(() => { setSettingsId(null); setSettingsSection('details'); }, []);
    const settingsBot = state.profiles.find(profile => profile.id === settingsId);
    const [starting, setStarting] = useState(false), [importing, setImporting] = useState(0), submitting = useRef(false);
    const files = state.draftFiles[chat.id] || [];
    const filesPending = importing > 0 || files.some(file => file._pendingToken);
    const referenceIds = state.draftReferences[chat.id] || [];
    const setReferences = (ids: string[]) => updateStudioBots({ draftReferences: { ...getStudioBots().draftReferences, [chat.id]: ids } });
    const setFiles: Dispatch<SetStateAction<ChatPanelAttachmentFile[]>> = value => {
        const current = getStudioBots();
        const previous = (current.draftFiles[chat.id] || []) as ChatPanelAttachmentFile[];
        const next = typeof value === 'function' ? value(previous) : value;
        updateStudioBots({ draftFiles: { ...current.draftFiles, [chat.id]: next.map(botAttachmentSnapshot) } });
    };
    const [toolRequest, setToolRequest] = useState<BotToolRequest | null>(null);
    const [focusDoc, setFocusDoc] = useState<BotToolRequest | null>(null);
    const [identityDocBotId, setIdentityDocBotId] = useState<string | null>(null);
    const identityDocBot = identityDocBotId ? state.profiles.find(profile => profile.id === identityDocBotId) : undefined;
    const upload = useRef<HTMLInputElement>(null), composer = useRef<HTMLDivElement>(null), textarea = useRef<HTMLTextAreaElement>(null), scroll = useRef<HTMLDivElement>(null);
    const stick = useRef(true);
    const scrollRaf = useRef(0);
    useEffect(() => () => { if (scrollRaf.current) cancelAnimationFrame(scrollRaf.current); }, []);
    const tasks = useMemo(() => state.tasks.filter(task => botTaskChatId(task) === chat.id), [state.tasks, chat.id]);
    const focusMessages = useMemo<StudioHomeLocalSkillMessage[]>(() => tasks.flatMap(task => [
        { id: task.id, role: 'user' as const, content: task.prompt, files: task.files, timestamp: task.createdAt },
        ...task.runs.map(run => ({ id: run.id, role: 'assistant' as const, content: run.content, timestamp: run.startedAt, localSkillEdits: run.edits, toolSteps: run.steps, imageGenerations: run.images })),
    ]), [tasks]);
    const [historyPage, setHistoryPage] = useState({ chatId: chat.id, count: 20 });
    const visibleCount = historyPage.chatId === chat.id ? historyPage.count : 20;
    const visibleTasks = tasks.slice(-visibleCount);
    const toolsOpen = toolRequest?.chatId === chat.id && view === 'chat' && !settingsBot && !groupPanel;
    const openResource = useCallback((resource: BotResource, forceSplit = false) => {
        const next: BotToolRequest = { ...resource, chatId: chat.id, token: Date.now() };
        if (!forceSplit && isDocumentFocusResource(resource)) {
            setFocusDoc(next);
            return;
        }
        setFocusDoc(null);
        closeSettings(); closeGroup(); setView('chat');
        setToolRequest(next);
    }, [chat.id, closeSettings, closeGroup]);
    useEffect(() => { setFocusDoc(null); setIdentityDocBotId(null); }, [chat.id]);
    useEffect(() => {
        const showBrowser = (event: Event) => {
            if (getStudioBots().selectedChatId !== chat.id || view !== 'chat' || settingsBot || groupPanel || document.querySelector('dialog[open]')) return;
            const scope = (event as CustomEvent).detail?.scope;
            const found = getStudioBots().tasks.filter(task => botTaskChatId(task) === chat.id).flatMap(task => task.runs.map(run => ({ task, run }))).find(({ task, run }) => botRunScope(task, run) === scope);
            if (found) openResource({ kind: 'browser', runId: found.run.id, rootPath: found.run.rootPath || found.task.rootPath });
        };
        window.addEventListener(HARNESS_BROWSER_OPEN, showBrowser);
        return () => window.removeEventListener(HARNESS_BROWSER_OPEN, showBrowser);
    }, [chat.id, view, settingsBot, groupPanel, openResource]);
    useEffect(() => {
        if (view !== 'chat') return;
        const shortcut = (event: KeyboardEvent) => {
            if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || document.querySelector('dialog[open]')) return;
            const kind = event.key.toLowerCase() === 'p' ? 'files' : event.key.toLowerCase() === 't' ? 'browser' : event.key === '`' ? 'terminal' : null;
            if (kind) { event.preventDefault(); openResource({ kind }); }
        };
        window.addEventListener('keydown', shortcut);
        return () => window.removeEventListener('keydown', shortcut);
    }, [view, openResource]);
    const busy = tasks.some(task => running(task.status)), anyBusy = state.tasks.some(task => running(task.status));
    const draft = state.drafts[chat.id] || '';
    const runningChatIds = useMemo(() => new Set(state.tasks.filter(task => running(task.status)).map(botTaskChatId)), [state.tasks]);
    const [mention, setMention] = useState<{ start: number; end: number; query: string } | null>(null), [mentionIndex, setMentionIndex] = useState(0);
    const [dragActive, setDragActive] = useState(false), dragDepth = useRef(0);
    const mentionBots = state.profiles.filter(profile => chat.memberIds.includes(profile.id) && profile.name.toLocaleLowerCase().includes(mention?.query.toLocaleLowerCase() || ''));
    useEffect(() => { void loadStudioBots(); }, []);
    // 流式输出时每帧都会更新 tasks：合并到下一帧再读写滚动位置，避免同步强制布局
    useEffect(() => {
        if (!stick.current) return;
        const frame = requestAnimationFrame(() => { const el = scroll.current; if (el && stick.current) el.scrollTop = el.scrollHeight; });
        return () => cancelAnimationFrame(frame);
    }, [state.tasks, chat.id]);
    useEffect(() => { setMention(null); }, [chat.id]);
    const setDraft = (text: string) => updateStudioBots({ drafts: { ...getStudioBots().drafts, [chat.id]: text } });
    const importAttachment = async (work: () => Promise<void>) => {
        setImporting(count => count + 1);
        try { await work(); } catch (error) { report(error); } finally { setImporting(count => count - 1); }
    };
    const assetMention = useChatAssetAtMention({ chatInput: draft, onSetChatInput: setDraft, textareaRef: textarea, editorRef: composer,
        onSelectAsset: item => importAttachment(() => appendBotMaterial(item, setFiles)) });
    useEffect(() => { assetMention.closeAssetAtDropdown(); setDragActive(false); dragDepth.current = 0; }, [chat.id]);
    const addFiles = (picked: File[]) => { if (picked.length) void importAttachment(() => appendChatAttachmentFiles(picked, getStudioBots().draftFiles[chat.id]?.length || 0, setFiles)); };
    const isAttachmentDrag = (types: readonly string[]) => types.includes('Files') || types.includes('application/x-material-library-asset');
    const openMaterials = () => {
        const start = mention?.start ?? (composer.current ? getCursorOffsetInGenPromptEditable(composer.current) : draft.length);
        const end = mention?.end ?? start;
        const text = draft.slice(0, start) + '@' + draft.slice(end);
        setMention(null); assetMention.handleChatInputChange(text, start + 1);
        requestAnimationFrame(() => { composer.current?.focus(); if (composer.current) setCursorToOffsetInEditable(composer.current, start + 1); });
    };
    const inspectMention = (text: string, cursor: number) => {
        setMention(group ? activeBotMention(text, cursor, state.profiles.filter(profile => chat.memberIds.includes(profile.id))) : null); setMentionIndex(0);
    };
    const insertMention = (profile: BotProfile) => {
        if (!mention) return;
        const replacement = `@${profile.name} `, text = draft.slice(0, mention.start) + replacement + draft.slice(mention.end);
        const cursor = mention.start + replacement.length;
        if (composer.current) composer.current.dataset.botCursor = String(cursor);
        setDraft(text); setMention(null);
        requestAnimationFrame(() => { composer.current?.focus(); if (composer.current) setCursorToOffsetInEditable(composer.current, cursor); });
    };
    const submit = async () => {
        if (!draft.trim() || submitting.current || busy || filesPending) return;
        submitting.current = true; setStarting(true); setMention(null);
        try { await sendBotTask(bot.id, draft, files, chat.id, { referenceIds }); stick.current = true; }
        catch (error) { report(error); } finally { submitting.current = false; setStarting(false); }
    };
    const openChat = (id: string) => { selectBotConversation(id); setView('chat'); closeSettings(); closeGroup(); stick.current = true; };
    const openBot = (id: string) => { void openBotConversation(id).then(openChat).catch(report); };
    const quoteChat = (id: string) => {
        if (!referenceIds.includes(id) && referenceIds.length >= 4) { report(new Error('一条消息最多引用 4 个对话')); return; }
        setReferences([...new Set([...referenceIds, id])]); setView('chat'); requestAnimationFrame(() => composer.current?.focus());
    };
    const latest = (chatId: string) => state.tasks.filter(task => botTaskChatId(task) === chatId).at(-1);
    const primary = state.profiles.find(profile => profile.id === primaryStudioBotId())!;
    const editChat = (room: BotConversation) => { openChat(room.id); if (room.kind === 'group') setGroupPanel('settings'); else { setSettingsSection('settings'); setSettingsId(room.adminId); } };
    const duplicated = (id: string) => { openBot(id); };
    const working = (id: string) => state.tasks.some(task => botIsWorking(task.status) && task.runs.some(run => run.botId === id && botIsWorking(run.status)));
    const activity = (id: string) => state.tasks.flatMap(task => task.runs).filter(run => run.botId === id && botIsRunning(run.status)).at(-1);
    const snippet = (id: string) => activity(id) ? activity(id)!.status === 'needs_input' ? '等你回复' : activity(id)!.detail || BOT_STATUS[activity(id)!.status] : state.tasks.filter(task => task.runs.some(run => run.botId === id)).at(-1)?.prompt;
    return <section className="studio-bots-page">
        {state.error && <div className="studio-bot-error" role="alert">{state.error}{!state.ready && <button type="button" onClick={() => void loadStudioBots()}>重新读取</button>}</div>}
        <div className={`studio-bots-layout${(settingsBot || groupPanel) && view === 'chat' ? ' has-settings' : toolsOpen ? ' has-tools' : ''}`}>
            <nav className="studio-bot-roster" aria-label="Bot 团队">
                <div className="studio-bot-roster-tools"><span>对话</span><button type="button" className="studio-bot-icon-button" aria-label="搜索 Bot 和群聊" aria-pressed={view === 'search'} onClick={() => setView(view === 'search' ? 'chat' : 'search')}><Search size={16} /></button><button type="button" className="studio-bot-icon-button" aria-label="添加 Bot 或群聊" aria-pressed={view === 'new-chat'} disabled={!state.ready} onClick={() => setView(view === 'new-chat' ? 'chat' : 'new-chat')}><Plus size={18} /></button></div>
                <StudioBotConversationMenu className="studio-bot-primary-entry" chat={state.conversations.find(item => item.kind === 'direct' && item.adminId === primary.id)!} bot={primary} busy={anyBusy} onEdit={() => editChat(state.conversations.find(item => item.kind === 'direct' && item.adminId === primary.id)!)} onDuplicated={duplicated}><button type="button" className={`studio-bot-chief${!group && bot.id === primary.id ? ' is-selected' : ''}`} aria-label={`打开 ${primary.name}`} onClick={() => openBot(primary.id)}><BotAvatar look={primary.avatar} size={62} chief active={working(primary.id)} /><strong>{primary.name}</strong><small>{snippet(primary.id) || primary.role || '总管'}</small></button></StudioBotConversationMenu>
                <div className="studio-bot-chat-list">
                    {recentBotConversations().filter(item => !item.hidden).map(room => {
                        const profile = room.kind === 'direct' ? state.profiles.find(profile => profile.id === room.adminId)! : undefined;
                        return <StudioBotConversationMenu key={room.id} className={`studio-bot-member-section${profile?.id === primary.id ? ' is-chief' : ''}`} chat={room} bot={profile} busy={anyBusy} onEdit={() => editChat(room)} onDuplicated={duplicated}>
                            {profile ? <button type="button" className={`studio-bot-member${room.id === chat.id ? ' is-selected' : ''}`} aria-label={`与 ${profile.name} 对话`} aria-pressed={room.id === chat.id} onClick={() => openBot(profile.id)}><BotAvatar look={profile.avatar} active={working(profile.id)} size={32} /><span><strong>{profile.name}</strong><small>{snippet(profile.id) || profile.role}</small></span></button>
                                : <button type="button" className={`studio-bot-member studio-bot-group-row${room.id === chat.id ? ' is-selected' : ''}`} aria-label={`打开群聊 ${botConversationTitle(room)}`} onClick={() => openChat(room.id)}><span className="studio-bot-group-icon">{state.profiles.filter(profile => room.memberIds.includes(profile.id)).slice(0, 3).map(profile => <BotAvatar key={profile.id} look={profile.avatar} size={22} />)}</span><span><strong>{botConversationTitle(room)}</strong><small>{latest(room.id)?.prompt || `${room.memberIds.length} 位成员`}</small></span>{runningChatIds.has(room.id) && <i className="studio-bot-live-dot" />}</button>}
                        </StudioBotConversationMenu>;
                    })}
                </div><footer className="studio-bot-roster-footer"><GitHubSourceLink repository="Fei2411/DeepSeek-Bot" /></footer>
            </nav>
            <StudioBotDivider side="left" />
            {view === 'schedules' ? <StudioBotSchedulesPage key={chat.id} chat={chat} onClose={closeForm} /> : view === 'search' || view === 'reference' ? <StudioBotChatPicker key={view} mode={view} onClose={closeForm} onOpen={view === 'reference' ? quoteChat : openChat} onCreate={setView} /> : view === 'create-bot' ? <CreateBotForm onClose={closeForm} onCreated={id => { setView('chat'); setSettingsId(id); }} /> : view === 'create-group' || view === 'new-chat' ? <StudioBotRecipients key={view} group={view === 'create-group'} onClose={closeForm} onOpen={openChat} onCreatedBot={id => { openChat(directBotChatId(id)); setSettingsSection('settings'); setSettingsId(id); }} /> : <>
                <main className={`studio-bot-conversation${dragActive ? ' is-file-drag' : ''}`} data-chat-file-drop-zone="studio-bot"
                    onDragEnter={event => { if (isAttachmentDrag(event.dataTransfer.types)) { event.preventDefault(); dragDepth.current++; setDragActive(true); } }}
                    onDragOver={event => { if (isAttachmentDrag(event.dataTransfer.types)) { event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'copy'; } }}
                    onDragLeave={() => { dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDragActive(false); }}
                    onDragEnd={() => { dragDepth.current = 0; setDragActive(false); }}
                    onDrop={event => { event.preventDefault(); event.stopPropagation(); dragDepth.current = 0; setDragActive(false); if (event.dataTransfer.types.includes('application/x-material-library-asset')) { const raw = event.dataTransfer.getData('application/json'); void importAttachment(() => appendBotMaterialDrop(raw, setFiles)); } else addFiles(Array.from(event.dataTransfer.files)); }}>
                    <div className="studio-bot-conversation-topbar">
                        <header className="studio-bot-conversation-header"><button type="button" className="studio-bot-chat-title" aria-label={group ? '群聊详情' : `${bot.name}详情`} aria-expanded={!!settingsBot || !!groupPanel} onClick={() => group ? (closeSettings(), setGroupPanel(groupPanel ? null : 'details')) : setSettingsId(settingsId ? null : bot.id)}>{group ? <Users size={15} /> : <BotAvatar look={bot.avatar} size={23} active={working(bot.id)} />}<strong>{group ? botConversationTitle(chat) : bot.name}</strong>{group && <small>{chat.memberIds.length}</small>}<ArrowRight className="studio-bot-title-arrow" size={13} /></button><div><StudioBotWorkspacePicker rootPath={chat.rootPath || bot.rootPath || state.rootPath} disabled={anyBusy || starting || !state.ready} onSelect={rootPath => group ? configureBotConversation(chat.id, { rootPath }) : configureStudioBot(bot.id, { rootPath })} /><button type="button" className="studio-bot-icon-button" aria-label={toolsOpen ? '关闭 Bot 侧边工具' : '打开 Bot 侧边工具'} title={toolsOpen ? '关闭工具栏' : '文件与预览'} aria-expanded={toolsOpen} onClick={() => toolsOpen ? setToolRequest(null) : openResource({ kind: 'start' })}><PanelRight size={17} /></button><button type="button" className="studio-bot-icon-button" aria-label="管理定时任务" title="定时任务" onClick={() => setView('schedules')}><Clock3 size={16} /></button><button type="button" className="studio-bot-icon-button" aria-label={group ? '群聊详情' : '配置当前 Bot'} title={group ? '群聊详情' : 'Bot 详情与设置'} aria-expanded={!!settingsBot || !!groupPanel} onClick={() => group ? (closeSettings(), setGroupPanel(groupPanel ? null : 'details')) : setSettingsId(settingsId ? null : bot.id)}><Settings2 size={17} /></button></div></header>
                        {group && <div className="studio-bot-room-members">{state.profiles.filter(profile => chat.memberIds.includes(profile.id)).map(profile => <button type="button" key={profile.id} onClick={() => setSettingsId(profile.id)}><BotAvatar look={profile.avatar} size={19} /><span>{profile.name}</span>{profile.id === chat.adminId && <small>管理员</small>}</button>)}</div>}
                    </div>
                    <div ref={scroll} className="studio-bot-conversation-scroll" onScroll={() => {
                        if (scrollRaf.current) return;
                        scrollRaf.current = requestAnimationFrame(() => {
                            scrollRaf.current = 0;
                            const el = scroll.current;
                            if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 100;
                        });
                    }}>
                        {tasks.length > visibleCount && <button type="button" className="studio-bot-text-button" onClick={() => { const el = scroll.current; if (!el) return; const oldHeight = el.scrollHeight, oldTop = el.scrollTop; stick.current = false; setHistoryPage({ chatId: chat.id, count: visibleCount + 20 }); requestAnimationFrame(() => { el.scrollTop = oldTop + el.scrollHeight - oldHeight; }); }}>加载更早的消息</button>}
                        {!tasks.length ? <div className="studio-bot-chat-empty"><div className="studio-bot-group-preview">{(group ? state.profiles.filter(profile => chat.memberIds.includes(profile.id)) : [bot]).map(profile => <BotAvatar key={profile.id} look={profile.avatar} size={72} chief={botKind(profile) === 'chief'} />)}</div><h2>{group ? botConversationTitle(chat) : bot.name}</h2><p>{group ? `发消息给${bot.name}，或 @ 指定成员一起工作。` : bot.role}</p>{!group && <button type="button" className="studio-bot-text-button" onClick={() => setSettingsId(bot.id)}>模型与 Skill 设置</button>}{botKind(bot) === 'chief' && !group && <button type="button" className="studio-bot-example" onClick={() => { setDraft('先生成一张游戏背景，再交给 UI 设计师做成可预览的登录页。'); composer.current?.focus(); }}>试试：先生成背景，再制作游戏登录页 <ArrowUp size={12} /></button>}</div> : visibleTasks.map(task => {
                            return <section className="studio-bot-task" key={task.id}><div className="studio-bot-message-time">{task.scheduleId && '定时任务 · '}{new Date(task.createdAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</div><BotUserMessage task={task} profiles={state.profiles} onOpen={openResource} />
                                <BotTranscript task={task} profiles={state.profiles} onOpen={openResource} onQuote={text => {
                                    const snippet = text.trim().replace(/\s+/g, ' ').slice(0, 120);
                                    if (!snippet) return;
                                    setDraft(`> ${snippet}\n\n${draft}`);
                                    requestAnimationFrame(() => composer.current?.focus());
                                }} />
                                <div className="studio-bot-task-actions">{running(task.status) ? <button type="button" onClick={() => stopBotTask(task.id)}><Square size={11} />停止</button> : task.status !== 'completed' && <button type="button" disabled={busy} onClick={() => void resumeBotTask(task.id).catch(report)}>继续任务</button>}</div>
                            </section>;
                        })}
                    </div>
                    <StudioBotQuestions tasks={tasks} profiles={state.profiles} />
                    <form className="studio-bot-composer" onSubmit={event => { event.preventDefault(); void submit(); }} onPasteCapture={event => { const picked = Array.from(event.clipboardData.files); if (picked.length) { event.preventDefault(); event.stopPropagation(); addFiles(picked); } }}>
                        {mention && <div className="studio-bot-mention-menu" role="listbox" aria-label="选择群聊成员或素材">{mentionBots.map((profile, index) => <button type="button" role="option" aria-selected={index === mentionIndex} key={profile.id} onMouseDown={event => event.preventDefault()} onClick={() => insertMention(profile)}><BotAvatar look={profile.avatar} size={26} /><strong>{profile.name}</strong><small>{profile.role}</small></button>)}<button type="button" role="option" aria-selected={mentionIndex === mentionBots.length} onMouseDown={event => event.preventDefault()} onClick={openMaterials}><AtSign size={20} /><strong>素材库</strong><small>引用图片和视频</small></button></div>}
                        {!!referenceIds.length && <div className="studio-bot-quoted-chats">{referenceIds.map(id => { const source = state.conversations.find(chat => chat.id === id); return <span key={id}><MessagesSquare size={14} /><span>{source ? botConversationTitle(source) : '对话已不可用'}</span><button type="button" aria-label={`移除引用 ${source ? botConversationTitle(source) : id}`} onClick={() => setReferences(referenceIds.filter(ref => ref !== id))}><X size={13} /></button></span>; })}</div>}
                        <div className={`studio-bot-inputbar${files.length ? ' has-attachments' : ''}`}>{dragActive && <div className="studio-bot-drop-hint">松开，添加为参考素材</div>}<StudioBotComposerResize /><input ref={upload} type="file" accept="image/*,video/*,.txt,.md,.json,.csv,.html,.css,.js,.jsx,.ts,.tsx,.py,.pdf,.docx,.xlsx,.xls,.pptx" multiple hidden onChange={event => { const picked = Array.from(event.target.files || []); event.target.value = ''; addFiles(picked); }} />{files.length > 0 && <StudioBotAttachments files={files} onOpenFile={file => openResource({ kind: 'attachment', file })} onRemove={index => setFiles(old => old.filter((_, i) => i !== index))} />}<StudioBotMentionInput editorRef={composer} value={draft} members={group ? state.profiles.filter(profile => chat.memberIds.includes(profile.id)) : []} onChange={(text, cursor, composing) => {
                            if (group && !assetMention.showAssetAtDropdown) { setDraft(text); if (!composing) inspectMention(text, cursor); }
                            else { setMention(null); assetMention.handleChatInputChange(text, cursor); }
                        }} onCompositionStart={() => { setMention(null); assetMention.handleCompositionStart(); }} onCompositionEnd={event => { assetMention.handleCompositionEnd(event, !group || assetMention.showAssetAtDropdown); if (group && !assetMention.showAssetAtDropdown) inspectMention(extractGenNodePromptFromContentEditable(event.currentTarget), getCursorOffsetInGenPromptEditable(event.currentTarget)); }} onBlur={() => setMention(null)} onInspect={(text, cursor) => { if (!assetMention.showAssetAtDropdown) inspectMention(text, cursor); }} placeholder={group ? `发消息到 ${botConversationTitle(chat)}，@ 成员或素材` : `发消息给 ${bot.name}，@ 引用素材…`} onKeyDown={event => {
                            if (!event.nativeEvent.isComposing && assetMention.handleChatInputKeyDown(event)) return;
                            if (mention && event.key === 'Escape') { event.preventDefault(); setMention(null); return; }
                            if (mention && !event.nativeEvent.isComposing) {
                                const count = mentionBots.length + 1;
                                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setMentionIndex(index => (index + (event.key === 'ArrowDown' ? 1 : -1) + count) % count); return; }
                                if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); if (mentionIndex < mentionBots.length) insertMention(mentionBots[mentionIndex]); else openMaterials(); return; }
                            }
                            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); }
                        }} /><div className="studio-bot-composer-toolbar"><StudioBotComposerMenu disabled={busy || starting || !state.ready} onFile={() => upload.current?.click()} onReference={() => setView('reference')} onSchedule={() => setView('schedules')} /><StudioBotModelControls key={bot.id} bot={bot} disabled={anyBusy || starting} compact /><span className="studio-bot-composer-sep" aria-hidden="true" /><StudioBotGenerationModels scope={`bot-composer-${chat.id}`} value={{ imageModelId: chat.imageModelId ?? bot.imageModelId, videoModelId: chat.videoModelId ?? bot.videoModelId, imageRatio: chat.imageRatio || bot.imageRatio || '智能', imageQuality: chat.imageQuality ?? bot.imageQuality, imageBackground: chat.imageBackground ?? bot.imageBackground, imageModeration: chat.imageModeration ?? bot.imageModeration, musicPrefs: chat.musicPrefs ?? bot.musicPrefs, geminiImageFormat: chat.geminiImageFormat ?? bot.geminiImageFormat, imageReasoningEffort: chat.imageReasoningEffort ?? bot.imageReasoningEffort, videoReasoningEffort: chat.videoReasoningEffort ?? bot.videoReasoningEffort, videoRatio: chat.videoRatio ?? bot.videoRatio, imageResolution: chat.imageResolution ?? bot.imageResolution, imagePlatformGroup: chat.imagePlatformGroup ?? bot.imagePlatformGroup, videoPlatformGroup: chat.videoPlatformGroup ?? bot.videoPlatformGroup, videoDuration: chat.videoDuration ?? bot.videoDuration, videoResolution: chat.videoResolution ?? bot.videoResolution }} disabled={anyBusy || starting} onChange={patch => group ? configureBotConversation(chat.id, patch) : configureStudioBot(bot.id, patch)} /><span className="studio-bot-composer-sep" aria-hidden="true" /><StudioBotSelect label="Bot 执行权限" compact value={chat.permission || bot.permission || state.permission} disabled={anyBusy || starting} onSelect={permission => group ? configureBotConversation(chat.id, { permission: permission as typeof state.permission }) : configureStudioBot(bot.id, { permission: permission as typeof state.permission })} options={LOCAL_SKILL_PERMISSION_OPTIONS.map(option => ({ value: option.value, label: option.title }))} /><button type="submit" className="studio-bot-send" aria-label="发送 Bot 任务" disabled={!state.ready || !draft.trim() || busy || starting || filesPending}>{starting ? <LoaderCircle size={17} className="studio-bot-spin" /> : <ArrowUp size={17} />}</button></div></div>
                    </form>
                    {assetMention.showAssetAtDropdown && createPortal(<GenPromptAtMentionDropdown isDark={isDark} variant="studio" position={assetMention.assetDropdownPos} searchQuery={assetMention.atMentionSearchQuery} onSearchQueryChange={assetMention.setAtMentionSearchQuery} connectedNodes={[]} onSelectConnectedSlot={() => {}} folderCategories={assetMention.atMentionFolderCategories} assetItems={assetMention.assetAtMentionItems} categoryView={assetMention.assetCategoryView} onCategoryViewChange={assetMention.setAssetCategoryView} onSelectAsset={assetMention.handleSelectAssetFromDropdown} activeNavIndex={assetMention.assetAtActiveIndex} dropdownRef={assetMention.dropdownRef} onPointerDownCapture={event => { event.stopPropagation(); if (!(event.target as HTMLElement).closest('input')) event.preventDefault(); }} onMouseDown={event => { event.stopPropagation(); if (!(event.target as HTMLElement).closest('input')) event.preventDefault(); }} />, document.body)}
                </main>{toolsOpen && toolRequest && <StudioBotTools key={chat.id} request={toolRequest} chat={chat} bot={bot} tasks={tasks} fallbackRoot={state.rootPath} occluded={!!settingsBot || !!groupPanel} onOpen={openResource} onClose={() => setToolRequest(null)} onPickWorkspace={() => void pickLocalSkillDirectory().then(rootPath => { if (rootPath) { registerStudioBotWorkspace(rootPath); if (group) configureBotConversation(chat.id, { rootPath }); else configureStudioBot(bot.id, { rootPath }); } }).catch(report)} />}{group && groupPanel && <StudioBotGroupPanel key={chat.id + groupPanel} chat={chat} initialSection={groupPanel} busy={anyBusy} onClose={closeGroup} onBot={id => { closeGroup(); setSettingsId(id); }} />} {settingsBot && <BotSettings key={settingsBot.id + settingsSection} initialSection={settingsSection} bot={settingsBot} busy={anyBusy} onClose={closeSettings} onSchedule={() => { setSettingsId(null); setView('schedules'); }} onPreview={(rootPath, path) => openResource({ kind: 'files', rootPath, path })} onOpenIdentity={() => setIdentityDocBotId(settingsBot.id)} />}
            </>}
            {view === 'chat' && (toolsOpen || settingsBot || groupPanel) && <StudioBotDivider side="right" />}
            {focusDoc && focusDoc.chatId === chat.id && <BotDocumentFocusOverlay request={focusDoc} fallbackRoot={chat.rootPath || bot.rootPath || state.rootPath} messages={focusMessages} isDark={isDark} onClose={() => setFocusDoc(null)} onSplit={() => openResource(focusDoc, true)} />}
            {identityDocBot && <StudioBotIdentityEditor bot={identityDocBot} disabled={anyBusy} onClose={() => setIdentityDocBotId(null)} onOpenSkills={() => { setIdentityDocBotId(null); setSettingsId(identityDocBot.id); setSettingsSection('skills'); }} />}
        </div>
    </section>;
}

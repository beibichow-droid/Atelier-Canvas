import { conversationScopeKey } from '../../utils/conversationBinding';
import { StudioHarnessImages } from './StudioHarnessImagePanel';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Download, ExternalLink, Folder, Globe, House, Images, Maximize2, Minimize2, MoreHorizontal, PanelRight, Terminal, X } from 'lucide-react';
import { StudioHomeFontSize } from './StudioHomeFontSize';
import { getStudioHomeConversationDirectory, deleteStudioHomeHarnessImage, publishStudioHomeConversationFile, retryStudioHomeHarnessImage, revealStudioHomeConversationFolder } from './studioHomeLocalSkill';
import { ChatLocalSkillFilesDrawer, collectLocalSkillSessionRelPaths, type LocalSkillPreviewRequest } from '../../components/panels/ChatLocalSkillFilesDrawer';
import { resolveInsideLocalSkillRoot, resolveLocalSkillClickTarget, revealLocalSkillPath } from '../../utils/localSkillWorkspace';
import { renderStudioMarkdown } from '../../utils/studioMarkdown';
import { startLocalSkillProcess, useLocalSkillProcesses } from '../../utils/localSkillProcesses';
import { sanitizeDownloadFileName } from '../../utils/downloadFileName';
import { toastError } from '../../utils/toastStore';
import { StudioHomeProcesses } from './StudioHomeProcesses';
import { StudioHomeBrowser } from './StudioHomeBrowser';
export { studioHomeBrowserUrl } from './studioHomeBrowserState';
import type { StudioHomeLocalSkillMessage } from './studioHomeLocalSkillMessages';
import { formatHarnessElapsed } from './studioHarnessProgress';
import './studioHomeTools.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export type StudioHomeTool = 'start' | 'files' | 'terminal' | 'browser' | 'images';
const TOOL_TITLES: Record<StudioHomeTool, string> = { start: '开始', files: '工作区文件', terminal: '命令终端', browser: '浏览器', images: '图片生成' };
const TOOL_KEY = 'qiaodoumayi_studio_home_tools:';

export function readStudioHomeTool(scope: string): StudioHomeTool | null {
    try {
        const value = localStorage.getItem(TOOL_KEY + scope);
        return value && Object.prototype.hasOwnProperty.call(TOOL_TITLES, value) ? value as StudioHomeTool : null;
    } catch { return null; }
}

export function saveStudioHomeTool(scope: string, tool: StudioHomeTool | null): void {
    try {
        if (tool) localStorage.setItem(TOOL_KEY + scope, tool);
        else localStorage.removeItem(TOOL_KEY + scope);
    } catch { /* preferences unavailable */ }
}

export function studioHomeSessionLog(threadId: string, rootPath: string, messages: StudioHomeLocalSkillMessage[]): string {
    return JSON.stringify({ format: 'atelier-home-session', version: 1, threadId, rootPath, exportedAt: new Date().toISOString(), messages }, null, 2);
}

export function StudioHomeToolsHeader({ rootPath, threadId, messages, expanded, onToggle, onOpen, view, onViewChange, leadingAction }: {
    rootPath: string; threadId: string; messages: StudioHomeLocalSkillMessage[]; expanded: boolean;
    onToggle: () => void; onOpen: (tool: StudioHomeTool) => void;
    view: 'conversation' | 'trajectory'; onViewChange: (view: 'conversation' | 'trajectory') => void;
    leadingAction?: ReactNode;
}) {
    useUiLanguage();
    const [menu, setMenu] = useState<'folder' | 'more' | null>(null);
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const close = (event: MouseEvent) => { if (!ref.current?.contains(event.target as Node)) setMenu(null); };
        const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setMenu(null); ref.current?.querySelector<HTMLButtonElement>('[aria-expanded=true]')?.focus(); } };
        document.addEventListener('mousedown', close);
        document.addEventListener('keydown', escape);
        return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', escape); };
    }, []);
    const reveal = () => { setMenu(null); void getStudioHomeConversationDirectory(rootPath, threadId, true).then(revealStudioHomeConversationFolder).catch(error => toastError(String(error))); };
    const download = () => {
        const url = URL.createObjectURL(new Blob([studioHomeSessionLog(threadId, rootPath, messages)], { type: 'application/json' }));
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = sanitizeDownloadFileName(`${threadId}-session.json`);
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        setMenu(null);
    };
    return <div className="studio-home-tools-header" ref={ref}>
        <div role="tablist" aria-label={tUi("会话视图")}>
            <button role="tab" aria-selected={view === 'conversation'} onClick={() => onViewChange('conversation')}>{tUi("对话")}</button>
            <button role="tab" aria-selected={view === 'trajectory'} onClick={() => onViewChange('trajectory')}>{tUi("轨迹")}</button>
        </div>
        <div className="studio-home-tools-actions">
            {leadingAction}
            <StudioHomeFontSize onOpen={() => setMenu(null)} />
            <div className="studio-home-tools-folder">
                <button type="button" title={rootPath ? tUi("在资源管理器打开当前对话") : tUi("尚未选择工作区")} aria-label={tUi("在资源管理器打开当前对话")} disabled={!rootPath} onClick={reveal}><Folder size={15} /></button>
                <button type="button" aria-label={tUi("工作区工具")} aria-haspopup="menu" aria-expanded={menu === 'folder'} onClick={() => setMenu(menu === 'folder' ? null : 'folder')}><ChevronDown size={12} /></button>
            </div>
            <button type="button" aria-label={tUi("会话更多操作")} aria-haspopup="menu" aria-expanded={menu === 'more'} onClick={() => setMenu(menu === 'more' ? null : 'more')}><MoreHorizontal size={17} /></button>
            <button type="button" aria-label={expanded ? tUi("收起侧边工具") : tUi("展开侧边工具")} aria-expanded={expanded} onClick={onToggle}><PanelRight size={16} /></button>
        </div>
        {menu && <div className="studio-home-tools-menu" role="menu">{menu === 'folder' ? <>
            <button type="button" role="menuitem" disabled={!rootPath} onClick={reveal}><ExternalLink size={14} />{tUi("资源管理器")}</button>
            <button type="button" role="menuitem" onClick={() => { setMenu(null); onOpen('files'); }}><Folder size={14} />{tUi("工作区文件 ")}<kbd>Ctrl+P</kbd></button>
            <button type="button" role="menuitem" onClick={() => { setMenu(null); onOpen('terminal'); }}><Terminal size={14} />{tUi("命令终端 ")}<kbd>Ctrl+`</kbd></button>
            <button type="button" role="menuitem" onClick={() => { setMenu(null); onOpen('browser'); }}><Globe size={14} />{tUi("浏览器 ")}<kbd>Ctrl+T</kbd></button>
            <button type="button" role="menuitem" onClick={() => { setMenu(null); onOpen('images'); }}><Images size={14} />{tUi("图片生成")}</button>
        </> : <button type="button" role="menuitem" onClick={download}><Download size={14} />{tUi("下载会话日志（JSON）")}</button>}</div>}
    </div>;
}

function StudioHomeCommandTerminal({ threadId, rootPath, onPreview }: { threadId: string; rootPath: string; onPreview: (url: string) => void }) {
    useUiLanguage();
    const [command, setCommand] = useState('');
    const [cwd, setCwd] = useState('.');
    const [error, setError] = useState('');
    const processes = useLocalSkillProcesses().filter(item => item.threadId === threadId);
    return <div className="studio-home-tools-terminal">
        <p>{tUi("在当前工作区执行命令，输出保留在本会话。每条命令独立运行，可停止后台进程。")}</p>
        <form onSubmit={event => {
            event.preventDefault();
            if (!command.trim()) return;
            try { startLocalSkillProcess(threadId, rootPath, command.trim(), resolveInsideLocalSkillRoot(rootPath, cwd)); setCommand(''); setError(''); }
            catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
        }}>
            <label>{tUi("工作目录")}<input aria-label={tUi("命令工作目录")} value={cwd} onChange={event => setCwd(event.target.value)} placeholder="." /></label>
            <label>{tUi("命令")}<textarea aria-label={tUi("终端命令")} value={command} onChange={event => setCommand(event.target.value)} placeholder={tUi("输入 PowerShell / Shell 命令")} rows={3} /></label>
            <button type="submit" disabled={!command.trim()}>{tUi("运行命令")}</button>
        </form>
        {error && <p role="alert">{error}</p>}
        {!processes.length && <p className="studio-home-tools-empty">{tUi("本会话还没有命令输出。")}</p>}
        <StudioHomeProcesses threadId={threadId} onPreview={onPreview} />
    </div>;
}

export function StudioHomeToolsPane({ tool, threadId, rootPath, messages, isDark, initialUrl, browserOccluded, browserRequestId, imageRequestId, browserScope, filesRequest, filesPane, imagesPane, onOpen, onClose, onPickWorkspace, onPreview }: {
    tool: StudioHomeTool; threadId: string; rootPath: string; messages: StudioHomeLocalSkillMessage[]; isDark: boolean; initialUrl: string;
    onOpen: (tool: StudioHomeTool) => void; onClose: () => void; onPickWorkspace: () => void; onPreview: (url: string) => void;
    browserOccluded?: boolean;
    browserRequestId?: number;
    imageRequestId?: string;
    browserScope?: string;
    filesRequest?: LocalSkillPreviewRequest;
    filesPane?: ReactNode;
    imagesPane?: ReactNode;
}) {
    useUiLanguage();
    const [maximized, setMaximized] = useState(false);
    useEffect(() => {
        if (tool !== 'files' || !rootPath) return;
        void publishStudioHomeConversationFile(rootPath, messages, threadId);
    }, [tool, rootPath, messages, threadId]);
    return <aside className={`studio-home-tools-pane is-inline${maximized ? ' is-maximized' : ''}`} aria-label={tUi("会话侧边工具")}>
        <header><button type="button" onClick={() => onOpen('start')} aria-label={tUi("工具首页")} title={tUi("工具首页")}><House size={14} /></button>
            {tool === 'start' ? <span>{tUi("开始")}</span> : <nav aria-label={tUi("侧边工具切换")}>{(['files', 'terminal', 'browser', 'images'] as const).map(item => <button type="button" key={item} aria-pressed={item === tool} onClick={() => onOpen(item)}>{tUi(TOOL_TITLES[item])}</button>)}</nav>}
            <button type="button" aria-label={maximized ? tUi("恢复工具宽度") : tUi("最大化侧边工具")} onClick={() => setMaximized(!maximized)}>{maximized ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>
            <button type="button" aria-label={tUi("关闭侧边工具")} onClick={onClose}><X size={16} /></button>
        </header>
        {tool === 'start' ? <div className="studio-home-tools-start">{([
            ['files', Folder, '工作区文件', '浏览当前对话的文件', 'Ctrl+P'],
            ['terminal', Terminal, '命令终端', '在会话工作区运行命令', 'Ctrl+`'],
            ['browser', Globe, '浏览器', '浏览网页', 'Ctrl+T'],
            ['images', Images, '图片生成', '查看本会话的图片和生成进度', ''],
        ] as const).map(([item, Icon, title, description, shortcut]) => <button type="button" key={item} onClick={() => onOpen(item)}><Icon size={19} /><div><strong>{title}</strong><small>{description}</small></div><kbd>{shortcut}</kbd></button>)}</div>
            : tool === 'files' && filesPane ? filesPane : tool === 'images' && imagesPane ? imagesPane
            : !rootPath && tool !== 'browser' ? <div className="studio-home-tools-empty"><p>{tUi("先为当前会话选择本地工作区。")}</p><button type="button" onClick={onPickWorkspace}>{tUi("选择工作区")}</button></div>
            : tool === 'files' ? <ChatLocalSkillFilesDrawer key={`${threadId}:${rootPath}`} coding inline rootPath={rootPath} rightOffset={0} isDark={isDark} request={filesRequest || { relPath: '.', token: 0 }} sessionRelPaths={collectLocalSkillSessionRelPaths(messages)} renderMarkdown={renderStudioMarkdown} onClose={onClose} onRevealInExplorer={rel => { void revealLocalSkillPath(resolveLocalSkillClickTarget(rootPath, rel)).catch(error => toastError(String(error))); }} />
            : tool === 'images' ? <StudioHarnessImages scope={conversationScopeKey('studio-home', rootPath, threadId)} references={messages.flatMap(message => (message.imageGenerations || []).map(reference => ({ ...reference, messageId: message.id })))} requestId={imageRequestId} onRetry={async (historyId, prefs) => {
                const message = messages.find(message => message.imageGenerations?.some(ref => ref.historyIds.includes(historyId)));
                if (!message) throw new Error('原图片任务已移除');
                await retryStudioHomeHarnessImage(threadId, message.id, historyId, prefs);
            }} onDelete={historyId => deleteStudioHomeHarnessImage(threadId, historyId)} />
            : tool === 'terminal' ? <StudioHomeCommandTerminal key={`${threadId}:${rootPath}`} threadId={threadId} rootPath={rootPath} onPreview={onPreview} />
            : <StudioHomeBrowser key={browserScope || conversationScopeKey('studio-home', rootPath, threadId)} initialUrl={initialUrl} scope={browserScope || conversationScopeKey('studio-home', rootPath, threadId)} occluded={browserOccluded} requestId={browserRequestId} />}
    </aside>;
}

export function StudioHomeTrajectory({ messages }: { messages: StudioHomeLocalSkillMessage[] }) {
    useUiLanguage();
    return <div className="studio-home-trajectory" aria-label={tUi("会话执行轨迹")}>{!messages.length ? <p>{tUi("发送任务后，这里会显示本会话的执行记录。")}</p> : messages.map(message => <section key={message.id}>
        <h3>{message.role === 'user' ? tUi("用户要求") : tUi("Agent 执行")} <time>{new Date(message.timestamp).toLocaleString()}</time></h3>
        {message.role === 'user' ? <p>{message.content}</p> : <>
            {message.modelCalls?.map((call, index) => <details key={call.id}><summary>{tUi("模型调用 ")}{index + 1} · {call.failed ? tUi("失败") : call.endedAt ? tUi("完成") : tUi("进行中")}{call.endedAt ? ` · ${formatHarnessElapsed(call.endedAt - call.startedAt)}` : ''}</summary><p>{message.modelName || ''}{call.outputTokens != null ? tUi(" · 输出 {0} tokens", call.outputTokens) : ''}{call.firstTokenAt ? tUi(" · 首 Token {0}ms", call.firstTokenAt - call.startedAt) : ''}</p></details>)}
            {message.agentMindTrace?.filter(item => item.kind === 'thought' || item.kind === 'observe').map(item => <details key={item.id}><summary>{item.label || tUi("思考")}</summary><pre>{item.preview || item.meta || item.label}</pre></details>)}
            {message.toolSteps?.map(step => <details key={step.id}><summary>{step.tool} · {step.summary} · {step.status === 'running' ? tUi("运行中") : step.ok ? tUi("完成") : tUi("失败")}</summary><pre>{step.command || step.preview || '没有保存详细输出'}</pre></details>)}
            {!message.modelCalls?.length && !message.toolSteps?.length && <p>{message.statusDetail || tUi("本轮没有保存模型或工具调用记录。")}</p>}
        </>}
    </section>)}</div>;
}

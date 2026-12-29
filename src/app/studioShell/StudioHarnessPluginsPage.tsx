import { ArrowUpRight, Boxes, ChevronDown, ChevronLeft, FolderOpen, GitBranch, Network, Palette, Plus, RefreshCw, Search, ShieldCheck, Terminal, Timer, Volume2, X } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { NodeParamDropdown, type NodeDropdownActive } from '../../components/UI/NodeParamDropdown';
import { conversationScopeKey } from '../../utils/conversationBinding';
import { addSessionPlugin, addedSessionPlugins, DESIGN_ASSISTANT_PRESET, disabledSessionPlugins, listSessionPresetChoices, loadStudioSessionPreset, removeAddedSessionPlugin, resolveSessionPreset, saveStudioSessionPreset, SESSION_PLUGINS, SESSION_PRESETS_CHANGED, sessionPluginAvailable, sessionPluginTools, sessionPresetPluginIds, setSessionPluginEnabled } from '../../utils/sessionHarness';
import { readHarnessPluginConfig, saveHarnessPluginConfig } from '../../utils/studioHarnessPlugins';
import { readHarnessWebConfig, saveHarnessWebConfig } from '../../utils/studioHarnessWeb';
import { setStudioHomeLocalSkillPreset, useStudioHomeLocalSkill } from './studioHomeLocalSkill';
import { goStudioHome } from './studioShellStore';
import './studioHarnessPlugins.css';
import { useStudioContentTheme } from './studioContentTheme';
import { StudioHarnessPluginManager } from './StudioHarnessPluginManager';
import { StudioHarnessActivity } from './StudioHarnessActivity';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const OFFICIAL = [
    { id: 'team', title: '智能体团队', description: '团队协作、成员列表和共享任务看板。', icon: Network, toggle: 'teamEnabled', accent: 'slate' },
    { id: 'review', title: '自动授权审查', description: '在工具调用前由当前模型审查；未通过时转人工审批。', icon: ShieldCheck, toggle: 'reviewEnabled', accent: 'sage' },
    { id: 'schedule', title: '自动化任务', description: '按时间或周期执行任务，应用保持打开时运行。', icon: Timer, toggle: 'scheduleEnabled', accent: 'sand' },
    { id: 'voice', title: '语音输入', description: '复用画布语音识别与 Whisper 转写配置。', icon: Volume2, toggle: 'voiceEnabled', accent: 'lavender' },
    { id: 'shell', title: '终端', description: '设置模型命令工具的最长执行时间与返回内容长度。', icon: Terminal, accent: 'silver' },
    { id: 'loop', title: 'Agent 循环', description: '设置每次请求的模型调用上限与只读工具并发数。', icon: GitBranch, accent: 'slate' },
    { id: 'subagent', title: '子智能体', description: '独立上下文，继承当前工作区与权限，可等待、继续或停止。', icon: Boxes, toggle: 'subagentEnabled', accent: 'lavender' },
    { id: 'search', title: '网页搜索', description: '读取网页内容；配置 Brave Search 后可独立搜索。', icon: Search, accent: 'sage' },
] as const;

type CapabilityState = 'active' | 'pending' | 'off';

export function StudioHarnessPluginsPage() {
    useUiLanguage();
    const { isDark } = useStudioContentTheme();
    const session = useStudioHomeLocalSkill();
    const scope = conversationScopeKey('studio-home', session.rootPath, session.threadId);
    const rootRef = useRef<HTMLDivElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const [, setRevision] = useState(0);
    const [query, setQuery] = useState('');
    const [searchFocused, setSearchFocused] = useState(false);
    const [adding, setAdding] = useState(false);
    const [configPage, setConfigPage] = useState<typeof OFFICIAL[number]['id'] | null>(null);
    const [searchKey, setSearchKey] = useState(() => readHarnessWebConfig(scope).braveApiKey);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [refreshToken, setRefreshToken] = useState(0);
    const [dropdown, setDropdown] = useState<NodeDropdownActive>(null);
    useEffect(() => {
        const refresh = () => setRevision(value => value + 1);
        window.addEventListener(SESSION_PRESETS_CHANGED, refresh);
        return () => window.removeEventListener(SESSION_PRESETS_CHANGED, refresh);
    }, []);
    useEffect(() => { setConfigPage(null); setAdding(false); setNotice(''); setError(''); setSearchKey(readHarnessWebConfig(scope).braveApiKey); }, [scope]);
    // 仅在插件页可见时响应 / 快捷聚焦搜索
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
            const root = rootRef.current;
            if (!root || root.closest('[hidden]') || root.getClientRects().length === 0) return;
            const target = event.target as HTMLElement | null;
            if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
            event.preventDefault();
            searchInputRef.current?.focus();
            searchInputRef.current?.select();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, []);
    const preset = resolveSessionPreset(session.preset);
    const ids = sessionPresetPluginIds(preset.id, scope);
    const disabled = disabledSessionPlugins(preset.id, scope);
    const added = addedSessionPlugins(preset.id, scope);
    const config = readHarnessPluginConfig(scope);
    const design = resolveSessionPreset(DESIGN_ASSISTANT_PRESET);
    const defaultPreset = loadStudioSessionPreset();
    const webEnabled = ids.includes('tool-web') && !disabled.includes('tool-web');
    const searchReady = !!readHarnessWebConfig(scope).braveApiKey;
    const shellEnabled = ids.some(id => (id === 'tool-bash' || id === 'tool-pwsh' || id === 'tool-win-bash') && sessionPluginAvailable(id) && !disabled.includes(id));
    const capabilityInfo = (id: typeof OFFICIAL[number]['id']): { text: string; state: CapabilityState } => {
        const item = OFFICIAL.find(item => item.id === id)!;
        if (id === 'search') {
            if (!webEnabled) return { text: '未启用', state: 'off' };
            return searchReady ? { text: '搜索与网页读取已启用', state: 'active' } : { text: '待配置搜索 · 网页读取可用', state: 'pending' };
        }
        if ((id === 'subagent' || id === 'team') && config[id === 'team' ? 'teamEnabled' : 'subagentEnabled'] && !config.subagentMaxDepth) {
            return { text: id === 'team' ? '任务板已启用 · 未开放子智能体' : '待配置 · 最大层级为 0', state: 'pending' };
        }
        if (id === 'shell') {
            return shellEnabled ? { text: '已启用 · 按对话权限执行', state: 'active' } : { text: '未启用 · 请开启会话命令插件', state: 'off' };
        }
        if ('toggle' in item) {
            return config[item.toggle] ? { text: id === 'voice' ? '输入框已启用' : '已启用', state: 'active' } : { text: '未启用', state: 'off' };
        }
        return { text: '当前配置已生效', state: 'active' };
    };
    const onCardPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
        const rect = event.currentTarget.getBoundingClientRect();
        event.currentTarget.style.setProperty('--sp-mx', `${event.clientX - rect.left}px`);
        event.currentTarget.style.setProperty('--sp-my', `${event.clientY - rect.top}px`);
    };
    const formatCount = (n: number) => String(n).padStart(2, '0');
    const trimmedQuery = query.trim();
    const matches = (text: string) => text.toLowerCase().includes(trimmedQuery.toLowerCase());
    const visibleOfficial = OFFICIAL.filter(item => matches(`${item.title} ${item.description}`));
    const installed = SESSION_PLUGINS.filter(plugin => ids.includes(plugin.id) && matches(`${plugin.title} ${plugin.description} ${sessionPluginTools(plugin.id).join(' ')}`));
    const available = SESSION_PLUGINS.filter(plugin => !ids.includes(plugin.id) && sessionPluginAvailable(plugin.id) && matches(`${plugin.title} ${plugin.description}`));
    const showDesignHero = matches(`${design.title} ${design.description} ${design.examples?.join(' ')}`);
    const act = (callback: () => void, message = '') => {
        try { callback(); setError(''); setNotice(message); setRevision(value => value + 1); }
        catch (error) { setError(error instanceof Error ? error.message : String(error)); }
    };
    const field = (name: 'commandTimeoutMs' | 'commandOutputChars' | 'maxRounds' | 'readConcurrency' | 'subagentMaxDepth' | 'subagentMaxCount', title: string, hint: string, min: number, max: number, multiplier = 1) => <label className="studio-plugin-field"><span><strong>{title}</strong><small>{hint}</small></span><input type="number" min={min} max={max} value={config[name] / multiplier} disabled={session.sending} onChange={event => { if (event.target.value !== '') act(() => saveHarnessPluginConfig(scope, { [name]: Number(event.target.value) * multiplier })); }} /></label>;
    const activeOfficial = OFFICIAL.find(item => item.id === configPage);
    return <div ref={rootRef} className={`studio-page studio-plugin-page ${isDark ? 'is-dark' : 'is-light'}`}>
        <div className="studio-plugin-content">
            <header className="studio-plugin-header">
                <div className="studio-plugin-heading">
                    <h1>{activeOfficial ? tUi(activeOfficial.title) : tUi("插件")}</h1>
                    <p>{activeOfficial ? tUi(activeOfficial.description) : tUi("管理当前首页对话的插件与配置，沿用画布功能")}</p>
                </div>
                <div className="studio-plugin-header-actions">
                    <button type="button" className="studio-plugin-icon-btn" aria-label={tUi("刷新插件")} title={tUi("刷新插件")} onClick={() => { setRevision(value => value + 1); setRefreshToken(value => value + 1); setNotice('插件与配置已刷新'); }}><RefreshCw size={15} strokeWidth={1.6} /></button>
                    <button type="button" className="studio-plugin-primary-btn" disabled={session.sending} onClick={() => { setAdding(value => !value); setConfigPage(null); }}><Plus size={15} strokeWidth={1.8} />{tUi("添加插件")}</button>
                </div>
            </header>

            <div className="studio-plugin-bar">
                <div className="studio-plugin-bar-inner">
                    <div className="studio-plugin-context">
                        <span className="studio-plugin-workspace" title={session.rootPath || tUi("尚未选择工作区")}>
                            <FolderOpen size={13.5} strokeWidth={1.55} aria-hidden />
                            <span className="studio-plugin-workspace-path">{session.rootPath || tUi("尚未选择工作区")}</span>
                        </span>
                        <span className="studio-plugin-bar-sep" aria-hidden />
                        <NodeParamDropdown translateLabels={false} scopeId="studio-plugins" dropdownType="插件页预设" menuClassName="studio-content-menu" ariaLabel={tUi("当前对话预设")} value={preset.id} options={listSessionPresetChoices().map(item => ({ value: item.id, label: item.builtin ? tUi(item.title) : item.title }))} isDark={isDark} activeDropdown={dropdown} setActiveDropdown={setDropdown} disabled={session.sending} onSelect={id => act(() => setStudioHomeLocalSkillPreset(id))} menuPlacement="auto" maxMenuHeight={280} />
                        <button type="button" className="studio-plugin-ghost-btn" onClick={() => goStudioHome(false)}>{tUi("返回对话")}</button>
                    </div>
                    {!configPage && (
                        <label className={`studio-plugin-search${trimmedQuery ? ' has-value' : ''}`}>
                            <Search size={13.5} strokeWidth={1.65} aria-hidden />
                            <input
                                ref={searchInputRef}
                                type="search"
                                placeholder={tUi("搜索插件…")}
                                aria-label={tUi("搜索插件")}
                                value={query}
                                onFocus={() => setSearchFocused(true)}
                                onBlur={() => setSearchFocused(false)}
                                onChange={event => setQuery(event.target.value)}
                                onKeyDown={event => {
                                    if (event.key === 'Escape') {
                                        if (query) { event.preventDefault(); setQuery(''); }
                                        else event.currentTarget.blur();
                                    }
                                }}
                            />
                            {trimmedQuery ? (
                                <button type="button" className="studio-plugin-search-clear" aria-label={tUi("清除搜索")} onClick={() => { setQuery(''); searchInputRef.current?.focus(); }}>
                                    <X size={12.5} strokeWidth={1.8} />
                                </button>
                            ) : (
                                !searchFocused && <kbd className="studio-plugin-search-kbd" aria-hidden>/</kbd>
                            )}
                        </label>
                    )}
                </div>
            </div>

            <div className="studio-plugin-body">
                {error && <p role="alert" className="studio-plugin-error">{error}</p>}
                {notice && <p role="status" className="studio-plugin-notice">{notice}</p>}
                {configPage ? <section className="studio-plugin-config"><button type="button" className="studio-plugin-back-btn" onClick={() => setConfigPage(null)}><ChevronLeft size={14} />{tUi("返回插件")}</button><p className="studio-plugin-config-note">{tUi("仅作用于当前对话；下一次发送任务时生效。")}</p>{configPage === 'shell' ? <>{field('commandTimeoutMs', '最长执行时间（秒）', '模型请求更短超时仍会生效；后台进程单独管理。', 1, 600, 1000)}{field('commandOutputChars', '返回内容上限（字符）', '完整命令结果仍保存在会话中，可通过 read_execution 读取。', 1000, 200000)}</> : configPage === 'loop' ? <>{field('maxRounds', '模型调用上限', '与 Harness 一样持续执行，直到模型结束本轮。这是防止空转的安全上限。', 1, 1000)}{field('readConcurrency', '只读工具并发数', '读取、目录和搜索可并发；文件修改按顺序执行。', 1, 8)}</> : configPage === 'search' ? <>
                    <label className="studio-plugin-field"><span><strong>{tUi("启用网页工具")}</strong><small>{tUi("提供 web_fetch 和 web_search；不自动浏览工作区或上传本地文件。")}</small></span><input type="checkbox" role="switch" aria-label={tUi("启用网页工具")} checked={ids.includes('tool-web') && !disabled.includes('tool-web')} disabled={session.sending} onChange={event => act(() => event.target.checked ? addSessionPlugin(preset.id, 'tool-web', scope) : setSessionPluginEnabled(preset.id, 'tool-web', false, scope))} /></label>
                    <label className="studio-plugin-field"><span><strong>{tUi("Brave Search API 密钥")}</strong><small>{tUi("网页读取无需密钥；搜索需要配置服务密钥。")}</small></span><input type="password" autoComplete="off" aria-label={tUi("Brave Search API 密钥")} value={searchKey} disabled={session.sending} onChange={event => setSearchKey(event.target.value)} /></label>
                    <div className="studio-plugin-config-footer"><button type="button" className="studio-plugin-primary-btn" disabled={session.sending} onClick={() => act(() => saveHarnessWebConfig(scope, { braveApiKey: searchKey }), '搜索配置已保存')}>{tUi("保存搜索配置")}</button></div>
                </> : <>
                    {(() => { const item = OFFICIAL.find(item => item.id === configPage); return item && 'toggle' in item ? <label className="studio-plugin-field"><span><strong>{tUi("启用")}{tUi(item.title)}</strong><small>{tUi(item.description)}</small></span><input type="checkbox" role="switch" aria-label={tUi("启用{0}", item.title)} checked={config[item.toggle]} disabled={session.sending} onChange={event => act(() => saveHarnessPluginConfig(scope, { [item.toggle]: event.target.checked }))} /></label> : null; })()}
                    {(configPage === 'subagent' || configPage === 'team') && <>{field('subagentMaxDepth', '最大递归层级', '0 表示不允许创建子智能体；根会话层级为 0。', 0, 4)}{field('subagentMaxCount', '并发成员上限', '整个团队共用并发上限。', 1, 16)}<label className="studio-plugin-field"><span><strong>{tUi("子智能体模型")}</strong><small>{tUi("留空继承当前模型；填写同一服务商下可用的模型 ID。")}</small></span><input aria-label={tUi("子智能体模型")} value={config.subagentModel} disabled={session.sending} onChange={event => act(() => saveHarnessPluginConfig(scope, { subagentModel: event.target.value }))} /></label></>}
                    {configPage === 'review' && <p className="studio-plugin-config-note">{tUi("审查会产生额外模型调用。解析失败或服务错误时停止操作；审查未通过时仍可由你决定。系统目录保护继续生效。")}</p>}
                    {configPage === 'voice' && <p className="studio-plugin-config-note">{tUi("开启后在对话输入框显示麦克风，使用现有语音服务；不另行下载 SenseVoice 模型。")}</p>}
                    {(configPage === 'team' || configPage === 'subagent' || configPage === 'schedule') && <StudioHarnessActivity scope={scope} kind={configPage} />}
                </>}</section> : <>
                    {showDesignHero && (
                        <section className="studio-plugin-recommendation" aria-label={tUi("推荐智能体")} onPointerMove={onCardPointerMove}>
                            <span className="studio-plugin-art studio-plugin-art--hero" aria-hidden><Palette size={20} strokeWidth={1.45} /></span>
                            <div className="studio-plugin-description">
                                <div className="studio-plugin-title-row">
                                    <strong>{tUi(design.title)}</strong>
                                    <span className="studio-plugin-tag">{tUi("内置智能体")}</span>
                                </div>
                                <p>{tUi(design.description)}</p>
                                <p className="studio-plugin-hint">{tUi("读取参考 → 制定方案 → 调用工具 → 检查产物。生图沿用对话中的模型与生成设置。")}</p>
                                <details className="studio-plugin-examples">
                                    <summary><ChevronDown size={13} strokeWidth={1.65} aria-hidden /><span>{tUi("适用任务与使用示例")}</span></summary>
                                    <ul>{design.examples?.map(example => <li key={example}>{tUi(example)}</li>)}</ul>
                                    <p>{tUi("在对话中描述任务并附上参考图即可。切换保留当前对话权限，各预设的工具可在下方单独启停。")}</p>
                                </details>
                            </div>
                            <div className="studio-plugin-recommendation-actions">
                                <button type="button" className={preset.id === design.id ? 'is-current' : 'studio-plugin-primary-btn'} disabled={session.sending || preset.id === design.id} onClick={() => act(() => setStudioHomeLocalSkillPreset(design.id), '已切换为设计助手，返回对话即可使用')}>{preset.id === design.id ? tUi("当前正在使用") : tUi("在当前对话中使用")}</button>
                                <button type="button" className={defaultPreset === design.id ? 'is-default' : ''} disabled={session.sending || defaultPreset === design.id} onClick={() => act(() => saveStudioSessionPreset(design.id), '新建 Harness 对话将默认使用设计助手')}>{defaultPreset === design.id ? tUi("新对话默认") : tUi("设为新对话默认")}</button>
                            </div>
                        </section>
                    )}

                    {!session.rootPath && <p className="studio-plugin-workspace-hint">{tUi("使用本地文件或扩展插件前，请返回对话选择工作区。")}</p>}

                    <h2 className="studio-plugin-group-title">
                        <span className="studio-plugin-group-dot" aria-hidden />
                        <span className="studio-plugin-group-label">{tUi("官方能力 · 画布适配")}</span>
                        <span className="studio-plugin-group-en" aria-hidden>CORE CAPABILITIES</span>
                        <span className="studio-plugin-group-rule" aria-hidden />
                        <span className="studio-plugin-group-count">{formatCount(visibleOfficial.length)}</span>
                    </h2>
                    {visibleOfficial.length > 0 ? (
                        <div className="studio-plugin-official">
                            {visibleOfficial.map(item => {
                                const status = capabilityInfo(item.id);
                                return (
                                    <article
                                        key={item.id}
                                        className={`studio-plugin-card studio-plugin-card--${item.accent}`}
                                        data-state={status.state}
                                        onPointerMove={onCardPointerMove}
                                    >
                                        <span className="studio-plugin-art" aria-hidden><item.icon size={18} strokeWidth={1.4} /></span>
                                        <button type="button" className="studio-plugin-description studio-plugin-row-title" onClick={() => setConfigPage(item.id)}>
                                            <strong>{tUi(item.title)}</strong>
                                            <p>{tUi(item.description)}</p>
                                            <small className="studio-plugin-capability-status" data-state={status.state}>
                                                <i className="studio-plugin-state-dot" aria-hidden />
                                                <span>{tUi(status.text)}</span>
                                            </small>
                                        </button>
                                        {'toggle' in item ? (
                                            <button type="button" role="switch" aria-label={tUi("启用{0}", item.title)} aria-checked={config[item.toggle]} disabled={session.sending} className="studio-plugin-switch" onClick={() => act(() => saveHarnessPluginConfig(scope, { [item.toggle]: !config[item.toggle] }))} />
                                        ) : (
                                            <button type="button" className="studio-plugin-cfg-btn" disabled={session.sending} onClick={() => setConfigPage(item.id)}>
                                                <span>{tUi("配置")}</span>
                                                <ArrowUpRight size={12} strokeWidth={1.7} aria-hidden />
                                            </button>
                                        )}
                                    </article>
                                );
                            })}
                        </div>
                    ) : (
                        <p className="studio-plugin-empty">{tUi("没有匹配的官方能力。")}</p>
                    )}

                    <h2 className="studio-plugin-group-title">
                        <span className="studio-plugin-group-dot studio-plugin-group-dot--sage" aria-hidden />
                        <span className="studio-plugin-group-label">{tUi("当前会话")}</span>
                        <span className="studio-plugin-group-en" aria-hidden>SESSION PLUGINS</span>
                        <span className="studio-plugin-group-rule" aria-hidden />
                        <span className="studio-plugin-group-count">{formatCount(trimmedQuery ? installed.length : ids.length)}</span>
                    </h2>
                    <div className="studio-plugin-installed">
                        {installed.map(plugin => {
                            const avail = sessionPluginAvailable(plugin.id);
                            const isDisabled = disabled.includes(plugin.id);
                            const state: CapabilityState = !avail ? 'off' : isDisabled ? 'off' : plugin.id === 'tool-web' && !searchReady ? 'pending' : 'active';
                            const statusLabel = !avail ? tUi("当前系统不可用") : isDisabled ? tUi("已停用") : plugin.id === 'tool-web' && !searchReady ? tUi("搜索待配置") : tUi("已启用");
                            return (
                                <details key={plugin.id} data-state={state}>
                                    <summary>
                                        <span className="studio-plugin-session-copy">
                                            <strong>{plugin.title}</strong>
                                            <small>{plugin.description}</small>
                                        </span>
                                        <span className="studio-plugin-session-meta">
                                            <span className="studio-plugin-session-state" data-state={state}>
                                                <i className="studio-plugin-state-dot" aria-hidden />
                                                <span>{statusLabel}</span>
                                            </span>
                                            <ChevronDown size={13} strokeWidth={1.65} className="studio-plugin-chevron" aria-hidden />
                                        </span>
                                    </summary>
                                    <div>
                                        <code>{sessionPluginTools(plugin.id).join(', ') || '会话指令 / 服务'}</code>
                                        {plugin.id === 'tool-web' && !searchReady && <p>{tUi("网页读取无需密钥；网页搜索需要在上方“网页搜索”中配置 Brave Search 密钥。")}</p>}
                                        <label><input type="checkbox" role="switch" aria-label={tUi("启用 {0}", plugin.id)} checked={avail && !isDisabled} disabled={session.sending || plugin.id === 'persona' || !avail} onChange={event => act(() => setSessionPluginEnabled(preset.id, plugin.id, event.target.checked, scope))} />{tUi("在当前对话中启用")}</label>
                                        {added.includes(plugin.id) && <button type="button" disabled={session.sending} onClick={() => act(() => removeAddedSessionPlugin(preset.id, plugin.id, scope), `已移除 ${plugin.title}`)}>{tUi("移除插件")}</button>}
                                    </div>
                                </details>
                            );
                        })}
                        {!installed.length && <p className="studio-plugin-empty">{tUi("没有匹配的会话插件。")}</p>}
                    </div>

                    <details className="studio-plugin-add">
                        <summary>
                            <span>{tUi("添加内置会话插件")}</span>
                            <span className="studio-plugin-add-count">{formatCount(available.length)}</span>
                            <ChevronDown size={13.5} strokeWidth={1.65} className="studio-plugin-chevron" aria-hidden />
                        </summary>
                        {available.map(plugin => (
                            <article key={plugin.id}>
                                <span><strong>{plugin.title}</strong><small>{plugin.description}</small></span>
                                <button type="button" disabled={session.sending} onClick={() => act(() => addSessionPlugin(preset.id, plugin.id, scope), `已添加 ${plugin.title}`)}>{tUi("添加")}</button>
                            </article>
                        ))}
                        {!available.length && <p className="studio-plugin-hint">{tUi("已包含全部可添加的内置插件。")}</p>}
                    </details>
                </>}
                <StudioHarnessPluginManager key={scope} scope={scope} refreshToken={refreshToken} query={query} open={adding} onClose={() => setAdding(false)} busy={session.sending} toolSteps={session.messages?.flatMap(message => message.toolSteps || [])} />
            </div>
        </div>
    </div>;
}

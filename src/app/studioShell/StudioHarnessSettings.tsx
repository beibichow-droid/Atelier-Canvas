import { Boxes, ChevronDown, ChevronRight, Cpu, Library, Network, Plus, Search, Settings2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { NodeParamDropdown, type NodeDropdownActive, type NodeParamOption } from '../../components/UI/NodeParamDropdown';
import { SettingsPreferenceRow } from '../../components/settings/SettingsPreferenceRow';
import { SettingsToggle } from '../../components/settings/SettingsToggle';
import { FeatureModeRow } from '../../components/canvasFeatures/canvasFeatureRows';
import './studioHarnessSettings.css';
import { apiConfigManager } from '../../config';
import { copyTextToClipboard } from '../../utils/copyTextToClipboard';
import { openSettingsPanel } from '../../utils/settingsStorageModalStore';
import { saveStudioHarnessSettings, useStudioHarnessSettings, type StudioHarnessSettings as Preferences } from '../../utils/studioHarnessSettings';
import { deleteCustomPreset, disabledSessionPlugins, listSessionPresetChoices, loadCustomPresets, loadStudioSessionPreset, resolveSessionPreset, saveCustomPreset, saveStudioSessionPreset, SESSION_PLUGINS, SESSION_PRESETS_CHANGED, sessionPluginAvailable, sessionPluginTools, sessionPresetPluginIds, setSessionPluginEnabled, type CustomSessionPreset } from '../../utils/sessionHarness';
import { SESSION_HARNESS_UPSTREAM_COMMIT, SESSION_HARNESS_UPSTREAM_PLUGINS } from '../../utils/sessionHarnessUpstream';
import { GitHubSourceLink } from '../../components/UI/GitHubSourceLink';
import { getChatModelLogoUrl } from '../../utils/chatModelLogo';
import { listStudioHomeChatModels } from './studioHomeChat';
import { contextWindowForModel } from './studioHarnessProgress';
import { readHarnessPluginConfig } from '../../utils/studioHarnessPlugins';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { StudioHarnessSkills } from './StudioHarnessSkills';
import { pickLocalSkillDirectory } from '../../utils/localSkillWorkspace';
import { useStudioContentTheme } from './studioContentTheme';

const TABS = [
    { id: 'general', title: '通用设置', icon: Settings2 },
    { id: 'models', title: '模型', icon: Cpu },
    { id: 'plugins', title: '内置插件', icon: Boxes },
    { id: 'skills', title: '技能', icon: Library },
    { id: 'presets', title: 'Agent 预设', icon: Network },
] as const;
type Tab = Exclude<typeof TABS[number]['id'], 'models'>;
const UPSTREAM_MIGRATION_LABELS = { adapted: '已适配', partial: '部分适配', unavailable: '未接入' } as const;
const UPSTREAM_DEFAULT_LABELS = { enabled: '上游默认启用', disabled: '上游默认停用', 'windows-only': '上游仅 Windows 启用', 'non-windows-only': '上游仅非 Windows 启用' } as const;
const GLOBAL_SERVICES = [
    ['llm', '复用当前 API / Codex 模型路由和密钥配置'],
    ['session', '对话、检查点和工具结果持久化'],
    ['token-meter', '服务实际用量、缓存读取与写入、上下文构成'],
    ['session-stats', '模型与工具计时、TTFT、输出速度'],
    ['permissions', '复用本地工具审批与工作区边界'],
    ['filesystem', '本机文件读写、原子修改、差异与撤销'],
    ['directory-picker', '本机工作区选择与工作区记录'],
    ['jobs-local', '后台进程、日志、停止与本地预览'],
    ['document-preview', '现有图片、Office、PDF 和代码预览'],
] as const;

export function StudioHarnessSettings({ scope, rootPath, value, modelId, busy, onChange, onClose, onCreateWithAgent }: { scope?: string; rootPath?: string; value: string; modelId: string; busy: boolean; onChange: (id: string) => void; onClose: () => void; onCreateWithAgent: () => void }) {
    useUiLanguage();
    const { isDark } = useStudioContentTheme();
    const harnessLogo = useMemo(() => getChatModelLogoUrl('deepseek', isDark), [isDark]);
    const settings = useStudioHarnessSettings();
    const [tab, setTab] = useState<Tab>('general');
    const [revision, setRevision] = useState(0);
    const [query, setQuery] = useState('');
    const [pluginPreset, setPluginPreset] = useState(value);
    const [sessionExpanded, setSessionExpanded] = useState(false);
    const [globalExpanded, setGlobalExpanded] = useState(false);
    const [upstreamExpanded, setUpstreamExpanded] = useState(false);
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const activeDropdownRef = useRef(activeDropdown);
    activeDropdownRef.current = activeDropdown;
    const [editing, setEditing] = useState<CustomSessionPreset | null>(null);
    const [error, setError] = useState('');
    const [configOpen, setConfigOpen] = useState(false);
    const dialog = useRef<HTMLDivElement>(null);
    const close = useRef<HTMLButtonElement>(null);
    const choices = useMemo(() => listSessionPresetChoices(), [revision]);
    const models = useMemo(() => listStudioHomeChatModels(), [revision]);
    const defaultPreset = loadStudioSessionPreset();
    const preset = resolveSessionPreset(pluginPreset);
    const disabled = disabledSessionPlugins(preset.id, scope);
    const search = query.trim().toLowerCase();
    const sessionPlugins = SESSION_PLUGINS.filter(plugin => sessionPresetPluginIds(preset.id, scope).includes(plugin.id));
    const matchingPlugins = sessionPlugins.filter(plugin => `${plugin.title} ${plugin.description} ${sessionPluginTools(plugin.id).join(' ')}`.toLowerCase().includes(search));
    const matchingServices = GLOBAL_SERVICES.filter(([name, description]) => `${name} ${description}`.toLowerCase().includes(search));
    const upstreamPreset = preset.id === 'ptc' ? 'ptc' : 'standard';
    const upstreamPlugins = SESSION_HARNESS_UPSTREAM_PLUGINS.filter(plugin => plugin.presets.includes(upstreamPreset));
    const matchingUpstream = upstreamPlugins.filter(plugin => `${plugin.id} ${plugin.title} ${plugin.description} ${plugin.migrationNote || ''} ${plugin.localPlugins?.join(' ') || ''} ${UPSTREAM_MIGRATION_LABELS[plugin.migration]}`.toLowerCase().includes(search));
    const dropdown = (label: string, selected: string, options: NodeParamOption[], onSelect: (next: string) => void, translateLabels = true) => (
        <NodeParamDropdown
            translateLabels={translateLabels}
            scopeId="studio-harness-settings"
            dropdownType={label}
            ariaLabel={tUi(label)}
            value={selected}
            options={options}
            isDark={isDark}
            activeDropdown={activeDropdown}
            setActiveDropdown={setActiveDropdown}
            onSelect={onSelect}
            menuPlacement="auto"
            menuZIndex={100060}
            maxMenuHeight={280}
            className="studio-harness-setting-dropdown"
            menuClassName="studio-harness-settings-menu"
        />
    );
    const update = (patch: Partial<Preferences>) => { try { saveStudioHarnessSettings(patch); setError(''); } catch (error) { setError(error instanceof Error ? error.message : '设置保存失败'); } };
    useEffect(() => {
        const refresh = () => setRevision(value => value + 1);
        window.addEventListener(SESSION_PRESETS_CHANGED, refresh);
        const unsubscribe = apiConfigManager.subscribe(refresh);
        return () => { window.removeEventListener(SESSION_PRESETS_CHANGED, refresh); unsubscribe(); };
    }, []);
    useEffect(() => {
        const previous = document.activeElement as HTMLElement | null;
        close.current?.focus();
        const key = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                if (activeDropdownRef.current) {
                    dialog.current?.querySelector<HTMLButtonElement>('button[aria-expanded=true]')?.focus();
                    setActiveDropdown(null);
                } else onClose();
                return;
            }
            if (event.key !== 'Tab') return;
            const nodes = [...Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), a[href]') || []), ...Array.from(document.querySelectorAll<HTMLElement>('.studio-harness-settings-menu button:not(:disabled)'))].filter(node => node.getClientRects().length > 0);
            const first = nodes[0], last = nodes[nodes.length - 1];
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        };
        document.addEventListener('keydown', key);
        return () => { document.removeEventListener('keydown', key); previous?.focus(); };
    }, [onClose]);
    const act = (callback: () => void) => { try { callback(); setError(''); } catch (error) { setError(error instanceof Error ? error.message : '操作失败'); } };
    const selectedModel = models.find(model => model.id === modelId);
    const pageTitle = configOpen ? '当前配置' : TABS.find(item => item.id === tab)?.title || '通用设置';
    const exported = JSON.stringify({ settings, defaultPreset, pluginConfig: readHarnessPluginConfig(scope || ''), presets: choices.map(choice => ({ ...choice, plugins: sessionPresetPluginIds(choice.id, scope), disabledPlugins: disabledSessionPlugins(choice.id, scope) })) }, null, 2);

    return createPortal(
        <div
            className="sketch-modal-overlay sketch-modal-enter settings-workspace-overlay studio-harness-settings-overlay fixed inset-0 flex items-center justify-center"
            onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}
        >
            <div
                ref={dialog}
                className={`sketch-modal sketch-modal-enter settings-workspace studio-harness-workspace${isDark ? ' sketch-modal-dark settings-workspace-dark' : ''}`}
                role="dialog"
                aria-modal="true"
                aria-labelledby="studio-harness-settings-title"
            >
                <aside className="settings-workspace-sidebar">
                    <div className="settings-workspace-brand studio-harness-workspace-brand">
                        {harnessLogo ? (
                            <span
                                className={`model-brand-logo ${isDark ? 'model-brand-logo--dark' : 'model-brand-logo--light'} studio-harness-workspace-logo`}
                                style={{ ['--model-brand-logo' as string]: `url(${JSON.stringify(harnessLogo)})` }}
                                aria-hidden
                            />
                        ) : null}
                        <span>DeepSeek Harness</span>
                    </div>
                    <nav className="settings-workspace-nav" aria-label={tUi("对话设置分类")}>
                        {TABS.map(item => {
                            const active = !configOpen && tab === item.id;
                            return (
                                <button
                                    key={item.id}
                                    type="button"
                                    className={`settings-workspace-nav-item${active ? ' is-active' : ''}`}
                                    aria-current={active ? 'page' : undefined}
                                    onClick={() => {
                                        if (item.id === 'models') { onClose(); openSettingsPanel('Chat'); return; }
                                        setActiveDropdown(null);
                                        setTab(item.id);
                                        setConfigOpen(false);
                                        setError('');
                                    }}
                                >
                                    <span className="settings-workspace-nav-icon"><item.icon size={15} strokeWidth={1.75} /></span>
                                    <span className="settings-workspace-nav-label">{tUi(item.title)}</span>
                                </button>
                            );
                        })}
                    </nav>
                    <GitHubSourceLink className="studio-harness-workspace-github" repository="deepseek-ai/deepseek-harness" />
                </aside>
                <section className="settings-workspace-main">
                    <header className="settings-workspace-header">
                        <h2 id="studio-harness-settings-title" className="settings-workspace-page-title">{tUi(pageTitle)}</h2>
                        <div className="studio-harness-workspace-header-actions">
                            <div className="settings-mode-pills">
                                <button
                                    type="button"
                                    className={`settings-pill-btn${configOpen ? ' is-active' : ''}`}
                                    aria-pressed={configOpen}
                                    onClick={() => { setActiveDropdown(null); setConfigOpen(value => !value); }}
                                >
                                    {tUi("查看配置")}
                                </button>
                            </div>
                            <button
                                ref={close}
                                type="button"
                                className={`settings-workspace-close${isDark ? ' is-dark' : ''}`}
                                aria-label={tUi("关闭对话设置")}
                                title={tUi("关闭对话设置")}
                                onClick={onClose}
                            >
                                <X size={16} strokeWidth={1.75} />
                            </button>
                        </div>
                    </header>
                    <main className="settings-workspace-body hide-scrollbar">
                        {error && <p role="alert" className="studio-harness-error">{error}</p>}
                        {configOpen ? (
                            <>
                                <p className="studio-harness-lead">{tUi("这里包含对话偏好和预设组合，不包含模型密钥。")}</p>
                                <textarea aria-label={tUi("Harness 配置 JSON")} className="studio-harness-config" readOnly value={exported} />
                                <div className="settings-mode-pills studio-harness-config-actions">
                                    <button type="button" className="settings-pill-btn" onClick={() => { void copyTextToClipboard(exported).catch(() => setError('复制失败')); }}>
                                        {tUi("复制配置")}
                                    </button>
                                </div>
                            </>
                        ) : tab === 'general' ? (
                            <>
                                <p className="studio-harness-lead">{tUi("仅影响首页 Harness 对话。")}</p>
                                <div className="studio-harness-group">
                                    <SettingsPreferenceRow
                                        title={tUi('新工作区保存位置')}
                                        description={settings.workspaceParent || tUi('默认保存到文档中的 Atelier 工作区；已有工作区不移动')}
                                        action={
                                            <div className="settings-mode-pills">
                                                <button
                                                    type="button"
                                                    className="settings-pill-btn"
                                                    onClick={() => { void pickLocalSkillDirectory().then(path => { if (path) update({ workspaceParent: path }); }).catch(error => setError(String(error))); }}
                                                >
                                                    {tUi('选择文件夹')}
                                                </button>
                                                {settings.workspaceParent && (
                                                    <button
                                                        type="button"
                                                        className="settings-pill-btn"
                                                        onClick={() => update({ workspaceParent: '' })}
                                                    >
                                                        {tUi('恢复默认')}
                                                    </button>
                                                )}
                                            </div>
                                        }
                                    />
                                    <FeatureModeRow
                                        title={tUi("工作步骤展示")}
                                        description={tUi("选择希望看到多少工具调用细节")}
                                        value={settings.transcriptView}
                                        options={[
                                            { id: 'compact', label: tUi('简洁') },
                                            { id: 'standard', label: tUi('标准') },
                                            { id: 'detailed', label: tUi('详细') },
                                            { id: 'verbose', label: tUi('完整') },
                                        ]}
                                        onChange={next => update({ transcriptView: next as Preferences['transcriptView'] })}
                                    />
                                    <SettingsPreferenceRow
                                        title={tUi("显示代码工作视图")}
                                        description={tUi("显示本轮文件差异、撤销和预设组合")}
                                        action={
                                            <SettingsToggle
                                                label={tUi("显示代码工作视图")}
                                                checked={settings.showCode}
                                                onChange={next => update({ showCode: next })}
                                            />
                                        }
                                    />
                                </div>
                                <div className="studio-harness-group">
                                    <FeatureModeRow
                                        title={tUi("快捷键")}
                                        description={tUi(settings.sendKey === 'enter' ? 'Shift+Enter 换行，Ctrl/Cmd+Enter 使用另一种繁忙发送行为' : 'Enter 换行，Ctrl/Cmd+Enter 发送，Ctrl/Cmd+Alt+Enter 使用另一种繁忙行为')}
                                        value={settings.sendKey}
                                        options={[
                                            { id: 'enter', label: tUi('Enter 发送') },
                                            { id: 'ctrl-enter', label: tUi('Ctrl/Cmd+Enter 发送') },
                                        ]}
                                        onChange={next => update({ sendKey: next as Preferences['sendKey'] })}
                                    />
                                    <FeatureModeRow
                                        title={tUi("网页链接默认打开方式")}
                                        description={tUi("对话中网页链接的打开位置")}
                                        value={settings.linkOpening}
                                        options={[
                                            { id: 'sidebar', label: tUi('应用内侧边预览') },
                                            { id: 'external', label: tUi('外部浏览器') },
                                        ]}
                                        onChange={next => update({ linkOpening: next as Preferences['linkOpening'] })}
                                    />
                                    <FeatureModeRow
                                        title={tUi("繁忙时的发送行为")}
                                        description={tUi(settings.sendKey === 'enter' ? '任务运行时可追加要求；Ctrl/Cmd+Enter 使用另一种行为' : '任务运行时可追加要求；Ctrl/Cmd+Alt+Enter 使用另一种行为')}
                                        value={settings.busySend}
                                        options={[
                                            { id: 'queue', label: tUi('并入当前任务') },
                                            { id: 'interrupt', label: tUi('停止当前轮并发送') },
                                        ]}
                                        onChange={next => update({ busySend: next as Preferences['busySend'] })}
                                    />
                                    <FeatureModeRow
                                        title={tUi("性能与用量")}
                                        description={tUi("会话统计的显示详细程度")}
                                        value={settings.performanceUsage}
                                        options={[
                                            { id: 'detailed', label: tUi('详细') },
                                            { id: 'compact', label: tUi('简洁') },
                                        ]}
                                        onChange={next => update({ performanceUsage: next as Preferences['performanceUsage'] })}
                                    />
                                </div>
                                <div className="studio-harness-group">
                                    <SettingsPreferenceRow
                                        title={tUi("压缩会话上下文")}
                                        description={tUi("保留任务和原始执行记录；输入 /compact 手动压缩")}
                                        action={<code className="studio-harness-code-badge">/compact</code>}
                                    />
                                    <SettingsPreferenceRow
                                        title={tUi("持续目标")}
                                        description={tUi("输入 /goal 加目标正文创建，重开对话后需确认继续")}
                                        action={<code className="studio-harness-code-badge">/goal 目标正文</code>}
                                    />
                                </div>
                                <div className="studio-harness-group">
                                    <SettingsPreferenceRow
                                        title={tUi("当前模型的上下文窗口")}
                                        description={tUi("填实际容量；之后的调用生效，清空后采用已有模型信息")}
                                        action={
                                            <div className="studio-harness-number-field">
                                                <input
                                                    type="number"
                                                    aria-label={tUi("上下文窗口 tokens")}
                                                    min={1024}
                                                    max={10000000}
                                                    placeholder={String(selectedModel?.chatCapabilities?.contextWindow || contextWindowForModel(selectedModel?.modelName || modelId) || '未声明')}
                                                    value={settings.contextWindows[modelId] || ''}
                                                    onChange={event => {
                                                        const windows = { ...settings.contextWindows };
                                                        const size = Number(event.target.value);
                                                        if (size) windows[modelId] = size;
                                                        else delete windows[modelId];
                                                        update({ contextWindows: windows });
                                                    }}
                                                />
                                                <span>tok</span>
                                            </div>
                                        }
                                    />
                                    {selectedModel && (['images', 'videos'] as const).map(field => (
                                        <FeatureModeRow
                                            key={field}
                                            title={tUi(field === 'images' ? '当前模型的图片输入' : '当前模型的视频输入')}
                                            description={tUi("按当前渠道的能力设置；自动沿用模型配置，不进行付费探测。")}
                                            value={settings.inputCapabilities[modelId]?.[field] === undefined ? 'auto' : String(settings.inputCapabilities[modelId][field])}
                                            options={[
                                                { id: 'auto', label: tUi('自动') },
                                                { id: 'true', label: tUi('支持') },
                                                { id: 'false', label: tUi('不支持') },
                                            ]}
                                            onChange={next => {
                                                const capabilities = { ...settings.inputCapabilities[modelId] };
                                                if (next === 'auto') delete capabilities[field];
                                                else capabilities[field] = next === 'true';
                                                update({ inputCapabilities: { ...settings.inputCapabilities, [modelId]: capabilities } });
                                            }}
                                        />
                                    ))}
                                </div>
                            </>
                        ) : tab === 'skills' ? (
                            <StudioHarnessSkills rootPath={rootPath} busy={busy} />
                        ) : tab === 'plugins' ? (
                            <>
                                <p className="studio-harness-lead">{tUi("查看已接入的工具和宿主服务，预设定义可复用，插件启停仅保存到当前对话。")}</p>
                                <label className="studio-harness-search"><Search size={15} /><input aria-label={tUi("搜索插件")} placeholder={tUi("搜索插件")} value={query} onChange={event => setQuery(event.target.value)} /></label>
                                <section className="studio-harness-plugin-section">
                                    <div className="studio-harness-section-heading">
                                        <button type="button" aria-expanded={sessionExpanded || !!search} aria-controls="studio-harness-session-plugins" onClick={() => setSessionExpanded(open => !open)}>
                                            <ChevronRight size={14} strokeWidth={1.75} className={sessionExpanded || search ? 'is-expanded' : ''} />
                                            {tUi("会话插件")}
                                        </button>
                                        {dropdown('查看预设插件', preset.id, choices.map(choice => ({ value: choice.id, label: `${choice.builtin ? tUi(choice.title) : choice.title}${choice.id === defaultPreset ? tUi('（默认）') : ''}` })), setPluginPreset, false)}
                                    </div>
                                    <p>{tUi("由 Agent 预设按会话组成 · ")}{sessionPlugins.length}{tUi(" 个 · 已启用 ")}{sessionPlugins.filter(plugin => sessionPluginAvailable(plugin.id) && !disabled.includes(plugin.id)).length}{tUi(" 个")}</p>
                                    {(sessionExpanded || search) && (
                                        <div id="studio-harness-session-plugins" className="studio-harness-plugin-grid">
                                            {matchingPlugins.map(plugin => (
                                                <details key={plugin.id}>
                                                    <summary>
                                                        <span className="studio-harness-plugin-description"><strong>{plugin.title}</strong><p>{plugin.description}</p></span>
                                                        <span>{!sessionPluginAvailable(plugin.id) ? tUi("当前系统未启用") : disabled.includes(plugin.id) ? tUi("已停用") : tUi("已启用")}</span>
                                                        <ChevronDown size={12} />
                                                    </summary>
                                                    <code>{sessionPluginTools(plugin.id).join(', ') || '会话服务'}</code>
                                                    <label><input type="checkbox" checked={!disabled.includes(plugin.id) && sessionPluginAvailable(plugin.id)} disabled={!sessionPluginAvailable(plugin.id) || busy || plugin.id === 'persona'} onChange={event => act(() => setSessionPluginEnabled(preset.id, plugin.id, event.target.checked, scope))} />{tUi("在当前对话中启用")}</label>
                                                </details>
                                            ))}
                                            {matchingPlugins.length === 0 && <p>{tUi("没有匹配的会话插件")}</p>}
                                        </div>
                                    )}
                                </section>
                                <section className="studio-harness-plugin-section">
                                    <div className="studio-harness-section-heading">
                                        <button type="button" aria-expanded={globalExpanded || !!search} aria-controls="studio-harness-global-services" onClick={() => setGlobalExpanded(open => !open)}>
                                            <ChevronRight size={14} strokeWidth={1.75} className={globalExpanded || search ? 'is-expanded' : ''} />
                                            {tUi("全局服务")}
                                        </button>
                                    </div>
                                    <p>{tUi("系统与所有会话共用 · ")}{GLOBAL_SERVICES.length}{tUi(" 个 · 由画布宿主提供")}</p>
                                    {(globalExpanded || search) && (
                                        <div id="studio-harness-global-services" className="studio-harness-plugin-grid">
                                            {matchingServices.map(([name, description]) => (
                                                <article key={name}><strong>{name}</strong><p>{description}</p><small>{tUi("宿主服务")}</small></article>
                                            ))}
                                            {matchingServices.length === 0 && <p>{tUi("没有匹配的全局服务")}</p>}
                                        </div>
                                    )}
                                </section>
                                <section className="studio-harness-plugin-section">
                                    <div className="studio-harness-section-heading">
                                        <button type="button" aria-expanded={upstreamExpanded || !!search} aria-controls="studio-harness-upstream-plugins" onClick={() => setUpstreamExpanded(open => !open)}>
                                            <ChevronRight size={14} strokeWidth={1.75} className={upstreamExpanded || search ? 'is-expanded' : ''} />
                                            {tUi("上游插件对照")}
                                        </button>
                                    </div>
                                    <p>{tUi("上游")}{upstreamPreset === 'ptc' ? ' PTC ' : tUi("标准")}{tUi("模式 · ")}{upstreamPlugins.length}{tUi(" 个 · 已适配 ")}{upstreamPlugins.filter(plugin => plugin.migration === 'adapted').length}{tUi(" 个 · 部分适配 ")}{upstreamPlugins.filter(plugin => plugin.migration === 'partial').length}{tUi(" 个 · 未接入 ")}{upstreamPlugins.filter(plugin => plugin.migration === 'unavailable').length}{tUi(" 个")}</p>
                                    <p>{tUi("以下为能力对照，不参与启用控制。对照版本 ")}{SESSION_HARNESS_UPSTREAM_COMMIT.slice(0, 7)}</p>
                                    {(upstreamExpanded || search) && (
                                        <div id="studio-harness-upstream-plugins" className="studio-harness-plugin-grid">
                                            {matchingUpstream.map(plugin => (
                                                <article key={plugin.id}>
                                                    <div className="studio-harness-upstream-heading"><strong>{plugin.title}</strong><span data-migration={plugin.migration}>{tUi(UPSTREAM_MIGRATION_LABELS[plugin.migration])}</span></div>
                                                    <p>{plugin.description}</p>
                                                    <small>{plugin.defaultStatus[upstreamPreset] ? UPSTREAM_DEFAULT_LABELS[plugin.defaultStatus[upstreamPreset]!] : tUi("上游默认状态未声明")}</small>
                                                    {plugin.localPlugins?.length ? <p className="studio-harness-upstream-mapping">{tUi("当前映射：")}<code>{plugin.localPlugins.join(', ')}</code></p> : null}
                                                    {plugin.migrationNote && <p>{plugin.migrationNote}</p>}
                                                </article>
                                            ))}
                                            {matchingUpstream.length === 0 && <p>{tUi("没有匹配的上游插件")}</p>}
                                        </div>
                                    )}
                                </section>
                            </>
                        ) : (
                            <>
                                <p className="studio-harness-lead">{tUi("选择 Agent 的工具和工作方式。切换作用于当前对话，新任务使用单独设置的默认预设。")}</p>
                                <div className="studio-harness-preset-grid">
                                    {choices.map(choice => (
                                        <article key={choice.id} className={choice.id === value ? 'is-active' : ''}>
                                            <button type="button" disabled={busy} aria-pressed={choice.id === value} onClick={() => onChange(choice.id)}>
                                                <strong>{choice.builtin ? tUi(choice.title) : choice.title}</strong>
                                                <em>{choice.id === defaultPreset ? tUi("新任务默认") : choice.builtin ? tUi("内置") : tUi("自定义")}</em>
                                                <code>{choice.id.replace('custom:', '')}</code>
                                            </button>
                                            <p>{choice.builtin ? tUi(choice.description) : choice.description}</p>
                                            <footer>
                                                <button type="button" disabled={busy || choice.id === defaultPreset} onClick={() => act(() => { saveStudioSessionPreset(choice.id); })}>{tUi("设为默认")}</button>
                                                <button type="button" onClick={() => { setPluginPreset(choice.id); setTab('plugins'); }}>{tUi("配置插件")}</button>
                                                {!choice.builtin && (
                                                    <>
                                                        <button type="button" disabled={busy} onClick={() => setEditing(loadCustomPresets().find(item => `custom:${item.id}` === choice.id) || null)}>{tUi("编辑")}</button>
                                                        <button type="button" disabled={busy} onClick={() => act(() => { deleteCustomPreset(choice.id); if (value === choice.id) onChange('standard'); })}>{tUi("删除")}</button>
                                                    </>
                                                )}
                                            </footer>
                                        </article>
                                    ))}
                                </div>
                                <h3 className="studio-harness-subheading">{tUi("自定义")}</h3>
                                <div className="studio-harness-add-group">
                                    <button type="button" className="studio-harness-add" disabled={busy} onClick={() => setEditing({ id: '', title: '', description: '', instructions: '', plugins: resolveSessionPreset('standard').plugins })}><Plus size={15} />{tUi("创建自定义预设")}</button>
                                    <button type="button" className="studio-harness-add" disabled={busy} onClick={onCreateWithAgent}><Plus size={15} />{tUi("让 Agent 帮我创建预设模式")}</button>
                                </div>
                                {editing && (
                                    <form className="studio-harness-preset-editor" onSubmit={event => { event.preventDefault(); act(() => { saveCustomPreset(editing); setEditing(null); }); }}>
                                        <label>{tUi("预设 ID")}<input aria-label={tUi("自定义预设 ID")} required pattern="[a-z0-9-]{2,32}" value={editing.id} onChange={event => setEditing({ ...editing, id: event.target.value })} /></label>
                                        <label>{tUi("名称")}<input aria-label={tUi("自定义预设名称")} required maxLength={40} value={editing.title} onChange={event => setEditing({ ...editing, title: event.target.value })} /></label>
                                        <label>{tUi("说明")}<input maxLength={180} value={editing.description} onChange={event => setEditing({ ...editing, description: event.target.value })} /></label>
                                        <label>{tUi("补充指令")}<textarea maxLength={12000} value={editing.instructions || ''} onChange={event => setEditing({ ...editing, instructions: event.target.value })} /></label>
                                        <fieldset><legend>{tUi("会话插件")}</legend>{SESSION_PLUGINS.map(plugin => <label key={plugin.id}><input type="checkbox" checked={editing.plugins.includes(plugin.id)} disabled={plugin.id === 'persona'} onChange={event => setEditing({ ...editing, plugins: event.target.checked ? [...editing.plugins, plugin.id] : editing.plugins.filter(id => id !== plugin.id) })} />{plugin.title}</label>)}</fieldset>
                                        <div><button type="button" className="settings-pill-btn" onClick={() => setEditing(null)}>{tUi("取消")}</button><button type="submit" className="settings-pill-btn studio-harness-primary-btn">{tUi("保存预设")}</button></div>
                                    </form>
                                )}
                            </>
                        )}
                    </main>
                </section>
            </div>
        </div>,
        document.body,
    );
}

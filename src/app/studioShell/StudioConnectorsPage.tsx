import { useEffect, useRef, useState } from 'react';
import {
    AlertCircle,
    ArrowUpRight,
    Box,
    Check,
    ChevronDown,
    Clock,
    Copy,
    Download,
    FileText,
    Film,
    FolderKanban,
    Gamepad2,
    Layers,
    Link2,
    Loader2,
    MoreHorizontal,
    PenTool,
    Plus,
    RefreshCw,
    ScanEye,
    Search,
    Sparkles,
    X,
} from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { hasNativeShell } from '../../utils/qdmCli';
import type { AppConnector, AppConnectorPlugin, AppConnectorResult } from '../../utils/appConnector';
import {
    STUDIO_CONNECTOR_CATEGORIES,
    STUDIO_CONNECTORS,
    type StudioConnector,
    type StudioConnectorCategory,
    type StudioConnectorExample,
} from './studioConnectorCatalog';
import { ConnectorMonoIcon } from '../../components/UI/ConnectorMonoIcons';
import { tryStudioConnectorInChat } from './studioConnectorChat';
import { useStudioContentTheme } from './studioContentTheme';
import windowIcon from '../../assets/window-icon.png';
import './studioConnectors.css';

type Connection = {
    available: boolean;
    desktop: boolean;
    enabled: boolean;
    connected: boolean;
    busy: boolean;
    /** 正在读取宿主软件与插件状态。 */
    checking: boolean;
    installing: boolean;
    error: string;
    label: string;
    detail: string;
    /** 软件本体是否找到；未检测时为 undefined。 */
    appFound?: boolean;
    executable: string;
    /** 宿主内桥接件；null 表示不需要插件。 */
    plugin: AppConnectorPlugin | null;
    connect: () => Promise<boolean>;
    disconnect: () => void;
    refresh: () => void;
    install: () => Promise<void>;
};

type FilterTab = 'all' | StudioConnectorCategory | 'connected';
type StatusTone = 'connected' | 'waiting' | 'error' | 'soon' | 'idle';

const COMING_SOON: Connection = {
    available: false, desktop: false, enabled: false, connected: false, busy: false, checking: false, installing: false, error: '', label: '即将支持', detail: '',
    executable: '', plugin: null, connect: async () => false, disconnect: () => {}, refresh: () => {}, install: async () => {},
};

const message = (reason: unknown) => reason instanceof Error ? reason.message : String(reason);

function statusToneOf(connection: Connection): StatusTone {
    if (connection.connected) return 'connected';
    if (!connection.available) return 'soon';
    if (connection.label === '未安装' || connection.label === '连接失败') return 'error';
    if (['已停用', '插件未安装', '等待软件启动', '待检查连接'].includes(connection.label)) return 'waiting';
    return 'idle';
}

function connectionModeLabel(connector: StudioConnector): string {
    if (!connector.runtime) return '即将支持';
    if (connector.runtime.setup?.field === 'token') return '令牌直连';
    if (connector.runtime.setup?.field === 'projectPath') return '工程桥接';
    if (connector.runtime.plugin) return '需桥接插件';
    return '免插件';
}

function skillIconFor(name: string) {
    if (name.includes('预览') || name.includes('检查')) return ScanEye;
    if (name.includes('分层') || name.includes('整理')) return Layers;
    if (name.includes('矢量')) return PenTool;
    if (name.includes('动态')) return Film;
    if (name.includes('场景') || name.includes('关卡')) return Box;
    if (name.includes('资产')) return FolderKanban;
    if (name.includes('原型')) return Gamepad2;
    return Sparkles;
}

/** 连接状态机：未安装 → 插件未安装 → 等待软件启动 → 正在检测 → 已连接 / 已停用 / 连接失败。 */
function useAppConnection(runtime: AppConnector): Connection {
    const [enabled, setEnabled] = useState(runtime.enabled);
    const [status, setStatus] = useState<AppConnectorResult | null>(null);
    const [busy, setBusy] = useState(false);
    const [checking, setChecking] = useState(false);
    const [installing, setInstalling] = useState(false);
    const [error, setError] = useState('');
    const [version, setVersion] = useState(0);
    const desktop = hasNativeShell();
    // 设置（路径 / 工程 / 令牌）变化也会触发重新检测。
    useEffect(() => runtime.subscribe(() => { setEnabled(runtime.enabled()); setVersion(value => value + 1); }), [runtime]);
    useEffect(() => {
        if (!desktop) return;
        let current = true;
        setChecking(true);
        void runtime.command('status').then(async result => {
            if (!current) return;
            setStatus(result);
            if (result.running && runtime.enabled() && result.plugin?.installed !== false) {
                const inspected = await runtime.command('inspect');
                if (current) setStatus({ ...result, ...inspected });
            }
        }).catch(reason => { if (current) setError(message(reason)); })
            .finally(() => { if (current) setChecking(false); });
        return () => { current = false; };
    }, [desktop, runtime, version]);
    // 插件已装、软件还没打开时定期复查，桥接上线后自动更新状态。
    const waitingForBridge = Boolean(desktop && status?.plugin?.installed && status.running === false);
    useEffect(() => {
        if (!waitingForBridge) return;
        const timer = window.setTimeout(() => setVersion(value => value + 1), 3000);
        return () => window.clearTimeout(timer);
    }, [waitingForBridge, status]);
    const connect = async () => {
        setBusy(true); setError('');
        try { const result = await runtime.command('connect'); setStatus(previous => ({ ...previous, ...result })); runtime.setEnabled(true); return true; }
        catch (reason) { runtime.setEnabled(false); setError(message(reason)); return false; }
        finally { setBusy(false); }
    };
    const install = async () => {
        setInstalling(true); setError('');
        try { setStatus(await runtime.command('install')); }
        catch (reason) { setError(message(reason)); }
        finally { setInstalling(false); }
    };
    const plugin = status?.plugin ?? null;
    const label = !desktop ? '需要桌面应用'
        : installing ? '正在安装插件…'
            : busy ? '正在连接…'
                : status?.state ? enabled ? '已连接' : '已停用'
                    : checking && !status ? '正在检测…'
                        : status?.installed === false ? '未安装'
                            : plugin && !plugin.installed ? '插件未安装'
                                : status?.running === false ? '等待软件启动'
                                    : error ? '连接失败'
                                        : enabled ? '待检查连接' : '未连接';
    const detail = status?.state ? `${runtime.name} ${status.state.version} · ${runtime.activeDocumentLabel(status.state) || tUi('尚未打开文档')}` : '';
    return {
        available: true, desktop, enabled, connected: Boolean(enabled && status?.state), busy, checking, installing, error, label, detail,
        appFound: status?.installed, executable: status?.executable || '', plugin,
        connect, disconnect: () => runtime.setEnabled(false), refresh: () => { setError(''); setVersion(value => value + 1); }, install,
    };
}

// 运行时连接器列表固定不变，按顺序调用 hook 是安全的。
const RUNTIME_CONNECTORS = STUDIO_CONNECTORS.filter(item => item.runtime);
function useConnections(): Record<string, Connection> {
    const connections: Record<string, Connection> = {};
    for (const item of RUNTIME_CONNECTORS) connections[item.id] = useAppConnection(item.runtime!); // eslint-disable-line react-hooks/rules-of-hooks
    return connections;
}

function StatusPill({ connection, compact = false }: { connection: Connection; compact?: boolean }) {
    const tone = statusToneOf(connection);
    const spinning = connection.busy || connection.installing || (connection.checking && !connection.connected && connection.label === '正在检测…');
    const failed = tone === 'error' && connection.label === '连接失败';
    return <span className={`studio-connector-status is-${tone}${compact ? ' is-compact' : ''}`} role="status">
        {spinning ? <Loader2 size={10} className="studio-connector-loading" aria-hidden /> : failed ? <AlertCircle size={10.5} strokeWidth={1.8} aria-hidden /> : <i aria-hidden />}
        <span>{tUi(connection.label)}</span>
    </span>;
}

function MentionBadge({ mention, copyable = false }: { mention: string; copyable?: boolean }) {
    const [copied, setCopied] = useState(false);
    useEffect(() => {
        if (!copied) return;
        const timer = window.setTimeout(() => setCopied(false), 1600);
        return () => window.clearTimeout(timer);
    }, [copied]);
    if (!copyable) return <span className="studio-connector-mention">{mention}</span>;
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(mention);
            setCopied(true);
        } catch {
            // Clipboard may be unavailable in restricted contexts.
        }
    };
    return <button type="button" className={`studio-connector-mention is-copyable${copied ? ' is-copied' : ''}`} title={tUi('复制 {0}', mention)} onClick={() => void copy()}>
        <span>{copied ? tUi('已复制') : mention}</span>
        {copied ? <Check size={11} strokeWidth={2.2} aria-hidden /> : <Copy size={10.5} strokeWidth={1.7} aria-hidden />}
    </button>;
}

function ConnectorCard({ connector, connection, onOpen }: { connector: StudioConnector; connection: Connection; onOpen: () => void }) {
    const [menu, setMenu] = useState(false);
    const tone = statusToneOf(connection);
    const mode = connectionModeLabel(connector);
    useEffect(() => {
        if (!menu) return;
        const close = () => setMenu(false);
        window.addEventListener('pointerdown', close);
        return () => window.removeEventListener('pointerdown', close);
    }, [menu]);
    return <article
        className={`studio-connector-card is-${tone}${connection.available ? '' : ' is-soon'}${menu ? ' has-menu' : ''}`}
    >
        <button type="button" className="studio-connector-card-open" aria-label={tUi('查看 {0} 详情', connector.name)} onClick={onOpen} />
        <div className="studio-connector-card-top">
            <span className="studio-connector-card-icon"><ConnectorMonoIcon id={connector.id} size={24} /></span>
            {!connection.available ? null : connection.enabled ? <div className="studio-connector-card-actions" onPointerDown={event => event.stopPropagation()}>
                <button type="button" className="studio-connector-icon-button" aria-label={tUi('更多操作')} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(open => !open)}><MoreHorizontal size={15} /></button>
                {menu && <div className="studio-connector-menu" role="menu">
                    <button type="button" role="menuitem" disabled={connection.busy} onClick={() => { setMenu(false); void connection.connect(); }}>{tUi('重新连接')}</button>
                    <button type="button" role="menuitem" onClick={() => { setMenu(false); connection.disconnect(); }}>{tUi('断开')}</button>
                </div>}
            </div> : <button type="button" className="studio-connector-icon-button is-add" aria-label={tUi('连接 {0}', connector.name)} onClick={onOpen}><Plus size={15} strokeWidth={1.7} /></button>}
        </div>
        <div className="studio-connector-card-body">
            <div className="studio-connector-card-heading">
                <h3>{connector.name}</h3>
                <span className="studio-connector-mode-text">{tUi(mode)}</span>
            </div>
            <p>{tUi(connector.description)}</p>
        </div>
        <footer className="studio-connector-card-footer">
            <StatusPill connection={connection} compact />
            {connector.runtime ? <MentionBadge mention={connector.runtime.mention} /> : null}
        </footer>
    </article>;
}

function useSetupMissing(connector: StudioConnector): boolean {
    const runtime = connector.runtime;
    const [missing, setMissing] = useState(() => Boolean(runtime?.setup?.required && !runtime.readSetup()));
    useEffect(() => runtime?.subscribe(() => setMissing(Boolean(runtime.setup?.required && !runtime.readSetup()))), [runtime]);
    return missing;
}

/** 连接前的设置：软件路径（可选）或 Figma 令牌 / 工程路径（必填），只保存在本机。 */
function ConnectorSetupField({ runtime, disabled }: { runtime: AppConnector; disabled: boolean }) {
    const setup = runtime.setup!;
    const [value, setValue] = useState(runtime.readSetup);
    const saved = value.trim() === runtime.readSetup();
    return <form className="studio-connector-setup" onSubmit={event => { event.preventDefault(); runtime.writeSetup(value); }}>
        <label htmlFor={`studio-connector-setup-${runtime.id}`}>{tUi(setup.label)}</label>
        <div className="studio-connector-setup-row">
            <input id={`studio-connector-setup-${runtime.id}`} type={setup.secret ? 'password' : 'text'} autoComplete="off" spellCheck={false} value={value} placeholder={setup.placeholder} disabled={disabled} onChange={event => setValue(event.target.value)} />
            <button type="submit" className="studio-connector-secondary" disabled={disabled || saved}>{tUi(saved && value.trim() ? '已保存' : '保存')}</button>
        </div>
        <p>{tUi(setup.help)}</p>
    </form>;
}

function OptionalPathToggle({ runtime, disabled, autoOpen }: { runtime: AppConnector; disabled: boolean; autoOpen: boolean }) {
    const [expanded, setExpanded] = useState(() => autoOpen || Boolean(runtime.readSetup()));
    useEffect(() => {
        if (autoOpen || runtime.readSetup()) setExpanded(true);
    }, [autoOpen, runtime]);
    if (expanded) return <ConnectorSetupField runtime={runtime} disabled={disabled} />;
    return <button type="button" className="studio-connector-path-toggle" disabled={disabled} onClick={() => setExpanded(true)}>
        <ChevronDown size={12} strokeWidth={1.8} aria-hidden />
        <span>{tUi('自定义程序路径')}</span>
    </button>;
}

type StepDotTone = 'done' | 'waiting' | 'error' | 'idle';

function StepState({ tone, text }: { tone: StepDotTone; text: string }) {
    return <span className={`studio-connector-step-state is-${tone}`}>
        {tone === 'done' ? <Check size={10.5} strokeWidth={2.3} aria-hidden /> : <i aria-hidden />}
        <span>{tUi(text)}</span>
    </span>;
}

/** 与宿主软件建立连接前的准备：无插件软件走极简检测视图；有插件 / 权限要求时显示清晰时间线步骤。 */
function ConnectorSetupSteps({ connector, connection }: { connector: StudioConnector; connection: Connection }) {
    const runtime = connector.runtime!;
    const plugin = connection.plugin;
    const pluginName = plugin?.name || runtime.plugin;
    const appName = connector.apps[0]?.name || connector.name;
    const cloud = runtime.setup?.field === 'token';
    const optionalPath = Boolean(runtime.setup && !runtime.setup.required && runtime.setup.field === 'executablePath');
    const found = cloud ? Boolean(runtime.readSetup()) : connection.appFound === true;
    const waiting = !cloud && found && connection.label === '等待软件启动';
    const step1Tone: StepDotTone = cloud ? (found ? 'done' : 'waiting')
        : connection.appFound === false ? 'error'
            : waiting ? 'waiting'
                : found ? 'done'
                    : 'idle';
    const step1Text = cloud ? (found ? '已保存' : '未填写')
        : connection.appFound === false ? '未找到软件'
            : waiting ? '等待软件启动'
                : '已找到';
    const step1Headline = cloud
        ? tUi('准备 {0} 令牌', connector.name)
        : !connection.desktop
            ? tUi('需要桌面应用')
            : connection.appFound === false
                ? tUi('未检测到 {0}', appName)
                : waiting
                    ? tUi('请先启动 {0}', appName)
                    : found
                        ? tUi('已检测到 {0}', appName)
                        : tUi('正在检测 {0}', appName);
    const step1Desc = cloud
        ? tUi('Figma 不需要安装插件，填写个人访问令牌即可通过官方接口读取和导出设计稿。')
        : !connection.desktop
            ? tUi('请使用 Atelier 桌面应用连接本机 {0}。', appName)
            : waiting
                ? tUi(runtime.plugin ? '请打开 {0}；刚安装插件时需要重启一次 {0}，桥接加载后会自动显示已连接。' : '启动 {0} 后，点击下方按钮即可直接连接。', appName)
                : connection.appFound === false
                    ? tUi('请先安装 {0} 并启动一次；如安装在自定义目录，可在下方指定路径。', appName)
                    : runtime.plugin
                        ? tUi('本机软件已就绪，请继续确认桥接插件状态。')
                        : tUi('软件已就绪，无需额外插件，点击下方即可连接。');
    const setupControl = runtime.setup ? (
        optionalPath
            ? <OptionalPathToggle runtime={runtime} disabled={connection.busy || connection.installing} autoOpen={connection.appFound === false} />
            : <ConnectorSetupField runtime={runtime} disabled={connection.busy || connection.installing} />
    ) : null;

    // 无需插件的本机软件（如 Photoshop / Illustrator）：极简一步视图，不再显示冗余「步骤 2: 无需插件」卡片
    if (!cloud && !pluginName) {
        const LeadIcon = connection.checking && connection.appFound === undefined ? Loader2
            : step1Tone === 'done' ? Check
                : step1Tone === 'error' ? AlertCircle
                    : Clock;
        return <div className={`studio-connector-direct-check is-${step1Tone}`} aria-label={tUi('连接步骤')}>
            <div className="studio-connector-direct-row">
                <span className="studio-connector-direct-icon" aria-hidden>
                    <LeadIcon size={14} strokeWidth={2} className={connection.checking && connection.appFound === undefined ? 'studio-connector-loading' : undefined} />
                </span>
                <div className="studio-connector-direct-copy">
                    <div className="studio-connector-step-head">
                        <strong>{step1Headline}</strong>
                        <button type="button" className="studio-connector-step-refresh" aria-label={tUi('重新检测')} title={tUi('重新检测')} disabled={!connection.desktop || connection.checking} onClick={connection.refresh}>
                            <RefreshCw size={12.5} className={connection.checking ? 'studio-connector-loading' : undefined} />
                        </button>
                    </div>
                    <p>{step1Desc}</p>
                    {connection.executable && <p className="studio-connector-step-path" title={connection.executable}>{connection.executable}</p>}
                    {setupControl}
                </div>
            </div>
        </div>;
    }

    return <ol className="studio-connector-steps" aria-label={tUi('连接步骤')}>
        <li className={`is-${step1Tone}`}>
            <span className="studio-connector-step-index">{step1Tone === 'done' ? <Check size={11} strokeWidth={2.4} aria-hidden /> : '1'}</span>
            <div className="studio-connector-step-content">
                <div className="studio-connector-step-head">
                    <strong>{cloud ? tUi('准备 {0} 令牌', connector.name) : tUi('准备 {0}', connector.name)}</strong>
                    {connection.checking && connection.appFound === undefined
                        ? <span className="studio-connector-step-state is-idle"><Loader2 size={10.5} className="studio-connector-loading" aria-hidden />{tUi('正在检测…')}</span>
                        : connection.appFound !== undefined || cloud
                            ? <StepState tone={step1Tone} text={step1Text} />
                            : null}
                    {!cloud && <button type="button" className="studio-connector-step-refresh" aria-label={tUi('重新检测')} title={tUi('重新检测')} disabled={!connection.desktop || connection.checking} onClick={connection.refresh}>
                        <RefreshCw size={12.5} className={connection.checking ? 'studio-connector-loading' : undefined} />
                    </button>}
                </div>
                <p>{step1Desc}</p>
                {connection.executable && <p className="studio-connector-step-path" title={connection.executable}>{connection.executable}</p>}
                {setupControl}
            </div>
        </li>
        {!cloud && <li className={`is-${plugin?.installed ? 'done' : 'waiting'}`}>
            <span className="studio-connector-step-index">{plugin?.installed ? <Check size={11} strokeWidth={2.4} aria-hidden /> : '2'}</span>
            <div className="studio-connector-step-content">
                <div className="studio-connector-step-head">
                    <strong>{tUi('安装桥接插件')}</strong>
                    {plugin && <StepState tone={plugin.installed ? 'done' : 'waiting'} text={plugin.installed ? '插件已安装' : '插件未安装'} />}
                </div>
                <p><b>{pluginName}</b>{plugin ? <> · {tUi(plugin.detail)}</> : null}</p>
                {!plugin?.installed && <p>{tUi('安装插件后，可能还需要在应用内完成启用或重启。')}</p>}
                <button type="button" className="studio-connector-secondary studio-connector-install-btn" disabled={!connection.desktop || !plugin?.ready || plugin.installed || connection.installing || connection.busy} onClick={() => void connection.install()}>
                    {connection.installing ? <Loader2 size={13} className="studio-connector-loading" /> : plugin?.installed ? <Check size={13} /> : <Download size={13} />}
                    {tUi(connection.installing ? '正在安装…' : plugin?.installed ? '已安装' : '安装插件')}
                </button>
            </div>
        </li>}
    </ol>;
}

function ConnectorDetailDialog({
    connector,
    connection,
    isDark,
    onClose,
}: {
    connector: StudioConnector;
    connection: Connection;
    isDark: boolean;
    onClose: () => void;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [trying, setTrying] = useState<number | null>(null);
    const tone = statusToneOf(connection);
    const mode = connectionModeLabel(connector);
    useEffect(() => {
        const element = dialog.current;
        const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        element?.showModal();
        return () => { element?.close(); if (previous?.isConnected) previous.focus(); };
    }, []);
    const tryExample = async (example: StudioConnectorExample, index: number) => {
        if (!connection.enabled) {
            setTrying(index);
            const ok = await connection.connect();
            setTrying(null);
            if (!ok) return;
        }
        onClose();
        tryStudioConnectorInChat(connector, example);
    };
    const setupMissing = useSetupMissing(connector);
    const pluginMissing = Boolean(connection.plugin && !connection.plugin.installed);
    const usable = connection.available && connection.desktop && !setupMissing;
    const chainBusy = connection.busy || connection.installing;
    return <dialog
        ref={dialog}
        className={`studio-connector-dialog ${isDark ? 'is-dark' : 'is-light'}`}
        aria-labelledby="studio-connector-dialog-title"
        onCancel={event => { event.preventDefault(); onClose(); }}
        onClick={event => { if (event.target === event.currentTarget) onClose(); }}
    >
        <div className="studio-connector-dialog-body">
            <button type="button" className="studio-connector-dialog-close" aria-label={tUi('关闭')} onClick={onClose}><X size={16} strokeWidth={1.7} /></button>

            <header className="studio-connector-hero">
                <div className={`studio-connector-chain is-${tone}${chainBusy ? ' is-busy' : ''}`} aria-hidden="true">
                    <span className="studio-connector-chain-tile"><img src={windowIcon} alt="" draggable={false} /></span>
                    <span className="studio-connector-chain-track" />
                    <span className="studio-connector-chain-link">
                        {chainBusy ? <Loader2 size={13} className="studio-connector-loading" /> : connection.connected ? <Check size={13} strokeWidth={2.2} /> : <Link2 size={13} strokeWidth={1.7} />}
                    </span>
                    <span className="studio-connector-chain-track" />
                    <span className="studio-connector-chain-tile"><ConnectorMonoIcon id={connector.id} size={28} /></span>
                </div>

                <h2 id="studio-connector-dialog-title">{connector.name}</h2>

                <div className="studio-connector-meta-row">
                    <StatusPill connection={connection} />
                    <span className="studio-connector-meta-dot" aria-hidden />
                    <span className="studio-connector-mode-pill">{tUi(mode)}</span>
                    {connector.runtime && <>
                        <span className="studio-connector-meta-dot" aria-hidden />
                        <MentionBadge mention={connector.runtime.mention} copyable />
                    </>}
                </div>

                <p className="studio-connector-hero-desc">{tUi(connector.description)}</p>

                {connection.detail && <p className="studio-connector-doc-pill">
                    <FileText size={12} strokeWidth={1.7} aria-hidden />
                    <span>{connection.detail}</span>
                </p>}
            </header>

            {connector.runtime && !connection.connected ? (
                <section className="studio-connector-panel" aria-label={tUi('连接配置')}>
                    <ConnectorSetupSteps connector={connector} connection={connection} />
                    <div className="studio-connector-panel-actions">
                        {connection.enabled && !setupMissing ? <>
                            <button type="button" className="studio-connector-primary" disabled={!connection.desktop || connection.busy} onClick={() => void connection.connect()}>
                                {connection.busy ? <Loader2 size={13.5} className="studio-connector-loading" /> : <RefreshCw size={13.5} strokeWidth={1.9} />}
                                {tUi(connection.busy ? '正在连接…' : '重新连接')}
                            </button>
                            <button type="button" className="studio-connector-secondary" disabled={connection.busy} onClick={connection.disconnect}>{tUi('断开')}</button>
                        </> : (
                            <button type="button" className="studio-connector-primary" disabled={!connection.desktop || connection.busy || connection.installing || setupMissing || pluginMissing && connector.runtime?.setup?.field === 'projectPath'} onClick={() => void connection.connect()}>
                                {connection.busy ? <Loader2 size={13.5} className="studio-connector-loading" /> : <Link2 size={13.5} strokeWidth={1.9} />}
                                {connection.busy ? tUi('正在连接…') : tUi('连接 {0}', connector.name)}
                            </button>
                        )}
                    </div>
                    {connection.error && <p role="alert" className="studio-connector-error"><AlertCircle size={13.5} strokeWidth={1.8} aria-hidden /><span>{connection.error}</span></p>}
                </section>
            ) : (
                <div className="studio-connector-connected-actions">
                    {!connection.available ? (
                        <>
                            <button type="button" className="studio-connector-secondary" disabled>{tUi('即将支持')}</button>
                            <p className="studio-connector-soon-note">{tUi(connector.soonReason || '该连接器的本机通道还在开发中，可以先浏览技能和示例用法。')}</p>
                        </>
                    ) : (
                        <>
                            <button type="button" className="studio-connector-secondary" disabled={connection.busy} onClick={() => void connection.connect()}>
                                {connection.busy ? <Loader2 size={13} className="studio-connector-loading" /> : <RefreshCw size={13} strokeWidth={1.7} />}
                                {tUi('重新连接')}
                            </button>
                            <button type="button" className="studio-connector-secondary is-quiet" disabled={connection.busy} onClick={connection.disconnect}>{tUi('断开连接')}</button>
                        </>
                    )}
                    {connection.error && <p role="alert" className="studio-connector-error"><AlertCircle size={13.5} strokeWidth={1.8} aria-hidden /><span>{connection.error}</span></p>}
                </div>
            )}

            <section className="studio-connector-section" aria-label={tUi('技能')}>
                <div className="studio-connector-section-head">
                    <h3>{tUi('核心技能')}</h3>
                </div>
                <div className="studio-connector-skills-grid">
                    {connector.skills.map(skill => {
                        const SkillIcon = skillIconFor(skill.name);
                        return <div key={skill.name} className="studio-connector-skill-card">
                            <span className="studio-connector-skill-icon" aria-hidden><SkillIcon size={15} strokeWidth={1.6} /></span>
                            <div>
                                <strong>{tUi(skill.name)}</strong>
                                <p>{tUi(skill.description)}</p>
                            </div>
                        </div>;
                    })}
                </div>
            </section>

            <section className="studio-connector-section" aria-label={tUi('应用')}>
                <div className="studio-connector-section-head">
                    <h3>{tUi('连接通道')}</h3>
                </div>
                {connector.apps.map(app => <div key={app.name} className="studio-connector-channel-row">
                    <span className="studio-connector-channel-icon" aria-hidden><ConnectorMonoIcon id={connector.id} size={18} /></span>
                    <div>
                        <strong>{app.name}</strong>
                        <p>{tUi(app.detail)}</p>
                    </div>
                </div>)}
            </section>

            <section className="studio-connector-section" aria-label={tUi('试试这些用法')}>
                <div className="studio-connector-section-head">
                    <h3>{tUi('试试这些用法')}</h3>
                    <span className="studio-connector-section-note">{tUi(connection.available ? '点击带入新对话，不会自动发送' : '上线后可直接带入新对话')}</span>
                </div>
                <div className="studio-connector-examples-list">
                    {connector.examples.map((example, index) => <div key={example.title} className="studio-connector-example">
                        <div>
                            <strong>{tUi(example.title)}</strong>
                            <p>{tUi(example.text)}</p>
                        </div>
                        <button type="button" disabled={!usable || connection.busy} onClick={() => void tryExample(example, index)}>
                            {trying === index ? <Loader2 size={12.5} className="studio-connector-loading" /> : <ArrowUpRight size={13} strokeWidth={1.8} />}
                            <span>{tUi('去对话试试')}</span>
                        </button>
                    </div>)}
                </div>
            </section>
        </div>
    </dialog>;
}

export function StudioConnectorsPage() {
    useUiLanguage();
    const { isDark } = useStudioContentTheme();
    const connections = useConnections();
    const rootRef = useRef<HTMLDivElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const [query, setQuery] = useState('');
    const [filter, setFilter] = useState<FilterTab>('all');
    const [searchFocused, setSearchFocused] = useState(false);
    const [openId, setOpenId] = useState<string | null>(null);

    const connectionOf = (item: StudioConnector) => connections[item.id] || COMING_SOON;
    const connectedCount = STUDIO_CONNECTORS.filter(item => connectionOf(item).connected).length;
    const anyChecking = RUNTIME_CONNECTORS.some(item => connectionOf(item).checking);
    const desktop = hasNativeShell();

    const refreshAll = () => {
        for (const item of RUNTIME_CONNECTORS) connectionOf(item).refresh();
    };

    // 仅在连接器页可见时响应 / 快捷聚焦搜索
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

    const keyword = query.trim().toLowerCase();
    const matchesSearch = (item: StudioConnector) => {
        if (!keyword) return true;
        const skillText = item.skills.map(skill => `${skill.name} ${tUi(skill.name)}`).join(' ');
        return `${item.name} ${item.runtime?.mention || ''} ${tUi(item.description)} ${item.description} ${skillText}`.toLowerCase().includes(keyword);
    };
    const matchesFilter = (item: StudioConnector) => {
        if (filter === 'all') return true;
        if (filter === 'connected') return connectionOf(item).connected;
        return item.category === filter;
    };

    const visible = STUDIO_CONNECTORS.filter(item => matchesFilter(item) && matchesSearch(item));
    const open = STUDIO_CONNECTORS.find(item => item.id === openId);

    const filterCounts: Record<FilterTab, number> = {
        all: STUDIO_CONNECTORS.length,
        design: STUDIO_CONNECTORS.filter(item => item.category === 'design').length,
        '3d': STUDIO_CONNECTORS.filter(item => item.category === '3d').length,
        connected: connectedCount,
    };

    const filterTabs: Array<{ id: FilterTab; label: string }> = [
        { id: 'all', label: '全部' },
        { id: 'design', label: '平面与动效' },
        { id: '3d', label: '3D 与游戏引擎' },
        { id: 'connected', label: '已连接' },
    ];

    const groupedCategories = STUDIO_CONNECTOR_CATEGORIES
        .map(category => ({
            ...category,
            items: visible.filter(item => item.category === category.id),
        }))
        .filter(group => group.items.length > 0);

    return <div ref={rootRef} className={`studio-page studio-connectors-page ${isDark ? 'is-dark' : 'is-light'}`}>
        <div className="studio-connectors-inner">
            <header className="studio-connectors-header">
                <div className="studio-connectors-heading">
                    <h1>{tUi('连接器')}</h1>
                    <p>{tUi('连接常用创作软件，在对话中用 @ 直接调用操作，实时预览结果。')}</p>
                </div>
                <div className="studio-connectors-header-actions">
                    <span className={`studio-connectors-summary-pill${connectedCount > 0 ? ' is-active' : ''}`} role="status">
                        <i aria-hidden />
                        <span>{tUi('已连接')}</span>
                        <b>{connectedCount} / {STUDIO_CONNECTORS.length}</b>
                    </span>
                    <button
                        type="button"
                        className="studio-connectors-refresh-btn"
                        aria-label={tUi('重新检测全部')}
                        title={tUi('重新检测全部')}
                        disabled={!desktop || anyChecking}
                        onClick={refreshAll}
                    >
                        <RefreshCw size={14.5} strokeWidth={1.65} className={anyChecking ? 'studio-connector-loading' : undefined} />
                    </button>
                </div>
            </header>

            <div className="studio-connectors-bar">
                <div className="studio-connectors-bar-inner">
                    <div className="studio-connectors-filters" role="group" aria-label={tUi('筛选连接器')}>
                        {filterTabs.map(tab => (
                            <button
                                key={tab.id}
                                type="button"
                                className={`studio-connectors-filter${filter === tab.id ? ' is-active' : ''}`}
                                aria-pressed={filter === tab.id}
                                onClick={() => setFilter(tab.id)}
                            >
                                <span>{tUi(tab.label)}</span>
                                <span className="studio-connectors-filter-count">{filterCounts[tab.id]}</span>
                            </button>
                        ))}
                    </div>
                    <label className={`studio-connectors-search${keyword ? ' has-value' : ''}`}>
                        <Search size={13.5} strokeWidth={1.65} aria-hidden />
                        <input
                            ref={searchInputRef}
                            type="search"
                            value={query}
                            placeholder={tUi('搜索软件或技能…')}
                            aria-label={tUi('搜索连接器')}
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
                        {keyword ? (
                            <button type="button" className="studio-connectors-search-clear" aria-label={tUi('清除搜索')} onClick={() => { setQuery(''); searchInputRef.current?.focus(); }}>
                                <X size={12.5} strokeWidth={1.8} />
                            </button>
                        ) : (
                            !searchFocused && <kbd className="studio-connectors-search-kbd" aria-hidden>/</kbd>
                        )}
                    </label>
                </div>
            </div>

            <div className="studio-connectors-body">
                {filter === 'all' ? (
                    groupedCategories.map(group => (
                        <section key={group.id} className="studio-connectors-group" aria-labelledby={`studio-connectors-group-${group.id}`}>
                            <h2 id={`studio-connectors-group-${group.id}`} className="studio-connectors-group-title">
                                <span className="studio-connectors-group-label">{tUi(group.label)}</span>
                                <span className="studio-connectors-group-count">{group.items.length}</span>
                            </h2>
                            <div className={`studio-connectors-grid is-cols-${group.id === 'design' ? 3 : 4}`}>
                                {group.items.map(item => <ConnectorCard key={item.id} connector={item} connection={connectionOf(item)} onOpen={() => setOpenId(item.id)} />)}
                            </div>
                        </section>
                    ))
                ) : visible.length > 0 ? (
                    <section className="studio-connectors-group">
                        <div className={`studio-connectors-grid ${filter === '3d' ? 'is-cols-4' : 'is-cols-3'}`}>
                            {visible.map(item => <ConnectorCard key={item.id} connector={item} connection={connectionOf(item)} onOpen={() => setOpenId(item.id)} />)}
                        </div>
                    </section>
                ) : null}

                {visible.length === 0 && (
                    <div className="studio-connectors-empty">
                        <p>{tUi(filter === 'connected' && !keyword ? '尚未连接任何本机软件' : '没有找到匹配的连接器')}</p>
                        <button type="button" className="studio-connector-secondary" onClick={() => { setQuery(''); setFilter('all'); }}>
                            {tUi(filter === 'connected' && !keyword ? '浏览全部连接器' : '清除筛选')}
                        </button>
                    </div>
                )}

                <aside className="studio-connectors-guide" aria-label={tUi('使用方式')}>
                    <div className="studio-connectors-guide-step">
                        <span className="studio-connectors-guide-num">01</span>
                        <div>
                            <strong>{tUi('选择并连接')}</strong>
                            <p>{tUi('点击卡片检测本机软件，按需安装桥接插件')}</p>
                        </div>
                    </div>
                    <div className="studio-connectors-guide-step">
                        <span className="studio-connectors-guide-num">02</span>
                        <div>
                            <strong>{tUi('用 @ 直接唤起')}</strong>
                            <p>{tUi('在首页对话或画布 Agent 中输入 @Photoshop 等')}</p>
                        </div>
                    </div>
                    <div className="studio-connectors-guide-step">
                        <span className="studio-connectors-guide-num">03</span>
                        <div>
                            <strong>{tUi('执行并预览检查')}</strong>
                            <p>{tUi('通过脚本操作本机文件与画面，建议保留原稿')}</p>
                        </div>
                    </div>
                </aside>
            </div>
        </div>
        {open && <ConnectorDetailDialog connector={open} connection={connectionOf(open)} isDark={isDark} onClose={() => setOpenId(null)} />}
    </div>;
}

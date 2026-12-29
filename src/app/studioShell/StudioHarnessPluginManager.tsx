import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { NodeParamDropdown, type NodeDropdownActive } from '../../components/UI/NodeParamDropdown';
import { harnessPackageCommand, harnessPackageStatus, type HarnessPackage } from '../../utils/studioHarnessPackages';
import { hasNativeShell } from '../../utils/qdmCli';
import type { ChatAgentToolStep } from '../../types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { useStudioContentTheme } from './studioContentTheme';


export function StudioHarnessPluginManager({ scope, open, onClose, busy, refreshToken, query, toolSteps = [] }: { scope: string; open: boolean; onClose: () => void; busy: boolean; refreshToken: number; query: string; toolSteps?: ChatAgentToolStep[] }) {
    useUiLanguage();
    const { isDark } = useStudioContentTheme();
    const [dropdown, setDropdown] = useState<NodeDropdownActive>(null);
    const [packages, setPackages] = useState<HarnessPackage[]>([]);
    const [loading, setLoading] = useState(hasNativeShell);
    const [source, setSource] = useState(''), [registry, setRegistry] = useState('https://registry.npmmirror.com'), [custom, setCustom] = useState('');
    const [trusted, setTrusted] = useState(false), [installing, setInstalling] = useState(''), [log, setLog] = useState(''), [error, setError] = useState('');
    const activeScope = useRef(scope); activeScope.current = scope;
    const dialog = useRef<HTMLDivElement>(null);
    const refresh = async () => {
        if (!hasNativeShell()) { setLoading(false); return; }
        setLoading(true);
        try {
            const rows = await harnessPackageCommand<HarnessPackage[]>(scope, 'list');
            if (activeScope.current === scope) setPackages(rows);
        } finally { if (activeScope.current === scope) setLoading(false); }
    };
    useEffect(() => { setPackages([]); setInstalling(''); setLog(''); setError(''); void refresh().catch(error => { if (activeScope.current === scope) setError(String(error)); }); }, [scope, refreshToken]);
    useEffect(() => {
        setDropdown(null);
        if (!open) return;
        const previous = document.activeElement as HTMLElement | null;
        dialog.current?.querySelector<HTMLInputElement>('input')?.focus();
        return () => previous?.focus();
    }, [open]);
    useEffect(() => {
        if (!installing) return;
        let loading = false, stopped = false, failures = 0;
        const timer = setInterval(() => {
            // The install keeps running on the host; a hidden window has nothing to show.
            if (loading || document.visibilityState === 'hidden') return; loading = true;
            void harnessPackageCommand<string>(scope, 'progress', { id: installing })
                .then(value => { failures = 0; if (!stopped) setLog(value); })
                .catch(() => { if (!stopped && ++failures === 3) setLog(current => `${current}\n${tUi('暂时无法读取安装进度，安装仍在继续…')}`); })
                .finally(() => { loading = false; });
        }, 1500);
        return () => { stopped = true; clearInterval(timer); };
    }, [scope, installing]);
    const act = async (action: string, payload: Record<string, unknown>) => {
        try { setError(''); if (action === 'update') { payload = { ...payload, operationId: crypto.randomUUID() }; setInstalling(String(payload.operationId)); setLog('正在安装新版本，当前版本保持可用…'); } await harnessPackageCommand(scope, action, payload); await refresh(); }
        catch (error) { if (activeScope.current === scope) setError(String(error)); }
        finally { if (action === 'update' && activeScope.current === scope) setInstalling(''); }
    };
    const install = async () => {
        const id = crypto.randomUUID(); setInstalling(id); setError(''); setLog('正在解析插件来源并安装依赖…');
        try {
            const result = await harnessPackageCommand<{ plugin: HarnessPackage; log: string }>(scope, 'install', { id, source, registry: registry === 'custom' ? custom : registry, trusted });
            if (activeScope.current !== scope) return;
            setLog(`${result.log}\n${result.plugin.compatible ? '已安装，可在列表中启用。' : result.plugin.reason}`);
            setSource(''); setTrusted(false); await refresh();
        } catch (error) { if (activeScope.current === scope) setError(String(error)); }
        finally { if (activeScope.current === scope) setInstalling(''); }
    };
    const visible = packages.filter(plugin => `${plugin.name} ${plugin.source} ${plugin.tools.map(tool => `${tool.name} ${tool.description}`).join(' ')}`.toLowerCase().includes(query.trim().toLowerCase()));
    return <>
        <h2 className="studio-plugin-group-title">
            <span className="studio-plugin-group-dot studio-plugin-group-dot--slate" aria-hidden />
            <span className="studio-plugin-group-label">{tUi("已安装插件")}</span>
            <span className="studio-plugin-group-en" aria-hidden>INSTALLED EXTENSIONS</span>
            <span className="studio-plugin-group-rule" aria-hidden />
            <span className="studio-plugin-group-count">{String(packages.length).padStart(2, '0')}</span>
        </h2>
        <p className="studio-plugin-hint">{tUi("仅管理当前对话安装的扩展。启用后，下次发送 Harness 消息时提供工具；调用仍遵守当前模型能力和对话权限。")}</p>
        {!hasNativeShell() ? <p className="studio-plugin-empty">{tUi("扩展插件的安装与执行需要桌面应用。")}</p> : loading ? <p role="status">{tUi("正在读取插件状态…")}</p> : !error && !visible.length && <p className="studio-plugin-empty">{packages.length ? tUi("没有匹配的已安装插件。") : tUi("当前对话尚未安装扩展插件。内置能力可直接在上方配置。")}</p>}
        <div className="studio-plugin-installed">{visible.map(plugin => {
            const status = harnessPackageStatus(plugin, toolSteps);
            return <details key={plugin.id}><summary><span><strong>{plugin.name}</strong><small>{plugin.version} · {plugin.tools.length}{tUi(" 个工具")}</small></span><span className="studio-plugin-status" data-status={status.kind}>{tUi(status.label)}</span></summary><div>
                <p className="studio-plugin-status-hint" data-status={status.kind}>{status.hint}</p><code>{plugin.source}</code>
                {!!plugin.tools.length && <ul className="studio-plugin-tool-list">{plugin.tools.map(tool => <li key={tool.name}><strong>{tool.name}</strong> · {tool.description}</li>)}</ul>}
                <label><input type="checkbox" role="switch" aria-label={tUi("启用 {0}", plugin.name)} checked={plugin.enabled} disabled={busy || !!installing || !plugin.compatible} onChange={event => void act('enable', { id: plugin.id, enabled: event.target.checked })} />{tUi("在当前对话中启用")}</label><button type="button" disabled={busy || !!installing} onClick={() => void act('update', { id: plugin.id })}>{tUi("更新插件")}</button>{plugin.previous && <button type="button" disabled={busy || !!installing} onClick={() => void act('rollback', { id: plugin.id })}>{tUi("回退至 ")}{plugin.previous.version}</button>}{plugin.updatedAt && <p>{tUi("更新于 ")}{new Date(plugin.updatedAt).toLocaleString()}</p>}<button type="button" disabled={busy || !!installing} onClick={() => void act('remove', { id: plugin.id })}>{tUi("移除插件")}</button>
            </div></details>;
        })}</div>
        {!open && installing && <div role="status"><p>{tUi("正在更新插件，完成验证后切换版本…")}</p><pre className="studio-plugin-log">{log}</pre><button type="button" onClick={() => void act('cancel', { id: installing })}>{tUi("取消更新")}</button></div>}
        {!open && error && <p role="alert" className="studio-plugin-error">{error}</p>}
        {open && createPortal(<div className="studio-plugin-modal-backdrop"><div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="plugin-install-title" className="studio-plugin-content studio-plugin-modal" onKeyDown={event => {
            if (event.key === 'Escape' && !installing) onClose();
            if (event.key === 'Tab') {
                const nodes = [...Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), summary') || []), ...Array.from(document.querySelectorAll<HTMLElement>('.studio-plugin-registry-menu button'))].filter(node => node.getClientRects().length > 0);
                if (event.shiftKey && document.activeElement === nodes[0]) { event.preventDefault(); nodes[nodes.length - 1]?.focus(); }
                if (!event.shiftKey && document.activeElement === nodes[nodes.length - 1]) { event.preventDefault(); nodes[0]?.focus(); }
            }
        }}><header><h2 id="plugin-install-title">{tUi("添加插件")}</h2><button type="button" aria-label={tUi("关闭添加插件")} disabled={!!installing} onClick={onClose}><X size={16} /></button></header>
            <p>{tUi("输入插件的包名、GitHub 仓库地址或本地目录路径。")}</p>
            <input className="studio-plugin-source" aria-label={tUi("插件来源")} placeholder={tUi("插件包名、GitHub 地址或 D:\\\\plugins\\\\my-plugin")} value={source} disabled={!!installing} onChange={event => setSource(event.target.value)} />
            <div className="studio-plugin-registry"><span>{tUi("安装源")}</span><NodeParamDropdown scopeId="studio-plugin-install" dropdownType="registry" ariaLabel={tUi("插件安装源")} value={registry} options={[{ value: 'https://registry.npmjs.org', label: 'npm 官方源' }, { value: 'https://registry.npmmirror.com', label: '中国大陆镜像源' }, { value: 'custom', label: '自定义地址' }]} isDark={isDark} activeDropdown={dropdown} setActiveDropdown={setDropdown} disabled={!!installing} onSelect={setRegistry} menuPlacement="auto" minMenuWidth={180} menuZIndex={10010} menuClassName="sketch-chat-popover studio-plugin-registry-menu studio-content-menu" /></div>
            {registry === 'custom' && <input className="studio-plugin-source" type="url" aria-label={tUi("自定义安装源")} placeholder="https://npm.example.com/" value={custom} disabled={!!installing} onChange={event => setCustom(event.target.value)} />}
            <details><summary>{tUi("插件安装引导和兼容说明")}</summary><p>{tUi("安装后，在“已安装插件”中打开“在当前对话中启用”，下一次发送 Harness 消息时即可调用其工具。插件只作用于当前对话，其他对话需要单独安装和启用。")}</p><p>{tUi("仅支持提供 atelierHarness 工具适配的包。DeepSeek / Cordis 原生插件可能显示“需要适配”，安装成功不代表已经可用。只有 SKILL.md 的设计技能请通过 Skill 库或工作区技能目录加载。")}</p><p>{tUi("插件安装在独立的会话目录中，不修改画布项目或 DeepSeek 配置。安装期间不执行包的生命周期脚本。私有源凭据请配置在本机 .npmrc。")}</p></details>
            <label className="studio-plugin-trust"><input type="checkbox" checked={trusted} disabled={!!installing} onChange={event => setTrusted(event.target.checked)} />{tUi("我信任此插件来源。启用后，插件代码可访问本机文件和网络。")}</label>
            {!hasNativeShell() && <p>{tUi("请在桌面应用中安装插件。")}</p>}
            {error && <p role="alert" className="studio-plugin-error">{error}</p>}{log && <pre role="status" className="studio-plugin-log">{log}</pre>}
            <footer>{installing ? <button type="button" onClick={() => void act('cancel', { id: installing })}>{tUi("取消安装")}</button> : <button type="button" disabled={busy || !source.trim() || !trusted || (registry === 'custom' && !custom.trim()) || !hasNativeShell()} onClick={() => void install()}>{tUi("安装插件")}</button>}</footer>
        </div></div>, document.querySelector('.studio-root') || document.body)}
    </>;
}

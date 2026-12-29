import { useEffect, useRef, useState } from 'react';
import { FolderOpen, Play, Square, Trash2 } from 'lucide-react';
import { open } from '@tauri-apps/plugin-dialog';
import { localModelCommand } from '../../services/localModels';
import { createLocalQwenModel, type AccessProvider } from './providerConfig';
import { saveProvider, saveProviderModels } from './providerService';
import { ProviderAvatar } from './ProviderAvatar';
import { NodeParamDropdown, type NodeDropdownActive } from '../../components/UI/NodeParamDropdown';

type LlmStatus = { root: string; model: string; models: { path: string; name: string; sizeGib: number }[];
    mmproj?: string; projectors?: { path: string; name: string; sizeGib: number }[]; device?: 'cpu' | 'gpu' | 'vulkan'; executable?: string; resolvedExecutable?: string;
    state: 'unconfigured' | 'stopped' | 'starting' | 'ready'; port: number | null; logs: string[]; error?: string; runtimeError?: string };
const labels = { unconfigured: '待关联目录', stopped: '未启动', starting: '加载中', ready: '已就绪' };
const displayPath = (value: string) => value.replace(/^\\\\\?\\/, '');

export function LocalLlmProviderCard({ provider, isDark, onRemove }: { provider: AccessProvider; isDark: boolean; onRemove: () => void }) {
    const [status, setStatus] = useState<LlmStatus | null>(null);
    const [root, setRoot] = useState('');
    const [model, setModel] = useState('');
    const [mmproj, setMmproj] = useState<string | null>(null);
    const [device, setDevice] = useState<'cpu' | 'gpu' | 'vulkan'>('cpu');
    const [executable, setExecutable] = useState('');
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const mounted = useRef(true);
    const refresh = async (loadDraft = false) => {
        const next = await localModelCommand<LlmStatus>('local_llm_status', { providerId: provider.id });
        if (!mounted.current) return;
        setStatus(next);
        if (loadDraft) { setRoot(displayPath(next.root)); setModel(next.model); setMmproj(next.mmproj ?? null); setDevice(next.device ?? 'cpu'); setExecutable(next.executable ?? ''); }
    };
    useEffect(() => {
        mounted.current = true;
        void refresh(true).catch((e) => { if (mounted.current) setError(e.message); });
        const timer = setInterval(() => { void refresh().catch(() => {}); }, 6000);
        return () => { mounted.current = false; clearInterval(timer); };
    }, [provider.id]);
    const run = async (label: string, action: () => Promise<unknown>) => {
        setBusy(label); setError(''); setNotice('');
        try { await action(); await refresh(); }
        catch (e) { if (mounted.current) setError(e instanceof Error ? e.message : String(e)); }
        finally { if (mounted.current) setBusy(''); }
    };
    const locked = !!busy || !!status?.port;
    const needsRestart = !!status && (!status.device || status.executable === undefined);
    const changed = !!status && (root.trim() !== displayPath(status.root) || model !== status.model || mmproj !== status.mmproj || device !== status.device || executable.trim() !== (status.executable ?? ''));
    const changeRoot = (value: string) => { setRoot(value); setModel(''); setMmproj(null); };
    return <>
        <div className="api-access-heading"><ProviderAvatar icon="lmstudio" /><div><h3>{provider.name}</h3><p>本机对话 · {status ? labels[status.state] : '正在读取配置'}</p></div>
            <button type="button" role="switch" aria-label="启用本地对话服务商" aria-checked={provider.enabled} className={`api-access-switch${provider.enabled ? ' is-on' : ''}`} onClick={() => saveProvider({ ...provider, enabled: !provider.enabled })}><span /></button>
        </div>
        <section className="api-access-card"><h4>关联 Qwen / llama.cpp 模型包</h4>
            <p className="api-access-caption">选择 GGUF 模型包目录。运行程序可在包内自动查找，也可单独选择官方 llama.cpp 运行包，复用现有模型和识图文件。检测目录不启动模型。</p>
            <label>模型包目录<input aria-label="本地对话模型目录" value={root} onChange={(e) => changeRoot(e.target.value)} placeholder="例如 J:\百度云下载\Qwen3.8 27B" disabled={locked} /></label>
            {!!status?.models.length && root === displayPath(status.root) && <label>主模型<NodeParamDropdown scopeId={provider.id} dropdownType="llm-model" ariaLabel="本地对话 GGUF 模型" translateLabels={false} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} value={model} disabled={locked} menuPlacement="below" menuClassName="api-access-model-menu" className="api-access-select" options={status.models.map((item) => ({ value: item.path, label: `${item.name} · ${item.sizeGib} GB` }))} onSelect={(value) => { setModel(value); setMmproj(null); }} /></label>}
            {root === displayPath(status?.root ?? '') && <label>识图模型（mmproj）<NodeParamDropdown scopeId={provider.id} dropdownType="llm-mmproj" ariaLabel="本地对话识图模型" translateLabels={false} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} value={mmproj ?? 'auto'} disabled={locked || needsRestart} menuPlacement="below" menuClassName="api-access-model-menu" className="api-access-select" options={[{ value: 'auto', label: '自动匹配模型包内的识图文件' }, { value: '', label: '不加载（仅文字对话）' }, ...(status?.projectors ?? []).map((item) => ({ value: item.path, label: `${item.name} · ${item.sizeGib} GB` }))]} onSelect={(value) => setMmproj(value === 'auto' ? null : value)} /></label>}
            <label>运行方式<NodeParamDropdown scopeId={provider.id} dropdownType="llm-device" ariaLabel="本地对话运行方式" translateLabels={false} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} value={device} disabled={locked || needsRestart} menuPlacement="below" menuClassName="api-access-model-menu" className="api-access-select" options={[{ value: 'cpu', label: 'CPU 并行（节省显存，27B 较慢）' }, { value: 'gpu', label: 'GPU 混合加速（运行包默认后端）' }, { value: 'vulkan', label: 'AMD · Vulkan 混合加速' }]} onSelect={(value) => setDevice(value as 'cpu' | 'gpu' | 'vulkan')} /></label>
            <label>llama.cpp 运行程序（可选）<input aria-label="本地对话运行程序" value={executable} onChange={(e) => setExecutable(e.target.value)} placeholder="留空从模型包查找，或选择独立的 llama-server.exe" disabled={locked || needsRestart} /></label>
            {device === 'vulkan' && <p className="api-access-caption">完整解压官方 Windows Vulkan 运行包，再选择其中的 llama-server.exe；保留同目录的 ggml-vulkan.dll 和其他依赖。启动前检测 GPU，不会静默退回 CPU。<a href="https://github.com/ggml-org/llama.cpp/releases" target="_blank" rel="noreferrer">获取官方运行包</a></p>}
            <p className="api-access-caption">GPU 模式按空闲显存分配主模型，预留 2GB，识图编码放在 CPU，降低发送图片时的显存峰值。8GB 显卡运行 27B 仍需 CPU 参与；绘画 / 视频同时生成会争用显存。CPU 模式最多使用 8 个线程，为画布保留计算资源，但 27B 首次回复仍可能很慢。</p>
            <div className="api-access-actions">
                <button type="button" disabled={locked} onClick={() => void run('选择目录', async () => { const selected = await open({ directory: true, multiple: false, title: '选择本地对话模型包' }); if (typeof selected === 'string') changeRoot(selected); })}><FolderOpen size={14} />选择目录</button>
                <button type="button" disabled={locked || needsRestart} onClick={() => void run('选择程序', async () => { const selected = await open({ multiple: false, filters: [{ name: 'llama.cpp', extensions: ['exe'] }], title: '选择 llama-server.exe' }); if (typeof selected === 'string') setExecutable(selected); })}>选择运行程序</button>
                <button type="button" className="api-access-primary" disabled={!root.trim() || locked || needsRestart} onClick={() => void run('检测并关联', async () => {
                    await localModelCommand('local_llm_configure', { providerId: provider.id, root: root.trim(), model: model || null, mmproj, device, executable: executable.trim() || null });
                    saveProviderModels(provider.id, [createLocalQwenModel(provider)]); await refresh(true);
                    setNotice('Qwen 已加入对话模型列表；点击启动服务后即可聊天。');
                })}>检测并关联 / 保存模型</button>
            </div>
            <p className="api-access-caption">使用 4096 上下文、最多 1024 输出 tokens，默认关闭思考。IQ2_M 占用较小，识图准确性可能受低位量化影响；选择主模型时请配套同一模型的 mmproj。8GB 机器如优先速度，可使用 4B / 8B 级视觉模型的 Q4 版本。修改设置后保存，再启动对话服务。</p>
            {!!status?.resolvedExecutable && <p className="api-access-caption">当前运行程序：{displayPath(status.resolvedExecutable)}</p>}
            {needsRestart && <p role="alert" className="api-access-notice">请重新编译并重启桌面程序，以启用 AMD 和运行程序设置。</p>}
        </section>
        <section className="api-access-card"><h4>运行服务</h4>
            <p className="api-access-caption">API 地址：http://127.0.0.1:8080/v1 · 模型 ID：qwen-local · 免 API Key。先启动并等待“已就绪”，再在画布对话中选择“Qwen 27B（本地）”。</p>
            <p className="api-access-caption">对话服务可与本地绘画 / 视频服务同时运行。停止对话只中断当前对话；退出桌面程序时自动关闭本程序启动的服务。</p>
            <div className="api-access-actions">
                <button type="button" disabled={!status?.model || !!status.error || !!busy || !!status?.port || !provider.enabled || changed || needsRestart} onClick={() => void run('启动中', () => localModelCommand('local_llm_start', { providerId: provider.id }))}><Play size={14} />启动对话服务</button>
                <button type="button" disabled={!status?.port || busy === '停止中'} onClick={() => void run('停止中', () => localModelCommand('local_llm_stop'))}><Square size={14} />停止对话服务</button>
                <span role="status">{busy || (status ? labels[status.state] : '')}</span>
            </div>
            {status?.runtimeError && <p role="alert" className="api-access-error">{status.runtimeError}</p>}
            <details open={status?.runtimeError ? true : undefined}><summary>运行日志</summary><pre className="api-local-model-log">{status?.logs.join('\n') || '启动后显示日志'}</pre></details>
        </section>
        {(error || status?.error) && <p role="alert" className="api-access-error">{error || status?.error}</p>}{notice && <p role="status" className="api-access-notice">{notice}</p>}
        <div className="api-access-actions"><button type="button" className="api-local-remove" disabled={!!busy || !!status?.port} onClick={onRemove}><Trash2 size={14} />移除本地接入</button><span>原模型包保留在磁盘</span></div>
    </>;
}

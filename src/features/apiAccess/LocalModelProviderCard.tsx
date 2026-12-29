import { useEffect, useRef, useState } from 'react';
import { FolderOpen, Play, Square, RefreshCw, Trash2 } from 'lucide-react';
import { open } from '@tauri-apps/plugin-dialog';
import type { ApiConfig } from '../../config/api.types';
import { localModelCommand, type LocalModelStatus, type LocalImageModelStatus } from '../../services/localModels';
import { createLocalFluxModel, createLocalH3Model, createLocalImageModel, type AccessProvider } from './providerConfig';
import { saveProvider, saveProviderModels } from './providerService';
import { ProviderAvatar } from './ProviderAvatar';

const labels = { unconfigured: '待关联目录', stopped: '未启动', starting: '启动中', ready: '已就绪', busy: '生成中' };

export function LocalModelProviderCard({ provider, configs, onRemove }: { provider: AccessProvider; configs: ApiConfig[]; onRemove: () => void }) {
    const [status, setStatus] = useState<LocalModelStatus | null>(null);
    const [root, setRoot] = useState('');
    const [backend, setBackend] = useState<'auto' | 'cuda' | 'rocm'>('auto');
    const [python, setPython] = useState('');
    const [imageSource, setImageSource] = useState('');
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const mounted = useRef(true);
    const rootInput = useRef<HTMLInputElement>(null);
    const refresh = async (updateRoot = false) => {
        const next = await localModelCommand<LocalModelStatus>('local_models_status', { providerId: provider.id });
        if (mounted.current) { setStatus(next); if (updateRoot) { setRoot(next.root.replace(/^\\\\\?\\/, '')); setBackend(next.backend === 'vulkan' ? 'auto' : next.backend ?? 'auto'); setPython(next.python ?? ''); setImageSource(next.imageModelSource || ''); } }
    };
    useEffect(() => {
        mounted.current = true;
        void refresh(true).catch((e) => { if (mounted.current) setError(String(e.message)); });
        const timer = setInterval(() => { void refresh().catch(() => {}); }, 6000);
        return () => { mounted.current = false; clearInterval(timer); };
    }, [provider.id]);
    const run = async (label: string, action: () => Promise<void>) => {
        setBusy(label); setError(''); setNotice('');
        try { await action(); await refresh(); } catch (e) { if (mounted.current) setError(e instanceof Error ? e.message : String(e)); }
        finally { if (mounted.current) setBusy(''); }
    };
    const pending = (status?.pendingTasks || 0) > 0;
    const linked = !!status?.root && !status.missingFiles.length;
    const locked = !!busy || pending || !!status?.port;
    const needsRestart = !!status && status.backend === undefined;
    const imageSetupHint = !status ? '正在检测本地运行环境…' : !status.root ? '请先关联上方的本地模型包，再检测图片模型下载目录。' : !linked ? '本地模型包尚不完整，请先处理上方的缺失项。' : pending ? '请等待本地任务完成，或先取消任务。' : status.port ? '请先停止本地服务，再关联图片模型。' : '';
    const changed = !!status && (root.trim() !== status.root.replace(/^\\\\\?\\/, '') || backend !== (status.backend ?? 'auto') || python.trim() !== (status.python ?? ''));
    const flux = configs.find((c) => c.localComfy && (!c.localComfy.model || c.localComfy.model === 'flux'));
    const h3 = configs.find((c) => c.localComfy?.model === 'h3');
    const addModels = () => { saveProviderModels(provider.id, [flux ? { ...flux, customProtocol: createLocalFluxModel(provider).customProtocol, localComfy: createLocalFluxModel(provider).localComfy } : createLocalFluxModel(provider), h3 || createLocalH3Model(provider)]); };
    const addImageModels = (models: LocalImageModelStatus[]) => {
        const added = models.filter((m) => !m.missingFiles.length && !configs.some((c) => c.localComfy?.model === m.id)).map((m) => createLocalImageModel(provider, m.id));
        if (added.length) saveProviderModels(provider.id, added);
    };
    useEffect(() => {
        if (!linked) return;
        if (!flux || !h3) addModels();
        addImageModels(status?.imageModels || []);
    }, [status, configs, provider.id]);
    return <>
        <div className="api-access-heading"><ProviderAvatar icon="comfyui" /><div><h3>{provider.name}</h3><p>本机运行 · {status ? labels[status.state] : '正在检测'}</p></div>
            <button type="button" role="switch" aria-label="启用本地服务商" aria-checked={provider.enabled} className={`api-access-switch${provider.enabled ? ' is-on' : ''}`} onClick={() => saveProvider({ ...provider, enabled: !provider.enabled })}><span /></button>
        </div>
        <section className="api-access-card">
            <h4>关联已有模型包</h4><p className="api-access-caption">选择包含 ComfyUI 和 Python 的 0.9 版整合包文件夹；选到上一级目录时，会自动定位其中唯一的模型包。Qwen / MOSS 权重目录请填在下方“图片模型下载目录”。NVIDIA 使用 CUDA 环境，AMD 使用官方 ROCm 环境。</p>
            <label>运行环境目录（包含 ComfyUI 和 Python）<input ref={rootInput} aria-label="本地模型目录" value={root} onChange={(e) => { setRoot(e.target.value); setError(''); }} placeholder="例如 J:\百度云下载\本地AI" disabled={locked} /></label>
            {!!status?.root && changed && <div className="api-access-actions"><span className="api-access-notice">当前已关联：{status.root.replace(/^\\\\\?\\/, '')}</span><button type="button" disabled={locked} onClick={() => void run('恢复已关联环境', () => refresh(true))}>恢复已关联环境</button></div>}
            <div className="api-access-field"><span>GPU 运行环境</span><div className="api-access-actions" role="group" aria-label="本地绘画视频运行环境">
                {([{ value: 'auto', label: '自动检测' }, { value: 'cuda', label: 'NVIDIA · CUDA' }, { value: 'rocm', label: 'AMD · ROCm' }] as const).map((item) => <button key={item.value} type="button" aria-pressed={backend === item.value} className={backend === item.value ? 'api-access-primary' : ''} disabled={locked || needsRestart} onClick={() => setBackend(item.value)}>{item.label}</button>)}
            </div></div>
            <label>Python 运行程序（可选）<input aria-label="本地绘画视频 Python 程序" value={python} onChange={(e) => setPython(e.target.value)} placeholder="留空自动查找，或指定 ROCm 环境中的 python.exe" disabled={locked || needsRestart} /></label>
            {backend === 'rocm' && <p className="api-access-caption">需先安装官方支持该显卡的 AMD 驱动和 ROCm PyTorch，再选择对应环境的 python.exe。原 CUDA 运行库不能直接用于 A 卡。使用 FP16 兼容计算，H3 文本编码放在 CPU，内存占用可能高于 CUDA。<a href="https://rocm.docs.amd.com/projects/radeon-ryzen/en/latest/docs/advanced/advancedrad/windows/comfyui/installcomfyui.html" target="_blank" rel="noreferrer">查看 AMD 官方安装说明</a></p>}
            <div className="api-access-actions">
                <button type="button" disabled={locked} onClick={() => void run('选择目录', async () => { const selected = await open({ directory: true, multiple: false, title: '选择本地模型包根目录' }); if (typeof selected === 'string') setRoot(selected); })}><FolderOpen size={14} />选择目录</button>
                <button type="button" disabled={locked || needsRestart} onClick={() => void run('选择运行环境', async () => { const selected = await open({ multiple: false, filters: [{ name: 'Python', extensions: ['exe'] }], title: '选择 CUDA / ROCm 环境的 python.exe' }); if (typeof selected === 'string') setPython(selected); })}>选择 Python</button>
                <button type="button" className="api-access-primary" disabled={!root.trim() || locked || needsRestart} onClick={() => void run('检测并关联', async () => { await localModelCommand('local_models_configure', { providerId: provider.id, root: root.trim(), backend, python: python.trim() || null }); await refresh(true); setNotice('运行环境已关联，Flux、H3 和已检测完整的图片模型已加入画布列表，未运行生成。'); })}>检测并关联</button>
            </div>
            {!!status?.root && <p className="api-access-caption">{status.hardware.error || `${status.hardware.gpuName} · ${status.hardware.backend === 'rocm' ? 'ROCm' : 'CUDA'} · 显存 ${(status.hardware.vramMib / 1024).toFixed(1)} GB（检测时可用 ${(status.hardware.freeVramMib / 1024).toFixed(1)} GB）· 内存 ${status.hardware.ramGib} GB`}</p>}
            {needsRestart && <p role="alert" className="api-access-notice">请重新编译并重启桌面程序，以启用 AMD 运行环境设置。</p>}
            {!!status?.root && !!status.missingFiles.length && <p className="api-access-error">缺少：{status.missingFiles.join('、')}</p>}
        </section>
        <section className="api-access-card">
                <div className="api-access-card-heading"><h4>运行服务</h4><button type="button" disabled={!!busy} onClick={() => void run('检测', () => refresh())}><RefreshCw size={14} />刷新状态</button></div>
            <p className="api-access-caption">默认在每次图片／视频任务结束后退出推理服务，释放内存和显存。任务依次执行，下次生成自动启动并重新加载权重；模型文件、生成结果及独立对话服务保留。</p>
            {status?.lowVram && <p className="api-access-notice">已启用低显存兼容模式：保留桌面显存、动态卸载模型并释放执行缓存；再次生成时可能需要重新加载权重。</p>}
            <div className="api-access-actions">
                <button type="button" disabled={!linked || locked || changed || needsRestart || !!status?.hardware.error || !provider.enabled} onClick={() => void run('启动中', () => localModelCommand('local_models_start', { providerId: provider.id }))}><Play size={14} />启动服务</button>
                <button type="button" disabled={busy === '停止中' || (!status?.port && !pending)} onClick={() => void run('停止中', () => localModelCommand('local_models_stop'))}><Square size={14} />{pending ? '取消本地任务并停止' : '停止并释放显存'}</button>
                <span role="status">{busy || (pending ? `${status?.pendingTasks} 个本地任务` : status?.port ? `127.0.0.1:${status.port}` : '')}</span>
                <button type="button" disabled={!linked} onClick={() => void run('打开目录', () => localModelCommand('open_folder_in_explorer', { path: `${status!.root}/ComfyUI/output` }))}><FolderOpen size={14} />打开输出目录</button>
            </div>
            <details><summary>运行日志</summary><pre className="api-local-model-log">{status?.logs.join('\n') || '启动后显示日志'}</pre></details>
        </section>
        <section className="api-access-card"><h4>Flux 2 Klein · 本地绘画</h4>
            <p>文生图 · 单图编辑 · 双图参考 · 扩图 · 蒙版编辑</p><p className="api-access-caption">画布中选择“自定义 → {provider.name} → Flux 2 Klein（本地）”。支持 1K / 2K，默认 1K；最多两张参考图。输出遵循所选比例，Auto 跟随原图；蒙版白色区域修改、黑色区域保留。参考图直接交给本机服务。</p>
            {linked && !flux && <button type="button" onClick={addModels}>添加模型到画布</button>}
            {flux && <p className="api-access-notice">{flux.enabled === false ? '模型已停用' : '已加入画布模型列表'}</p>}
        </section>
        <section className="api-access-card api-local-h3">
            <div className="api-access-card-heading"><h4>MiniMax H3 · 本地视频</h4><span className="api-local-model-state">{!status ? '检测中' : !status.root ? '待关联环境' : status.h3MissingFiles?.length ? '文件不完整' : status.h3MissingFiles ? '文件已就绪' : '待检测'}</span></div>
            <p>文生视频 · 首帧 / 首尾帧 · 最多三张参考图 · 原生音频</p>
            <p className="api-access-caption">480P / 720P / 1080P · 4–25 秒。在视频节点选择 H3，沿用画布比例和“首尾帧 / 参考”交互。</p>
            {status && !status.root && <p className="api-access-notice">关联上方的本地模型包后检测 H3，当前尚未检测文件。</p>}
            {status?.lowVram && <p className="api-access-notice">当前使用低显存兼容模式，建议从 480P、4–5 秒开始。</p>}
            {!!status?.root && !!status.h3MissingFiles?.length && <details className="api-local-model-details">
                <summary>缺少 {status.h3MissingFiles.length} 个文件 · 查看清单</summary>
                <ul className="api-local-missing-files">{status.h3MissingFiles.map((file) => <li key={file}><code>{file}</code></li>)}</ul>
            </details>}
            <details className="api-local-model-details"><summary>硬件要求与运行说明</summary>
                <p className="api-access-caption">8GB 显存可尝试低显存兼容模式；当前 FP8 模型包至少需要 24GB 内存，低显存时建议 48GB 以上。12GB 及以上显卡使用标准模式。</p>
                <p className="api-access-caption">低显存模式将文本编码放到 CPU，使用 H3 MLP 分块和视频 VAE 分块解码。保留所选比例、分辨率和秒数，不自动降低画质；速度和能否完成取决于硬件及任务大小。</p>
                <p className="api-access-caption">秒数按 24fps 转为 17k+5 帧，实际时长最多增加约 0.67 秒。</p>
            </details>
            {linked && !h3 && <button type="button" onClick={addModels}>添加 H3 到画布</button>}
            {h3 && <label className="api-local-auth"><input type="checkbox" checked={h3.enabled !== false} disabled={!provider.enabled} onChange={(e) => saveProviderModels(provider.id, [{ ...h3, enabled: e.target.checked }])} /><span>在画布中启用 H3</span></label>}
        </section>
        <section className="api-access-card"><h4>See-through · 角色分层</h4>
            <p className="api-access-caption">工具 → 角色分层 → 本地 See-through，选择原版或 NF4 模型。优先复用已关联的 Python 和 GPU 设置，组件与权重下载到用户缓存目录的 local-models/see-through，支持进度、停止和续传，并沿用本地任务队列和显存清理。</p>
            <p className="api-access-caption">8GB 显存可尝试 NF4、1024 分辨率（需 CUDA 与 bitsandbytes）；普通模式占用更高。模型生成透明部位并估算深度顺序，不包含 Live2D 绑定。</p>
            <a href="https://github.com/jtydhr88/ComfyUI-See-through#installation" target="_blank" rel="noreferrer">See-through 安装说明</a>
        </section>
        <section className="api-access-card"><h4>Qwen Image 2.1 / Turbo / MOSS Image</h4>
            <p className="api-access-caption">选择包含三套下载文件的目录，自动关联权重并解压配套推理组件。权重保留在原目录，默认选择 Q4 / INT8 量化版本；与 Flux / H3 共用本地任务队列，任务结束后释放运行内存。</p>
            <label>图片模型下载目录<input aria-label="图片模型下载目录" value={imageSource} onChange={(e) => setImageSource(e.target.value)} placeholder="例如 J:\夸克下载" disabled={locked} /></label>
            <div className="api-access-actions">
                <button type="button" disabled={locked} onClick={() => void run('选择图片模型目录', async () => { const selected = await open({ directory: true, multiple: false, title: '选择包含 Qwen / Turbo / MOSS 的下载目录' }); if (typeof selected === 'string') setImageSource(selected); })}><FolderOpen size={14} />选择目录</button>
                <button type="button" className="api-access-primary" disabled={!linked || locked || !imageSource.trim() || status?.imageModels === undefined} onClick={() => void run('关联图片模型', async () => {
                    const models = await localModelCommand<LocalImageModelStatus[]>('local_models_configure_images', { providerId: provider.id, sourceRoot: imageSource.trim() });
                    addImageModels(models); setNotice('三套图片模型已关联，可在绘画节点中选择；尚未提交生成。');
                })}>检测并加入画布</button>
                {!!status?.imageModels?.length && <button type="button" disabled={locked} onClick={() => void run('加入画布', async () => { addImageModels(status.imageModels!); setNotice('已将关联的图片模型加入画布列表。'); })}>加入已关联模型</button>}
            </div>
            {imageSetupHint && <p className="api-access-notice">{imageSetupHint}</p>}
            {status && !status.root && <button type="button" disabled={locked} onClick={() => { rootInput.current?.scrollIntoView({ block: 'center' }); rootInput.current?.focus(); }}>去关联运行环境</button>}
            {linked && status?.imageModels?.length === 0 && <p className="api-access-notice">尚未检测图片模型。选择下载目录后，点击“检测并加入画布”。</p>}
            {status?.imageModels === undefined && <p className="api-access-notice">请编译并重启桌面程序以启用这三套本地图片模型。</p>}
            <p className="api-access-caption">Qwen 两款：文生图、最多 10 张参考图、蒙版编辑和扩图，当前配套组件需要 NVIDIA CUDA。Turbo 使用固定 8 步采样。MOSS：文生图，沿用下载工作流的 25 步采样；不接受参考图或蒙版。均支持 1K / 2K 和画布比例，Qwen 的 Auto 跟随首张参考图。</p>
            {status?.imageModels?.map((model) => {
                const saved = configs.find((c) => c.localComfy?.model === model.id);
                return <div key={model.id} className="api-access-field">
                    <span>{model.label} · {saved ? saved.enabled === false ? '已停用' : '已加入画布' : '已关联'}</span>
                    <p className="api-access-caption">{model.diffusion.split(/[\\/]/).pop()} · {model.encoder.split(/[\\/]/).pop()}</p>
                    {!!model.missingFiles.length && <p className="api-access-error">缺少：{model.missingFiles.join('、')}</p>}
                    {saved && <label className="api-local-auth"><input type="checkbox" checked={saved.enabled !== false} disabled={!provider.enabled} onChange={(e) => saveProviderModels(provider.id, [{ ...saved, enabled: e.target.checked }])} /><span>在绘画节点启用</span></label>}
                </div>;
            })}
            {status?.imageModelsError && <p className="api-access-error">{status.imageModelsError}</p>}
        </section>
        {error && <p role="alert" className="api-access-error">{error}</p>}{notice && <p role="status" className="api-access-notice">{notice}</p>}
        <div className="api-access-actions"><button className="api-local-remove" type="button" disabled={!!busy || pending} onClick={() => void run('移除中', async () => { if (status?.port) await localModelCommand('local_models_stop'); onRemove(); })}><Trash2 size={14} />移除本地接入</button><span>模型包和生成文件保留在原目录</span></div>
    </>;
}

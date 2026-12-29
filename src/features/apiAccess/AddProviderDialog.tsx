import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { allowsLocalNoAuth, isLoopbackApiUrl } from '../../utils/localApiAuth';
import { Eye, EyeOff, Search, X } from 'lucide-react';
import { CustomModelSelect } from '../../components/panels/settings/CustomModelSelect';
import type { NodeDropdownActive } from '../../components/UI/NodeParamDropdown';
import { createProvider, normalizeProvider, PROVIDER_OPTIONS, validateProvider, type AccessProvider, type AccessModelType, type ProviderKind } from './providerConfig';
import { PROVIDER_PRESETS, PROVIDER_LOGOS, providerFromPreset, presetRestriction } from './providerCatalog';
import { AccountProviderCard } from './AccountProviderCard';
import { openProviderWebsite } from './openProviderWebsite';
import { ProviderAvatar } from './ProviderAvatar';
import { ProviderConnectionPreview } from './ProviderConnectionPreview';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const BUILTIN_PROVIDER_ENTRIES = [
    { id: 'custom', name: '自定义服务商', category: 'Chat Completions / Responses', icon: '' },
    { id: 'http', name: '自定义 HTTP', category: '粘贴接口示例 · 绘画 / 视频', icon: '' },
    { id: 'local-comfyui', name: '本地 ComfyUI', category: '已下载模型 · Flux 绘画 · H3 视频', icon: 'comfyui' },
    { id: 'local-llama', name: '本地 Qwen 模型包', category: '目录关联 · llama.cpp · GGUF', icon: 'lmstudio' },
    { id: 'local-chat', name: '已有本地对话服务', category: '已有服务地址 · llama.cpp / LM Studio / Ollama', icon: 'lmstudio' },
];

export function AddProviderDialog({ isDark, onClose, onAdd, onAgent }: { isDark: boolean; onClose: () => void; onAdd: (provider: AccessProvider, httpType?: AccessModelType) => void; onAgent: () => void }) {
    useUiLanguage();
    const dialog = useRef<HTMLDialogElement>(null);
    const [query, setQuery] = useState('');
    const [presetId, setPresetId] = useState('custom');
    const [draft, setDraft] = useState(() => ({ ...createProvider(), name: '' }));
    const [showKey, setShowKey] = useState(false);
    const [iconsOpen, setIconsOpen] = useState(false);
    const [error, setError] = useState('');
    const [httpType, setHttpType] = useState<AccessModelType>('Image');
    const [manual, setManual] = useState(false);
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const dropdown = { isDark, activeDropdown, setActiveDropdown };
    const preset = PROVIDER_PRESETS.find((p) => p.id === presetId);
    const restriction = presetRestriction(preset);
    const choosing = presetId === 'custom' && !manual;
    useEffect(() => { dialog.current?.showModal(); }, []);
    const select = (id: string) => {
        const p = PROVIDER_PRESETS.find((v) => v.id === id);
        setPresetId(id); setDraft(p ? providerFromPreset(p) : id === 'local-comfyui' ? { ...createProvider(), name: '本地 ComfyUI', kind: 'local-comfyui', url: 'http://127.0.0.1' } : id === 'local-llama' ? { ...createProvider(), name: '本地 Qwen', kind: 'local-llama', url: 'http://127.0.0.1:8080/v1', localNoAuth: true, icon: 'lmstudio' } : id === 'local-chat' ? { ...createProvider(), name: '本地对话', url: 'http://127.0.0.1:8080/v1', localNoAuth: true } : { ...createProvider(), name: '', kind: id === 'http' ? 'custom' : 'openai' });
        setError(''); setShowKey(false); setIconsOpen(false); setActiveDropdown(null); setManual(false);
    };
    const patch = (value: Partial<AccessProvider>) => { setDraft((d) => ({ ...d, ...value })); setError(''); };
    return createPortal(<dialog ref={dialog} aria-label={tUi("添加服务商")} className={`api-provider-dialog ${isDark ? 'is-dark' : ''}`} onCancel={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <header><h2>{tUi("添加服务商")}</h2><button type="button" aria-label={tUi("关闭添加服务商")} onClick={onClose}><X size={18} /></button></header>
        <div className="api-provider-picker">
            <aside><div className="api-access-search"><Search size={16} /><input aria-label={tUi("搜索服务商预设")} placeholder={tUi("搜索服务商")} value={query} onChange={(e) => setQuery(e.target.value)} /></div>
                <nav aria-label={tUi("服务商预设")}>
                    {BUILTIN_PROVIDER_ENTRIES.filter((p) => `${p.name} ${p.id} ${p.category}`.toLowerCase().includes(query.toLowerCase())).map((p) => <button key={p.id} type="button" className={`api-access-provider${p.id === presetId ? ' is-selected' : ''}`} aria-pressed={p.id === presetId} onClick={() => select(p.id)}><ProviderAvatar icon={p.icon || p.id.replace('preset-', '').replace('minimax-global', 'minimax')} /><span><strong>{p.name}</strong></span></button>)}
                </nav>
            </aside>
            <form id="add-api-provider" onSubmit={(e) => { e.preventDefault(); if (restriction) return; if (draft.kind !== 'custom') { const problem = validateProvider(draft); if (problem) { setError(problem); return; } } onAdd(draft.kind === 'custom' ? { ...draft, name: draft.name.trim() || '自定义 HTTP' } : normalizeProvider(draft), draft.kind === 'custom' ? httpType : undefined); }}>
                <h3>{preset?.name || (presetId === 'local-chat' ? '已有本地对话服务' : presetId.startsWith('local-') ? draft.name : '') || (draft.kind === 'custom' ? tUi("自定义 HTTP") : tUi("自定义服务商"))}</h3>
                {choosing ? <div className="api-picker-cards">
                    <p className="api-agent-setup-lead">{tUi("使用自己的 API Key 接入模型。保存后，可在对话或画布中选择。")}</p>
                    <button type="button" className="api-picker-card" data-action-ui-id="api-access.custom-method-agent" onClick={onAgent}>
                        <strong>{tUi("让 Agent 帮我接入")}<em>{tUi("推荐")}</em></strong><span>{tUi("提供接口文档和模型名称，由 DeepSeek 自动识别地址、协议和参数，核对后一键创建。")}</span></button>
                    <button type="button" className="api-picker-card" data-action-ui-id="api-access.custom-method-manual" onClick={() => setManual(true)}>
                        <strong>{tUi("手动配置")}</strong><span>{tUi("自行填写接口地址、密钥和协议，并配置模型。")}</span></button>
                </div> : <>
                {draft.kind !== 'account' && <>
                <div className="api-provider-brand"><ProviderAvatar icon={draft.icon} /><div className="api-access-actions">
                    <label className="api-provider-upload">{tUi("上传图片")}<input aria-label={tUi("上传服务商 Logo")} type="file" accept="image/png,image/jpeg,image/webp" onChange={async (e) => {
                        const file = e.target.files?.[0]; if (!file) return;
                        if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 512 * 1024) { setError('请选择不超过 512 KB 的 PNG、JPEG 或 WebP 图片'); return; }
                        const reader = new FileReader(); const selectedId = draft.id;
                        reader.onload = () => setDraft((d) => d.id === selectedId ? { ...d, icon: String(reader.result) } : d);
                        reader.onerror = () => setError('无法读取图片'); reader.readAsDataURL(file);
                    }} /></label>
                    <button type="button" onClick={() => setIconsOpen((v) => !v)}>{tUi("内置头像")}</button><button type="button" onClick={() => patch({ icon: preset ? providerFromPreset(preset).icon : undefined })}>{tUi("重置头像")}</button>
                </div></div>
                {iconsOpen && <div className="api-provider-icons">{Object.keys(PROVIDER_LOGOS).map((key) => <button type="button" key={key} aria-label={tUi("使用 {0} 图标", key)} title={key} onClick={() => { patch({ icon: key }); setIconsOpen(false); }}><ProviderAvatar icon={key} /></button>)}</div>}
                {restriction && <p role="note" className="api-provider-note">{restriction}</p>}
                {draft.kind === 'custom' && !restriction && <p className="api-provider-note">{tUi("继续后打开原来的接口配置：粘贴 cURL / JSON、识别参数、设置查询与返回结果。地址和密钥可在下一步填写。")}</p>}
                <label>{tUi("服务商名称")}<input aria-label={tUi("新服务商名称")} value={draft.name} onChange={(e) => patch({ name: e.target.value })} /></label>
                </>}
                {draft.kind === 'local-comfyui' || draft.kind === 'local-llama' ? <p className="api-provider-note">关联已解压的本地模型包，由画布启动本机服务。{draft.kind === 'local-llama' ? '检测 Qwen GGUF 和 llama.cpp，自动配置普通对话模型。' : '检测目录并配置 Flux 绘画、H3 视频。'}不需要 API Key，检测目录不会运行生成。</p> : draft.kind === 'account' ? <AccountProviderCard key={presetId} presetId={presetId} isDark={isDark} /> : <>
                <label>{presetId === 'local-chat' ? '本机服务地址' : tUi("API 地址")}<input aria-label={tUi("新服务商 API 地址")} value={draft.url} onChange={(e) => patch({ url: e.target.value })} /><small>{tUi("可粘贴基础地址或常见完整接口地址，保存时会整理已知端点。")}</small></label>
                <ProviderConnectionPreview provider={draft} />
                {(isLoopbackApiUrl(draft.url) || draft.localNoAuth) && <label className="api-local-auth"><input type="checkbox" checked={!!draft.localNoAuth} onChange={(e) => patch({ localNoAuth: e.target.checked })} /><span>本机服务免密钥（不使用全局 Key）</span></label>}
                {presetId === 'local-chat' && <p className="api-provider-note">用于连接已启动的 llama.cpp / LM Studio / Ollama 服务，默认无需 API Key。使用已下载的 Qwen 模型包，请选择左侧“本地 Qwen 模型包”关联目录并启动。新导入模型默认普通对话，工具调用需验证后启用。</p>}
                {!!preset?.baseUrlOptions?.length && <CustomModelSelect {...dropdown} label={tUi("预设区域地址")} value={draft.url} options={preset.baseUrlOptions.map((o) => ({ value: o.value, label: o.label || o.region || o.value }))} onSelect={(url) => patch({ url })} />}
                {!allowsLocalNoAuth(draft) && <label>{tUi("API 密钥")}<div className="api-access-key"><input aria-label={tUi("新服务商 API 密钥")} type={showKey ? 'text' : 'password'} autoComplete="off" value={draft.key} onChange={(e) => patch({ key: e.target.value })} /><button type="button" aria-label={showKey ? tUi("隐藏密钥") : tUi("显示密钥")} onClick={() => setShowKey((v) => !v)}>{showKey ? <EyeOff size={16} /> : <Eye size={16} />}</button></div></label>}
                {!restriction && <div className="api-access-field"><span>{tUi("服务商类型")}</span><CustomModelSelect {...dropdown} label={tUi("新服务商类型")} value={draft.kind} options={PROVIDER_OPTIONS} onSelect={(kind) => patch({ kind: kind as ProviderKind, modelsPath: kind === 'gemini' ? '/v1beta/models' : kind === 'azure-openai' ? '/openai/v1/models' : /\/v1$/.test(draft.url) ? '/models' : '/v1/models' })} /></div>}
                {draft.kind === 'custom' && <CustomModelSelect {...dropdown} label={tUi("自定义接口类别")} value={httpType} options={[{ value: 'Image', label: '绘画' }, { value: 'Video', label: '视频' }]} onSelect={(value) => setHttpType(value as AccessModelType)} />}
                </>}
                {preset && draft.kind !== 'account' && <details><summary>{tUi("预设接口资料")}</summary><pre>{JSON.stringify({ type: preset.type, baseUrl: preset.baseUrl, endpoints: preset.endpoints, endpointConfigs: preset.endpointConfigs }, null, 2)}</pre></details>}
                {preset && <div className="api-access-actions">{Object.entries(preset.websites).filter(([key]) => (draft.kind === 'account' ? ['official'] : ['official', 'docs', 'apiKey']).includes(key)).map(([key, url]) => <a key={key} href={url} target="_blank" rel="noreferrer" onClick={(event) => { event.preventDefault(); void openProviderWebsite(url!).catch(() => setError('无法打开网站，请复制链接到浏览器打开')); }}>{key === 'official' ? tUi("官网") : key === 'docs' ? tUi("接口文档") : tUi("获取密钥")} ↗</a>)}</div>}
                </>}
                {error && <p role="alert" className="api-access-error">{error}</p>}
            </form>
        </div>
        <footer><span>{BUILTIN_PROVIDER_ENTRIES.length}{tUi(" 个接入方式 · 添加后可获取或手动填写模型")}</span><button type="button" onClick={onClose}>{tUi("取消")}</button><button type="submit" form="add-api-provider" className="api-access-primary" disabled={!!restriction || choosing}>{draft.kind === 'local-comfyui' || draft.kind === 'local-llama' ? tUi("添加并关联目录") : draft.kind === 'account' ? tUi("完成") : draft.kind === 'custom' ? tUi("继续配置接口") : tUi("添加并获取模型")}</button></footer>
    </dialog>, document.body);
}

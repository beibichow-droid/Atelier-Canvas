import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Plus, Search, Server, Trash2, RefreshCw, ExternalLink } from 'lucide-react';
import { apiConfigManager } from '../../config';
import type { ApiConfig } from '../../config/api.types';
import { DEFAULT_API_CONFIGS } from '../../config/api.constants';
import { canCopyModelTemplate } from '../../config/customModelTemplates';
import { CustomModelDialog } from '../../components/panels/settings/CustomModelDialog';
import { CustomModelSelect } from '../../components/panels/settings/CustomModelSelect';
import type { NodeDropdownActive } from '../../components/UI/NodeParamDropdown';
import { createProviderModel, normalizeProvider, MODEL_TYPE_OPTIONS, PROVIDER_OPTIONS, validateProvider, type AccessModelType, type AccessProvider, type ProviderKind } from './providerConfig';
import { initializeProviders, readProviders, removeProvider, removeProviderModel, saveProvider, saveProviderModels } from './providerService';
import { fetchProviderModels, MODEL_CATALOG_TIMEOUT_MS } from './modelDiscovery';
import { LocalModelProviderCard } from './LocalModelProviderCard';
import { LocalLlmProviderCard } from './LocalLlmProviderCard';
import { allowsLocalNoAuth, isLoopbackApiUrl } from '../../utils/localApiAuth';
import { AddProviderDialog } from './AddProviderDialog';
import { AgentProviderSetupDialog } from './AgentProviderSetupDialog';
import { PROVIDER_PRESETS } from './providerCatalog';
import { AccountProviderCard } from './AccountProviderCard';
import { openProviderWebsite } from './openProviderWebsite';
import { ProviderAvatar } from './ProviderAvatar';
import { ProviderModelBrowser } from './ProviderModelBrowser';
import { ProviderConnectionPreview } from './ProviderConnectionPreview';
import { MetasoPromotion } from './MetasoPromotion';
import metasoLogo from './logos/metaso.jpg';
import { SoonStudioPromotion } from './SoonStudioPromotion';
import soonStudioLogo from './logos/soonstudio.png';
import './apiAccess.css';
import { ProviderHeadersFields } from './ProviderHeadersFields';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

function modelRequestLabel(config: ApiConfig): string {
    if (config.customProtocol?.path) return `POST ${config.customProtocol.path}`;
    if (config.nativeChat?.protocol === 'gemini') return 'POST /v1beta/models/{model}:generateContent';
    if (config.nativeChat?.protocol === 'anthropic') return 'POST /v1/messages';
    if (config.nativeChat?.protocol === 'azure') return 'POST /openai/v1/chat/completions';
    if (config.type === 'Chat' && config.chatProtocol === 'responses') return 'POST /v1/responses';
    if (config.type === 'Chat') return 'POST /v1/chat/completions';
    if (config.type === 'Image') return 'POST /v1/images/generations';
    if (config.type === 'Video') return 'POST /v2/videos/generations';
    return '';
}

const METASO_PROMOTION_ID = 'promotion:metaso';
const SOON_STUDIO_PROMOTION_ID = 'promotion:soonstudio';

export function ApiAccessPane({ isDark }: { isDark: boolean }) {
    useUiLanguage();
    const [providers, setProviders] = useState<AccessProvider[]>([]);
    const [configs, setConfigs] = useState<ApiConfig[]>([]);
    const [selected, setSelected] = useState('');
    const [query, setQuery] = useState('');
    const [error, setError] = useState('');
    const [adding, setAdding] = useState(false);
    const [agentSetup, setAgentSetup] = useState(false);
    const [newProviderId, setNewProviderId] = useState('');
    useEffect(() => { if (newProviderId === selected) setNewProviderId(''); }, [newProviderId, selected]);
    const [pendingHttp, setPendingHttp] = useState<{ provider: AccessProvider; model: ApiConfig } | null>(null);
    useEffect(() => {
        const refresh = () => { try { const list = initializeProviders(); setProviders(list); setConfigs(apiConfigManager.getConfigs()); setSelected((id) => id === METASO_PROMOTION_ID || id === SOON_STUDIO_PROMOTION_ID || list.some((p) => p.id === id) ? id : list[0]?.id || METASO_PROMOTION_ID); setError(''); } catch (e) { setError((e as Error).message); } };
        refresh();
        const unsubscribe = apiConfigManager.subscribe(refresh);
        return unsubscribe;
    }, []);
    const provider = providers.find((p) => p.id === selected);
    const showPromotion = '秘塔科技 metaso meta sota minimax h3 视频 api'.includes(query.trim().toLowerCase());
    const showSoonStudio = 'soonstudio soon studio 超速空间站 多模态 模型 api 文本 图像 视频 音频'.includes(query.trim().toLowerCase());
    return <div className={`api-access${isDark ? ' is-dark' : ''}`}>
        <aside className="api-access-providers">
            <div className="api-access-search"><Search size={15} /><input aria-label={tUi("搜索服务商")} placeholder={tUi("搜索服务商")} value={query} onChange={(e) => setQuery(e.target.value)} /><button type="button" aria-label={tUi("添加服务商")} title={tUi("添加服务商")} disabled={!!error} onClick={() => setAdding(true)}><Plus size={17} /></button></div>
            <p className="api-access-caption">{tUi("服务商 · ")}{providers.length}</p>
            {showPromotion && <button type="button" className={`api-metaso-entry${selected === METASO_PROMOTION_ID ? ' is-selected' : ''}`} aria-label="秘塔科技 MiniMax H3 推广" aria-pressed={selected === METASO_PROMOTION_ID} onClick={() => setSelected(METASO_PROMOTION_ID)}>
                <img className="api-metaso-logo" src={metasoLogo} alt="" />
                <span><strong>秘塔科技 <span>推广</span></strong><span className="api-metaso-entry-meta"><small>MiniMax H3</small><small className="api-metaso-entry-price">¥0.01/秒起</small></span></span>
            </button>}
            {showSoonStudio && <button type="button" className={`api-metaso-entry api-soon-entry${selected === SOON_STUDIO_PROMOTION_ID ? ' is-selected' : ''}`} aria-label="SoonStudio 多模态 API 平台推广" aria-pressed={selected === SOON_STUDIO_PROMOTION_ID} onClick={() => setSelected(SOON_STUDIO_PROMOTION_ID)}>
                <img className="api-soon-logo" src={soonStudioLogo} alt="" />
                <span><strong>SoonStudio <span>推广</span></strong><span className="api-metaso-entry-meta"><small>多模态模型 API 平台</small></span></span>
            </button>}
            {providers.filter((p) => `${p.name} ${p.url}`.toLowerCase().includes(query.toLowerCase())).map((p) => <button type="button" key={p.id} className={`api-access-provider${selected === p.id ? ' is-selected' : ''}`} onClick={() => setSelected(p.id)} aria-pressed={selected === p.id}>
                <ProviderAvatar icon={p.icon} /><span><strong>{p.name}</strong><small>{p.kind === 'account' ? tUi("账号登录") : p.enabled ? tUi("{0} 个模型", configs.filter((c) => c.apiProviderId === p.id).length) : tUi("已停用")}</small></span>
            </button>)}
            {query && !showPromotion && !showSoonStudio && !providers.some((p) => `${p.name} ${p.url}`.toLowerCase().includes(query.toLowerCase())) && <p className="api-access-caption">{tUi("没有匹配的服务商")}</p>}
        </aside>
        <div className="api-access-detail">
            {error ? <p role="alert">{error}</p> : selected === METASO_PROMOTION_ID ? <MetasoPromotion /> : selected === SOON_STUDIO_PROMOTION_ID ? <SoonStudioPromotion /> : provider ? provider.kind === 'local-llama' ? <LocalLlmProviderCard key={provider.id} provider={provider} isDark={isDark} onRemove={() => { removeProvider(provider.id); setSelected(providers.find((p) => p.id !== provider.id)?.id || METASO_PROMOTION_ID); }} /> : provider.kind === 'local-comfyui' ? <LocalModelProviderCard key={provider.id} provider={provider} configs={configs.filter((c) => c.apiProviderId === provider.id)} onRemove={() => { removeProvider(provider.id); setSelected(providers.find((p) => p.id !== provider.id)?.id || METASO_PROMOTION_ID); }} /> : <ProviderDetail key={provider.id} provider={provider} initialBrowse={newProviderId === provider.id} configs={configs.filter((c) => c.apiProviderId === provider.id)} isDark={isDark} onRemove={() => { removeProvider(provider.id); setSelected(providers.find((p) => p.id !== provider.id)?.id || METASO_PROMOTION_ID); }} /> : <div className="api-access-empty"><Server size={32} /><h3>{tUi("连接你的模型服务")}</h3><p>{tUi("统一管理接口地址、密钥和模型。添加后，仍在画布原有模型列表中使用。")}</p><button className="api-access-primary" type="button" disabled={!!error} onClick={() => setAdding(true)}>{tUi("添加服务商")}</button></div>}
        </div>
        {adding && <AddProviderDialog isDark={isDark} onClose={() => setAdding(false)} onAgent={() => { setAdding(false); setAgentSetup(true); }} onAdd={(next, httpType) => {
            setAdding(false);
            if (httpType) { setPendingHttp({ provider: next, model: { ...createProviderModel(next, httpType, '', 'http'), inheritProviderConnection: false } }); return; }
            const existing = next.kind === 'account' ? readProviders().find((p) => p.kind === 'account' && p.presetId === next.presetId) : undefined;
            const saved = existing || next;
            saveProvider(saved); setSelected(saved.id); setQuery('');
            if (!['account', 'local-comfyui', 'local-llama'].includes(saved.kind)) setNewProviderId(saved.id);
        }} />}
        {agentSetup && <AgentProviderSetupDialog isDark={isDark} onClose={() => setAgentSetup(false)} onDone={(next, model) => {
            saveProvider(next); saveProviderModels(next.id, [model]);
            setAgentSetup(false); setSelected(next.id); setQuery('');
        }} />}
        {pendingHttp && <CustomModelDialog initial={pendingHttp.model} templates={DEFAULT_API_CONFIGS.filter((c) => c.type === pendingHttp.model.type && canCopyModelTemplate(c))} editing={false} isDark={isDark} onClose={() => setPendingHttp(null)} onSave={(model) => {
            const existing = readProviders().find((p) => p.id === pendingHttp.provider.id);
            const next = existing || { ...pendingHttp.provider, url: model.url, key: model.key, savedApiKeyId: model.savedApiKeyId };
            if (!existing) saveProvider(next);
            saveProviderModels(next.id, [{ ...model, inheritProviderConnection: model.url === next.url && model.key === next.key && model.savedApiKeyId === next.savedApiKeyId }]); setSelected(next.id); setQuery('');
        }} />}
    </div>;
}

function ProviderDetail({ provider, configs, isDark, onRemove, initialBrowse }: { provider: AccessProvider; configs: ApiConfig[]; isDark: boolean; onRemove: () => void; initialBrowse: boolean }) {
    useUiLanguage();
    const [draft, setDraft] = useState<AccessProvider>(() => ({ ...provider, website: provider.website || PROVIDER_PRESETS.find((p) => p.id === provider.presetId)?.websites.official }));
    const [showKey, setShowKey] = useState(false);
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [browsing, setBrowsing] = useState(initialBrowse);
    const [modelQuery, setModelQuery] = useState('');
    const [type, setType] = useState<AccessModelType>(provider.kind === 'custom' ? 'Image' : 'Chat');
    const [editing, setEditing] = useState<{ config: ApiConfig; existing: boolean } | null>(null);
    const [modelId, setModelId] = useState('');
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const dropdown = { isDark, activeDropdown, setActiveDropdown };
    const request = useRef<AbortController | null>(null);
    const mounted = useRef(true);
    const latestDraft = useRef(draft); latestDraft.current = draft;
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; request.current?.abort(); }; }, []);
    // 有效编辑在失焦时保存，离开页面时也保留最后一次有效草稿。
    useEffect(() => () => { const latest = latestDraft.current; if (!validateProvider(latest) && readProviders().some((p) => p.id === latest.id)) saveProvider(latest); }, []);
    const patch = (value: Partial<AccessProvider>) => { request.current?.abort(); request.current = null; setBusy(false); setDraft((p) => ({ ...p, ...value })); setNotice(''); setError(''); };
    const save = () => {
        const problem = validateProvider(draft);
        if (problem) { setError(problem); return false; }
        const normalized = normalizeProvider(draft);
        saveProvider(normalized); setDraft(normalized); latestDraft.current = normalized;
        setError(''); setNotice('配置已保存'); return true;
    };
    const discover = async () => {
        if (!save()) return;
        request.current?.abort(); const controller = new AbortController(); request.current = controller;
        setBusy(true); setError(''); setNotice('');
        const timeout = setTimeout(() => controller.abort('timeout'), MODEL_CATALOG_TIMEOUT_MS);
        let discovered = 0;
        try {
            const models = await fetchProviderModels(draft, apiConfigManager.getGlobalApiKey(), controller.signal, {
                globalBaseUrl: apiConfigManager.getGlobalBaseUrl(), includeSupplemental: false,
                onProgress: (models) => { discovered = models.length; if (mounted.current && request.current === controller && !controller.signal.aborted) setNotice(`模型目录已连接，已发现 ${models.length} 个模型。未发送生成请求。`); },
            });
            if (!mounted.current || controller.signal.aborted || request.current !== controller) return;
            setNotice(`模型目录连接成功，返回 ${models.length} 个模型。未发送生成请求。`);
        } catch (e) { if (mounted.current && request.current === controller) setError(controller.signal.aborted ? discovered ? `目录已连接，已发现 ${discovered} 个模型，后续获取超时。可打开模型列表或手动添加。` : '请求已超时，请检查服务商地址或网络，也可手动添加模型' : (e as Error).message); }
        finally { clearTimeout(timeout); if (mounted.current && request.current === controller) { request.current = null; setBusy(false); } }
    };
    const matches = (value: string) => value.toLowerCase().includes(modelQuery.trim().toLowerCase());
    const addModelId = () => {
        const id = modelId.trim();
        if (!id) return;
        if (configs.some((config) => config.type === type && config.modelName.trim() === id)) { setError('这个模型已在列表中'); return; }
        if (!save()) return;
        setModelId('');
        if (draft.kind === 'custom' && type !== 'Chat') { setEditing({ config: createProviderModel(draft, type, id, 'http'), existing: false }); return; }
        const model = createProviderModel(draft, type, id);
        saveProviderModels(provider.id, [model]);
        setNotice(`已添加「${model.provider}」。可在「配置使用」里调整请求协议。未发送生成请求。`);
    };
    return <>
        <div className="api-access-heading"><ProviderAvatar icon={draft.icon} /><div><h3>{provider.name}{draft.website && <button type="button" aria-label={tUi("打开 {0} 官网", provider.name)} title={tUi("打开 {0} 官网", provider.name)} onClick={() => { void openProviderWebsite(draft.website!).catch(() => setError('无法打开官网，请复制网站链接到浏览器打开')); }}><ExternalLink size={16} /></button>}</h3><p>{draft.kind === 'account' ? tUi("账号登录") : PROVIDER_OPTIONS.find((o) => o.value === provider.kind)?.label}</p></div>
            {draft.kind !== 'account' && <button type="button" role="switch" aria-label={tUi("启用服务商")} aria-checked={draft.enabled} className={`api-access-switch${draft.enabled ? ' is-on' : ''}`} onClick={() => { const next = { ...draft, enabled: !draft.enabled }; patch({ enabled: next.enabled }); saveProvider(next); }}><span /></button>}
        </div>
        {draft.kind === 'account' ? <AccountProviderCard presetId={draft.presetId!} isDark={isDark} /> : <>
        <section className="api-access-card">
            <h4>{tUi("基础配置")}</h4>
            <label>{tUi("服务商名称")}<input aria-label={tUi("服务商名称")} value={draft.name} onChange={(e) => patch({ name: e.target.value })} onBlur={save} /></label>
            <div className="api-access-field"><span>{tUi("目录连接类型")}</span><CustomModelSelect {...dropdown} label={tUi("目录连接类型")} value={draft.kind} options={PROVIDER_OPTIONS} onSelect={(value) => { const next = { ...draft, kind: value as ProviderKind, modelsPath: value === 'gemini' ? '/v1beta/models' : value === 'azure-openai' ? '/openai/v1/models' : /\/v1$/.test(draft.url) ? '/models' : '/v1/models' }; patch({ kind: next.kind, modelsPath: next.modelsPath }); if (next.kind === 'custom') setType('Image'); if (!validateProvider(next)) saveProvider(next); }} /><small>{draft.kind === 'custom' ? tUi("模型目录按 OpenAI 兼容接口读取。绘画和视频请在下方按模型配置请求协议。") : tUi("只决定模型目录的读取方式，以及新建模型的默认协议。已保存的模型保持各自的协议。")}</small></div>
            {!allowsLocalNoAuth(draft) && <label>{tUi("API 密钥")}<small>{tUi("独立域名必须填写该服务商密钥；仅同一中转地址可留空沿用全局 Key")}{draft.savedApiKeyId ? tUi("；当前沿用已保存的 Key") : ''}</small><div className="api-access-key"><input aria-label={tUi("服务商 API 密钥")} type={showKey ? 'text' : 'password'} autoComplete="off" value={draft.key} onChange={(e) => patch({ key: e.target.value, savedApiKeyId: undefined })} onBlur={save} /><button type="button" aria-label={showKey ? tUi("隐藏密钥") : tUi("显示密钥")} onClick={() => setShowKey((v) => !v)}>{showKey ? <EyeOff size={16} /> : <Eye size={16} />}</button><button type="button" onClick={() => void discover()} disabled={busy}>{tUi("检测")}</button></div></label>}
            <label>{tUi("接口地址（Base URL）")}<input aria-label={tUi("服务商接口地址")} value={draft.url} onChange={(e) => patch({ url: e.target.value })} onBlur={save} /></label>
            <ProviderHeadersFields headers={draft.headers || []} onChange={(headers) => { const next = { ...draft, headers }; patch({ headers }); if (!validateProvider(next)) saveProvider(normalizeProvider(next)); }} />
            <ProviderConnectionPreview provider={draft} />
            {(isLoopbackApiUrl(draft.url) || draft.localNoAuth) && <label className="api-local-auth"><input type="checkbox" checked={!!draft.localNoAuth} onChange={(e) => { const next = { ...draft, localNoAuth: e.target.checked }; patch({ localNoAuth: next.localNoAuth }); if (!validateProvider(next)) saveProvider(next); }} /><span>本机服务免密钥（不使用全局 Key）</span></label>}
            <p className="api-access-caption">{tUi("接口格式：")}{draft.kind === 'gemini' ? 'Gemini · /v1beta/models/{model}:generateContent' : draft.kind === 'anthropic' ? 'Anthropic · /v1/messages' : draft.kind === 'azure-openai' ? tUi("Azure OpenAI · /openai/v1/chat/completions（模型 ID 填部署名称）") : draft.kind === 'responses' ? 'OpenAI Responses · /v1/responses' : draft.kind === 'custom' ? tUi("通用 HTTP · 路径及参数由模型配置") : 'OpenAI · /v1/chat/completions'}</p>
            {draft.kind === 'azure-openai' && <label>{tUi("Azure API 版本")}<input aria-label={tUi("Azure API 版本")} value={draft.apiVersion || 'v1'} onChange={(e) => patch({ apiVersion: e.target.value })} onBlur={save} /><small>{tUi("默认 v1；使用日期版本时按部署路径调用。")}</small></label>}
            <details><summary>{tUi("模型目录设置")}</summary><label>{tUi("模型列表路径")}<input aria-label={tUi("模型列表路径")} value={draft.modelsPath} onChange={(e) => patch({ modelsPath: e.target.value })} onBlur={save} /></label><small>{tUi("只用于获取目录。图片、视频的提交与查询路径在各模型中设置。")}</small></details>
            <div className="api-access-actions"><button type="button" onClick={save}>{tUi("保存配置")}</button><span>{draft.enabled ? allowsLocalNoAuth(draft) ? '本机服务免密钥，不使用全局 Key' : tUi("新模型默认使用服务商地址和密钥") : tUi("该服务商下的模型已停用")}</span></div>
        </section>
        {error && <p className="api-access-error" role="alert">{error}</p>}{notice && <p className="api-access-notice" role="status">{notice}</p>}
        <section className="api-access-card">
            <div className="api-access-card-heading"><h4>{tUi("模型 ")}<small>{configs.length}</small></h4><button type="button" disabled={busy} onClick={() => { if (save()) setBrowsing(true); }}><RefreshCw size={14} className={busy ? 'animate-spin' : ''} />{busy ? tUi("获取中…") : tUi("获取模型列表")}</button></div>
            <p className="api-access-caption">{tUi("已保存的是模型配置，未验证生成。启用后，在画布模型列表的“自定义”中选择「")}{draft.name}{tUi("」。每个模型的能力和请求协议在「配置使用」里单独设置。")}</p>
            <div className="api-access-model-add"><input aria-label={tUi("模型 ID")} placeholder={tUi("输入模型 ID，回车添加")} value={modelId} onChange={(event) => setModelId(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addModelId(); } }} /><button type="button" onClick={addModelId}>{tUi("添加")}</button></div>
            <div className="api-access-model-tools"><CustomModelSelect {...dropdown} label={tUi("模型类别")} value={type} options={MODEL_TYPE_OPTIONS} onSelect={(value) => { setType(value as AccessModelType); }} /><button type="button" onClick={() => {
                if (draft.kind === 'custom' && type !== 'Chat') { setEditing({ config: { ...createProviderModel(draft, type, '', 'http'), inheritProviderConnection: false }, existing: false }); return; }
                if (save()) setEditing({ config: createProviderModel(draft, type), existing: false });
            }}><Plus size={14} />{draft.kind === 'custom' && type !== 'Chat' ? tUi("粘贴接口示例") : tUi("手动添加模型")}</button></div>
            <input aria-label={tUi("搜索接入模型")} placeholder={tUi("搜索模型名称或 ID")} value={modelQuery} onChange={(e) => setModelQuery(e.target.value)} />
            <div className="api-access-model-list">{configs.filter((c) => matches(`${c.provider} ${c.modelName}`)).map((c) => <div className="api-access-model" key={c.id}><div><strong>{c.provider}</strong><small>{tUi(MODEL_TYPE_OPTIONS.find((o) => o.value === c.type)?.label || '')} · {c.modelName}</small><small>{modelRequestLabel(c)} · {c.inheritProviderConnection === false ? tUi("独立地址 / 密钥") : tUi("跟随服务商")}</small></div><div className="api-access-model-buttons"><input type="checkbox" aria-label={tUi("启用模型 {0}", c.provider)} disabled={!draft.enabled} checked={c.providerPausedEnabled ?? c.enabled !== false} onChange={(e) => saveProviderModels(provider.id, [{ ...c, enabled: e.target.checked }])} /><button type="button" aria-label={tUi("配置模型 {0}", c.provider)} onClick={() => setEditing({ config: c, existing: true })}>{tUi("配置使用")}</button><button type="button" aria-label={tUi("删除模型 {0}", c.provider)} title={tUi("删除模型")} onClick={() => { if (window.confirm(tUi("移除模型「{0}」？画布和历史记录会保留。", c.provider))) removeProviderModel(c.id); }}><Trash2 size={15} /></button></div></div>)}</div>
            {!configs.length && <div className="api-access-empty"><Plus size={24} /><p>{tUi("获取服务商模型列表，或手动添加一个模型。")}</p></div>}
        </section>
        </>}
        {draft.kind === 'account' && error && <p role="alert" className="api-access-error">{error}</p>}
        <button type="button" className="api-access-remove" onClick={onRemove}>{tUi("移除服务商")}</button>
        {browsing && <ProviderModelBrowser provider={draft} configs={configs} isDark={isDark} onClose={() => setBrowsing(false)} onManual={(modelType) => { setBrowsing(false); setType(modelType); setEditing({ config: createProviderModel(draft, modelType, '', draft.kind === 'custom' && modelType !== 'Chat' ? 'http' : undefined), existing: false }); }} onConfigure={(model) => { setBrowsing(false); setEditing({ config: model, existing: configs.some((c) => c.id === model.id) }); }} />}
        {editing && <CustomModelDialog initial={editing.config} templates={DEFAULT_API_CONFIGS.filter((c) => c.type === editing.config.type && canCopyModelTemplate(c))} editing={editing.existing} isDark={isDark} connection={draft} onClose={() => setEditing(null)} onSave={(config) => { saveProviderModels(provider.id, [config]); setNotice(`模型已配置，未发送生成请求。请在画布模型列表 → 自定义 → ${draft.name} 中选择「${config.provider}」。`); }} />}
    </>;
}


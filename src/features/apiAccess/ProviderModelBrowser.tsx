import { RoundedSelect } from '../../components/UI/RoundedSelect';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Plus, RefreshCw, Search, X } from 'lucide-react';
import { apiConfigManager } from '../../config';
import type { ApiConfig } from '../../config/api.types';
import { createDiscoveredModel } from './discoveredModelConfig';
import { MODEL_TYPE_OPTIONS, type AccessProvider, type AccessModelType } from './providerConfig';
import { fetchProviderModels, MODEL_CATALOG_TIMEOUT_MS, type DiscoveredModel, type DiscoveredModelKind } from './modelDiscovery';
import { ProviderAvatar } from './ProviderAvatar';
import { saveProviderModels } from './providerService';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const tabs = [{ id: 'All', label: '全部' }, { id: 'Chat', label: '文本' }, { id: 'Image', label: '图片' }, { id: 'Video', label: '视频' }, { id: 'Audio', label: '音频' }, { id: 'Unknown', label: '待分类' }];
export function ProviderModelBrowser({ provider, configs, isDark, onClose, onManual, onConfigure }: { provider: AccessProvider; configs: ApiConfig[]; isDark: boolean; onClose: () => void; onManual: (type: AccessModelType) => void; onConfigure: (model: ApiConfig) => void }) {
    useUiLanguage();
    const dialog = useRef<HTMLDialogElement>(null), request = useRef<AbortController | null>(null);
    const [models, setModels] = useState<DiscoveredModel[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState('');
    const [query, setQuery] = useState(''), [tab, setTab] = useState('All'), [collapsed, setCollapsed] = useState<string[]>([]);
    const [manualType, setManualType] = useState<AccessModelType>('Chat');
    const [kinds, setKinds] = useState<Record<string, DiscoveredModelKind>>({});
    const [onlyPrimary, setOnlyPrimary] = useState(false);
    const [warnings, setWarnings] = useState<string[]>([]), [notice, setNotice] = useState('');
    const savedIds = useRef(new Set<string>());
    const load = async () => {
        request.current?.abort(); const controller = new AbortController(); request.current = controller;
        setBusy(true); setError(''); setWarnings([]); setNotice('');
        const timer = setTimeout(() => controller.abort('timeout'), MODEL_CATALOG_TIMEOUT_MS);
        try {
            const list = await fetchProviderModels(provider, apiConfigManager.getGlobalApiKey(), controller.signal, {
                globalBaseUrl: apiConfigManager.getGlobalBaseUrl(),
                onProgress: (rows) => { if (request.current === controller && !controller.signal.aborted) setModels(rows); },
                onWarning: (message) => { if (request.current === controller && !controller.signal.aborted) setWarnings((previous) => previous.includes(message) ? previous : [...previous, message]); },
            });
            if (request.current === controller && !controller.signal.aborted) setModels(list);
        } catch (e) {
            if (request.current === controller) {
                if (controller.signal.aborted) setNotice(controller.signal.reason === 'timeout' ? '获取超时，已保留显示的模型，可刷新或手动添加。' : '已停止获取，已显示的模型仍可添加。');
                else setError(`${(e as Error).message}。已显示的模型会保留，也可手动添加。`);
            }
        } finally { clearTimeout(timer); if (request.current === controller) { request.current = null; setBusy(false); } }
    };
    useEffect(() => { dialog.current?.showModal(); void load(); return () => { const previous = request.current; request.current = null; previous?.abort(); }; }, []);
    const configured = new Map(configs.map((config) => [config.modelName, config]));
    const added = (m: DiscoveredModel) => savedIds.current.has(m.id) || configured.has(m.id);
    const classified = models.map((m) => ({ ...m, kind: configured.get(m.id)?.type as DiscoveredModelKind | undefined
        || (Object.prototype.hasOwnProperty.call(kinds, m.id) ? kinds[m.id] : m.kind) }));
    const visible = onlyPrimary ? classified.filter((m) => m.catalogSource === 'primary') : classified;
    const matches = visible.filter((m) => (tab === 'All' || (m.kind || 'Unknown') === tab) && `${m.name} ${m.id} ${m.group}`.toLowerCase().includes(query.toLowerCase()));
    const groups = [...new Set(matches.map((m) => m.group || '其他'))].sort((a, b) => a.localeCompare(b));
    const add = (rows: DiscoveredModel[]) => {
        const fresh = rows.filter((m) => !added(m) && m.kind && ['Chat', 'Image', 'Video'].includes(m.kind));
        if (!fresh.length) return;
        try {
            const media = fresh.find((m) => m.kind === 'Image' || m.kind === 'Video');
            if (media) { onConfigure(createDiscoveredModel(provider, media, media.kind as AccessModelType)); return; }
            saveProviderModels(provider.id, fresh.map((m) => createDiscoveredModel(provider, m, 'Chat')));
            fresh.forEach((m) => savedIds.current.add(m.id));
            setNotice(`已添加 ${fresh.length} 个对话模型。可在画布模型列表的“自定义”中选择「${provider.name}」。`);
        } catch (e) { setError((e as Error).message); }
    };
    return createPortal(<dialog ref={dialog} className={`api-provider-dialog api-model-browser ${isDark ? 'is-dark' : ''}`} aria-label={tUi("{0} 模型", provider.name)} onCancel={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <header><ProviderAvatar icon={provider.icon} /><h2>{provider.name}{tUi(" 模型")}</h2><button type="button" aria-label={tUi("关闭模型列表")} onClick={onClose}><X size={18} /></button></header>
        <div className="api-model-browser-body">
            <div className="api-access-search"><Search size={16} /><input aria-label={tUi("搜索服务商模型")} placeholder={tUi("搜索模型名称或 ID")} value={query} onChange={(e) => setQuery(e.target.value)} /><button type="button" aria-label={tUi("刷新模型列表")} disabled={busy} onClick={() => void load()}><RefreshCw size={16} className={busy ? 'animate-spin' : ''} /></button></div>
            <small>{tUi("已发现不代表已验证调用权限。类别可修正；图片、视频添加后需确认接口参数。不会发送生成请求。")}</small>
            <div className="api-model-browser-tabs" role="tablist">{tabs.map((item) => <button role="tab" type="button" key={item.id} aria-selected={tab === item.id} onClick={() => { setTab(item.id); if (['Chat', 'Image', 'Video'].includes(item.id)) setManualType(item.id as AccessModelType); }}>{tUi(item.label)}<small>{visible.filter((m) => item.id === 'All' || (m.kind || 'Unknown') === item.id).length}</small></button>)}</div>
            <div className="api-model-browser-progress">
                <label className="api-model-browser-filter"><input type="checkbox" checked={onlyPrimary} onChange={(e) => setOnlyPrimary(e.target.checked)} />{tUi("仅显示主目录模型")}</label>
                <span role="status">{busy ? models.length ? tUi("已发现 {0} 个，可先添加；仍在补充目录…", models.length) : tUi("正在获取模型目录…") : tUi("已发现 {0} 个模型", models.length)}</span>
                {busy && <button type="button" onClick={() => request.current?.abort('cancel')}>{tUi("停止获取")}</button>}
            </div>
            {(error || notice || warnings.length > 0) && <div className="api-model-browser-messages">
                {error && <p role="alert" className="api-access-error">{error}</p>}
                {notice && <p role="status" className="api-access-notice">{notice}</p>}
                {warnings.map((message) => <p className="api-access-notice" key={message}>{message}</p>)}
            </div>}
            <div className="api-model-browser-list">{groups.map((group) => <section key={group}>
                <div className="api-model-group-heading"><button type="button" aria-expanded={!collapsed.includes(group)} onClick={() => setCollapsed((list) => list.includes(group) ? list.filter((v) => v !== group) : [...list, group])}><ChevronDown size={16} style={{ transform: collapsed.includes(group) ? 'rotate(-90deg)' : undefined }} />{group.toUpperCase()} <small>{matches.filter((m) => (m.group || '其他') === group).length}</small></button><button type="button" aria-label={tUi("添加 {0} 分组文本模型", group)} title={tUi("添加此分组的文本模型；媒体模型请逐个配置")} disabled={!matches.some((m) => (m.group || '其他') === group && m.kind === 'Chat' && !added(m))} onClick={() => add(matches.filter((m) => (m.group || '其他') === group && m.kind === 'Chat'))}><Plus size={17} /></button></div>
                {!collapsed.includes(group) && matches.filter((m) => (m.group || '其他') === group).map((m) => <div className="api-model-browser-row" key={m.id}>
                    <span className="api-model-initial">{m.id[0]?.toUpperCase()}</span><span><strong>{m.name}</strong>{m.name !== m.id && <small>{m.id}</small>}<small>{m.catalogSource === 'primary' ? tUi("主目录") : m.catalogSource === 'public' ? tUi("公开目录") : tUi("补充目录")} · {added(m) ? tUi("已配置") : tUi("待添加")}</small>{m.metadata && <small>{tUi("接口信息 · ")}{m.metadata.parameters.length}{tUi(" 个参数")}</small>}</span>
                    <RoundedSelect isDark={isDark} aria-label={tUi("模型 {0} 的类别", m.id)} value={m.kind || 'Unknown'} disabled={added(m)} onValueChange={(selectedValue) => setKinds((previous) => ({ ...previous, [m.id]: selectedValue as DiscoveredModelKind }))}>{tabs.filter((t) => t.id !== 'All').map((t) => <option key={t.id} value={t.id}>{tUi(t.label)}</option>)}</RoundedSelect>
                    <button type="button" aria-label={tUi("添加模型 {0}", m.id)} disabled={added(m) || !m.kind || m.kind === 'Audio' || m.kind === 'Unknown'} title={m.kind === 'Audio' ? tUi("音频模型请在现有音频设置中配置") : !m.kind || m.kind === 'Unknown' ? tUi("请先选择模型类别") : added(m) ? tUi("已添加") : tUi("添加模型")} onClick={() => add([m])}>{added(m) ? tUi("已添加") : <Plus size={16} />}</button>
                </div>)}
            </section>)}{!matches.length && <p>{busy ? tUi("目录返回后会立即显示，也可先手动添加。") : tUi("没有匹配模型，可修改筛选或手动填写模型 ID。")}</p>}</div>
        </div>
        <footer><span>{tUi("保存后在画布“自定义”模型列表中使用")}</span><RoundedSelect isDark={isDark} aria-label={tUi("手动添加模型类别")} value={manualType} onValueChange={(selectedValue) => setManualType(selectedValue as AccessModelType)}>{MODEL_TYPE_OPTIONS.map((item) => <option key={item.value} value={item.value}>{tUi(item.label)}</option>)}</RoundedSelect><button type="button" onClick={() => onManual(manualType)}><Plus size={14} />{tUi("手动添加模型")}</button><button type="button" onClick={onClose}>{tUi("完成")}</button></footer>
    </dialog>, document.body);
}

import { useEffect, useRef, useState } from 'react';
import { FileText, Loader2, Sparkles, X } from 'lucide-react';
import type { ApiConfig } from '../../../config/api.types';
import { apiConfigManager } from '../../../config';
import { tUi } from '../../../i18n/uiLanguage';
import { getSavedApiKeyById, listUserCustomSavedApiKeys, SAVED_API_KEYS_CHANGED_EVENT } from '../../../utils/savedApiKeys';
import { applyModelAssistantProposal, modelAssistantIssues, modelAssistantMediaPath, type ModelAssistantProposal } from '../../../features/apiAccess/modelConfigAssistant';
import { generateModelAssistantProposal, readModelAssistantSettings, saveModelAssistantSettings } from '../../../features/apiAccess/modelConfigAssistantRequest';
import { CustomModelSelect, type CustomModelSelectState } from './CustomModelSelect';

type Props = {
    config: ApiConfig;
    connection?: { url: string; key: string; savedApiKeyId?: string };
    dropdown: CustomModelSelectState;
    onApply: (config: ApiConfig) => void;
};

export default function CustomModelAssistant({ config, connection, dropdown, onApply }: Props) {
    const [open, setOpen] = useState(false);
    const [text, setText] = useState('');
    const [file, setFile] = useState<File | null>(null);
    const fileInput = useRef<HTMLInputElement>(null);
    const [settings, setSettings] = useState(readModelAssistantSettings);
    const [newKey, setNewKey] = useState('');
    const [keys, setKeys] = useState(listUserCustomSavedApiKeys);
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [proposal, setProposal] = useState<{ value: ModelAssistantProposal; signature: string } | null>(null);
    const request = useRef<AbortController | null>(null);
    const signature = JSON.stringify([config, connection]);
    const latestSignature = useRef(signature); latestSignature.current = signature;
    const models = apiConfigManager.getConfigs().filter(model => model.type === 'Chat' && model.enabled !== false);
    const model = models.find(item => item.id === settings.modelId);
    const modelOptions = [...models].sort((a, b) => Number(!a.id.includes('deepseek')) - Number(!b.id.includes('deepseek')))
        .map(item => ({ value: item.id, label: `${item.provider} · ${item.modelName}` }));
    if (!model) modelOptions.unshift({ value: settings.modelId, label: tUi('原助手模型不可用，请重新选择') });
    useEffect(() => {
        const refresh = () => setKeys(listUserCustomSavedApiKeys());
        window.addEventListener(SAVED_API_KEYS_CHANGED_EVENT, refresh);
        return () => { window.removeEventListener(SAVED_API_KEYS_CHANGED_EVENT, refresh); request.current?.abort(); request.current = null; };
    }, []);
    useEffect(() => {
        request.current?.abort(); request.current = null; setBusy(''); setProposal(null);
    }, [signature]);
    const invalidate = () => {
        request.current?.abort(); request.current = null;
        setBusy(''); setProposal(null); setError(''); setNotice('');
    };
    const saveSettings = () => {
        const next = saveModelAssistantSettings(settings, newKey);
        setSettings(next); setNewKey(''); setKeys(listUserCustomSavedApiKeys());
        return next;
    };
    const generate = async () => {
        invalidate();
        const controller = new AbortController(); request.current = controller;
        const startSignature = signature;
        try {
            const savedSettings = saveSettings();
            const effective = { ...config, url: connection && config.inheritProviderConnection !== false ? connection.url
                : config.followGlobalBaseUrl === true ? apiConfigManager.getGlobalBaseUrl() : config.url };
            const value = await generateModelAssistantProposal({ settings: savedSettings, text, file, current: effective,
                secrets: [config.key, getSavedApiKeyById(config.savedApiKeyId)?.key || '', connection?.key || '', getSavedApiKeyById(connection?.savedApiKeyId)?.key || ''],
                signal: controller.signal, onStatus: status => { if (request.current === controller) setBusy(status); } });
            if (request.current === controller && !controller.signal.aborted && latestSignature.current === startSignature) setProposal({ value, signature: startSignature });
        } catch (cause) {
            if (request.current === controller && !controller.signal.aborted) setError(cause instanceof Error ? cause.message : tUi('配置生成失败，请重试'));
        } finally {
            if (request.current === controller) { request.current = null; setBusy(''); }
        }
    };
    const candidate = proposal ? { ...config, ...proposal.value.patch } : null;
    const protocol = candidate?.customProtocol;
    const issues = proposal ? modelAssistantIssues(config, proposal.value) : [];
    const editPreview = (field: 'provider' | 'modelName' | 'url', value: string) => {
        setError('');
        setProposal(previous => previous && ({ ...previous, value: { ...previous.value, patch: { ...previous.value.patch, [field]: value } } }));
    };
    const typeLabel = (type: ApiConfig['type']) => tUi(type === 'Image' ? '绘画' : type === 'Video' ? '视频' : '对话');
    return <div className="model-assistant" onKeyDown={event => { if (event.key === 'Enter' && (event.target as HTMLElement).tagName === 'INPUT') event.preventDefault(); }}>
        <div className="model-assistant-heading"><h3>{tUi('接口设置')}</h3>
            <button type="button" aria-expanded={open} onClick={() => { if (open) invalidate(); setOpen(!open); }}><Sparkles size={14} />{tUi('AI 帮我配置')}</button>
        </div>
        {open && <div className="model-assistant-content">
            <p>{tUi('粘贴文档或网址，自动识别类别、模型 ID 和接口地址，核对后再应用。')}</p>
            <details className="model-assistant-settings">
                <summary>{tUi('LLM 设置')}<span>{model?.provider || 'DeepSeek'}</span></summary>
                <div className="model-assistant-settings-fields">
                    <label><span>{tUi('助手模型')}</span><CustomModelSelect {...dropdown} label={tUi('助手模型')} value={settings.modelId} options={modelOptions} onSelect={modelId => { invalidate(); setSettings({ modelId }); setNewKey(''); }} /></label>
                    <p>{tUi('沿用所选模型的接口地址和 Key，也可以为助手单独选择 Key。')}</p>
                    <label><span>{tUi('助手 API Key')}</span><CustomModelSelect {...dropdown} label={tUi('助手 API Key')} value={settings.savedApiKeyId || 'model'}
                        options={[{ value: 'model', label: tUi('沿用模型 Key') },
                            ...(settings.savedApiKeyId && !keys.some(key => key.id === settings.savedApiKeyId) ? [{ value: settings.savedApiKeyId, label: tUi('原 Key 已删除，请重新选择') }] : []),
                            ...keys.map(key => ({ value: key.id, label: key.label }))]}
                        onSelect={savedApiKeyId => { invalidate(); setSettings({ ...settings, savedApiKeyId: savedApiKeyId === 'model' ? undefined : savedApiKeyId }); setNewKey(''); }} /></label>
                    <label><span>{tUi('或填写新的助手 Key')}</span><input aria-label={tUi('新的助手 Key')} type="password" autoComplete="off" value={newKey} placeholder={tUi('留空沿用上面的选择')} onChange={event => { invalidate(); setNewKey(event.target.value); }} /></label>
                    <div className="model-assistant-actions"><button type="button" onClick={() => { try { saveSettings(); setError(''); setNotice(tUi('LLM 设置已保存，新 Key 可在常用 Key 中管理。')); } catch (cause) { setError((cause as Error).message); } }}>{tUi('保存 LLM 设置')}</button></div>
                </div>
            </details>
            <textarea aria-label={tUi('接口文档或网址')} rows={4} value={text} disabled={!!busy}
                placeholder={tUi('粘贴当前模型的请求、响应和任务查询说明，或输入完整文档网址…')}
                onChange={event => { invalidate(); setText(event.target.value); setFile(null); }} />
            {file && <div className="model-assistant-file"><FileText size={14} /><span>{file.name}</span><button type="button" aria-label={tUi('移除接口文档')} onClick={() => { invalidate(); setFile(null); }}><X size={14} /></button></div>}
            <input ref={fileInput} type="file" hidden accept=".txt,.md,.markdown,.json,.yaml,.yml,.pdf,.docx" aria-label={tUi('上传接口文档')}
                onChange={event => { const picked = event.target.files?.[0]; if (picked) { invalidate(); setFile(picked); setText(''); } event.target.value = ''; }} />
            <div className="model-assistant-actions"><button type="button" disabled={!!busy} onClick={() => fileInput.current?.click()}><FileText size={14} />{tUi('上传文档')}</button>
                {busy ? <button type="button" onClick={() => { invalidate(); setNotice(tUi('已停止，原表单未修改。')); }}>{tUi('停止')}</button>
                    : <button type="button" className="model-assistant-primary" disabled={!text.trim() && !file} onClick={generate}><Sparkles size={14} />{tUi('生成配置')}</button>}
            </div>
            <p className="model-assistant-footnote">{tUi('文档脱敏后交给助手分析；仅调用 LLM，不会试运行绘画或视频。登录网页请粘贴正文。')}</p>
            {busy && <p role="status" className="model-assistant-status"><Loader2 size={14} className="animate-spin" />{tUi(busy)}</p>}
            {error && <p role="alert" className="model-assistant-error">{error}</p>}
            {notice && <p role="status">{notice}</p>}
            {proposal && candidate && <div className="model-assistant-preview" aria-label={tUi('配置预览')}>
                <strong>{tUi(issues.length ? '配置草稿 · 待补充' : '配置草稿 · 待核对')}</strong>
                <p>{proposal.value.summary}</p>
                {Object.keys(proposal.value.patch).length > 0 && <div className="model-assistant-preview-fields">
                    <label><span>{tUi('显示名称')}</span><input aria-label={tUi('预览显示名称')} value={candidate.provider} onChange={event => editPreview('provider', event.target.value)} /></label>
                    <label><span>{tUi('模型 ID')}</span><input aria-label={tUi('预览模型 ID')} value={candidate.modelName} placeholder={tUi('填写服务商实际模型 ID')} onChange={event => editPreview('modelName', event.target.value)} /></label>
                    {(proposal.value.modelIds?.length || 0) > 1 && <label><span>{tUi('文档中的模型')}</span><CustomModelSelect {...dropdown} label={tUi('文档中的模型')} value={candidate.modelName}
                        options={proposal.value.modelIds!.map(id => ({ value: id, label: id }))} onSelect={value => editPreview('modelName', value)} /></label>}
                    <label><span>API Base URL</span><input aria-label={tUi('预览 API Base URL')} value={candidate.url} placeholder="https://api.example.com" onChange={event => editPreview('url', event.target.value)} /></label>
                </div>}
                {Object.keys(proposal.value.patch).length > 0 && <dl>
                    <dt>{tUi('模型类别')}</dt><dd>{typeLabel(candidate.type)}{candidate.type !== config.type && <span> · {tUi('应用后从{0}切换为{1}', typeLabel(config.type), typeLabel(candidate.type))}</span>}</dd>
                    <dt>{tUi('接口地址')}</dt><dd>{candidate.url.replace(/\/+$/, '')}{protocol ? modelAssistantMediaPath(candidate.url, protocol.path) : ''}</dd>
                    <dt>{tUi('协议')}</dt><dd>{candidate.type === 'Chat' ? candidate.nativeChat?.protocol || (candidate.chatProtocol === 'responses' ? 'Responses' : 'Chat Completions') : `${protocol?.format === 'multipart' ? '文件表单' : 'JSON'} · ${protocol?.poll ? '异步任务' : '同步结果'}`}</dd>
                    {protocol && <><dt>{tUi('参考图')}</dt><dd>{/"\$(images|firstImage|lastImage|imageParts)"/.test(JSON.stringify(protocol.body)) ? tUi('已关联画布参考图') : tUi('未配置参考图')}</dd></>}
                    {candidate.durations?.length ? <><dt>{tUi('时长')}</dt><dd>{candidate.durations.join('、')}</dd></> : null}
                    {candidate.resolutions?.length ? <><dt>{tUi('分辨率')}</dt><dd>{candidate.resolutions.join('、')}</dd></> : null}
                </dl>}
                {issues.length > 0 && <ul className="model-assistant-error">{issues.map((item, index) => <li key={index}>{item}</li>)}</ul>}
                {proposal.value.warnings.length > 0 && <ul>{proposal.value.warnings.map((item, index) => <li key={index}>{item}</li>)}</ul>}
                {Object.keys(proposal.value.patch).length > 0 && <details><summary>{tUi('查看完整配置')}</summary><pre>{JSON.stringify(proposal.value.patch, null, 2)}</pre></details>}
                <div className="model-assistant-actions"><button type="button" onClick={() => setProposal(null)}>{tUi('放弃结果')}</button>
                    <button type="button" className="model-assistant-primary" disabled={!!issues.length} onClick={() => {
                        try {
                            if (proposal.signature !== latestSignature.current) throw new Error(tUi('表单已变化，请重新生成配置'));
                            const next = applyModelAssistantProposal(config, proposal.value, connection?.url);
                            onApply(next); setProposal(null); setNotice(tUi('已应用到表单，请核对后点击底部保存。'));
                        } catch (cause) { setError((cause as Error).message); }
                    }}>{tUi('应用到表单')}</button></div>
            </div>}
        </div>}
    </div>;
}

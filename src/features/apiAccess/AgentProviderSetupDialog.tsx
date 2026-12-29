import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Eye, EyeOff, Loader2, Sparkles, X } from 'lucide-react';
import { apiConfigManager } from '../../config';
import type { ApiConfig } from '../../config/api.types';
import { CustomModelSelect } from '../../components/panels/settings/CustomModelSelect';
import type { NodeDropdownActive } from '../../components/UI/NodeParamDropdown';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { ASSISTANT_DEFAULT_MODEL, modelAssistantIssues, type ModelAssistantProposal } from './modelConfigAssistant';
import { generateModelAssistantProposal, modelAssistantReady, readModelAssistantSettings, saveModelAssistantSettings } from './modelConfigAssistantRequest';
import { agentSetupDraft, completeAgentSetup, withCanvasOptions, type AgentSetupDraft } from './agentProviderSetup';
import { openProviderWebsite } from './openProviderWebsite';
import { isDeepSeekOfficialChatModel } from '../../utils/deepseekOfficial';
import type { AccessProvider } from './providerConfig';

const DEEPSEEK_KEY_URL = 'https://platform.deepseek.com/api_keys';
/** 向导只用 DeepSeek 官方渠道；旧设置指向第三方渠道时回到默认官方模型。 */
function officialSettings() {
    const saved = readModelAssistantSettings();
    return isDeepSeekOfficialChatModel(saved.modelId) ? saved : { modelId: ASSISTANT_DEFAULT_MODEL };
}
type Props = { isDark: boolean; onClose: () => void; onDone: (provider: AccessProvider, model: ApiConfig) => void };

/** 让 Agent 帮我接入：DeepSeek 读文档生成配置，用户核对后创建服务商和模型。 */
export function AgentProviderSetupDialog({ isDark, onClose, onDone }: Props) {
    useUiLanguage();
    const dialog = useRef<HTMLDialogElement>(null);
    const request = useRef<AbortController | null>(null);
    const [text, setText] = useState('');
    const [key, setKey] = useState('');
    const [showKey, setShowKey] = useState(false);
    const [known, setKnown] = useState({ name: '', url: '', modelName: '' });
    const [settings, setSettings] = useState(officialSettings);
    const [assistantKey, setAssistantKey] = useState('');
    const [ready, setReady] = useState(() => modelAssistantReady(officialSettings()));
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const [result, setResult] = useState<{ draft: AgentSetupDraft; proposal: ModelAssistantProposal } | null>(null);
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const dropdown = { isDark, activeDropdown, setActiveDropdown };
    useEffect(() => { dialog.current?.showModal(); return () => request.current?.abort(); }, []);
    // 自动查文档依赖 DeepSeek 官方搜索接口，只列官方渠道模型。
    const models = apiConfigManager.getConfigs().filter(model => model.type === 'Chat' && model.enabled !== false && isDeepSeekOfficialChatModel(model.id));
    const assistant = models.find(model => model.id === settings.modelId);
    const modelOptions = models.map(model => ({ value: model.id, label: `${model.provider} · ${model.modelName}` }));
    const reset = () => { request.current?.abort(); request.current = null; setBusy(''); setResult(null); setError(''); };

    const generate = async () => {
        reset();
        const controller = new AbortController(); request.current = controller;
        try {
            const saved = saveModelAssistantSettings(settings, assistantKey);
            setSettings(saved); setAssistantKey('');
            if (!modelAssistantReady(saved)) { setReady(false); throw new Error(tUi('请先填写 DeepSeek 官方 API Key')); }
            setReady(true);
            const draft = agentSetupDraft({ ...known, key });
            const proposal = await generateModelAssistantProposal({ settings: saved, text, file: null, current: draft.model, secrets: [key],
                research: known, signal: controller.signal, onStatus: status => { if (request.current === controller) setBusy(status); } });
            if (request.current === controller) setResult({ draft, proposal });
        } catch (cause) {
            if (request.current === controller && !controller.signal.aborted) setError(cause instanceof Error ? cause.message : tUi('配置生成失败，请重试'));
        } finally {
            if (request.current === controller) { request.current = null; setBusy(''); }
        }
    };
    const edit = (field: 'provider' | 'modelName' | 'url', value: string) => {
        setError('');
        setResult(prev => prev && { ...prev, proposal: { ...prev.proposal, patch: { ...prev.proposal.patch, [field]: value } } });
    };
    const finish = () => {
        if (!result) return;
        try {
            const { provider, model } = completeAgentSetup(result.draft, result.proposal);
            onDone(provider, model);
        } catch (cause) { setError((cause as Error).message); }
    };
    const candidate = result ? withCanvasOptions({ ...result.draft.model, ...result.proposal.patch }) : null;
    const issues = result ? modelAssistantIssues(result.draft.model, result.proposal) : [];
    const typeLabel = (type: ApiConfig['type']) => tUi(type === 'Image' ? '绘画' : type === 'Video' ? '视频' : '对话');

    return createPortal(<dialog ref={dialog} aria-label={tUi('让 Agent 帮我接入')} className={`api-provider-dialog api-agent-setup${isDark ? ' is-dark' : ''}`}
        onCancel={(e) => { if (activeDropdown) { e.preventDefault(); setActiveDropdown(null); } else onClose(); }} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <header><h2>{tUi('让 Agent 帮我接入')}</h2><button type="button" aria-label={tUi('关闭')} onClick={onClose}><X size={18} /></button></header>
        <form className="api-agent-setup-body" onSubmit={(e) => { e.preventDefault(); if (result) finish(); else void generate(); }}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') e.preventDefault(); }}>
            <p className="api-agent-setup-lead">{tUi('输入模型名称、模型页网址或粘贴接口文档。只给网址或名称时，Agent 会用 DeepSeek 搜索自己查找 API 文档，再生成配置，核对后一键创建服务商和模型。')}</p>
            <label>{tUi('接口文档')}<textarea aria-label={tUi('接口文档或网址')} rows={7} value={text} disabled={!!busy}
                placeholder={tUi('例如：SoonStudio gpt-image-2.5-flare，或模型页网址；也可粘贴 cURL / 接口文档…')}
                onChange={(e) => { reset(); setText(e.target.value); }} /></label>
            <label>{tUi('服务商 API Key')}<div className="api-access-key"><input aria-label={tUi('服务商 API Key')} type={showKey ? 'text' : 'password'} autoComplete="off" value={key}
                placeholder={tUi('只保存在本机，不会发给 Agent')} onChange={(e) => { setKey(e.target.value); setError(''); }} />
                <button type="button" aria-label={showKey ? tUi('隐藏密钥') : tUi('显示密钥')} onClick={() => setShowKey(v => !v)}>{showKey ? <EyeOff size={16} /> : <Eye size={16} />}</button></div></label>
            <details><summary>{tUi('已知信息（可选）')}</summary>
                <label>{tUi('服务商名称')}<input aria-label={tUi('已知服务商名称')} value={known.name} onChange={(e) => { reset(); setKnown({ ...known, name: e.target.value }); }} /></label>
                <label>{tUi('接口地址（Base URL）')}<input aria-label={tUi('已知接口地址')} value={known.url} placeholder="https://api.example.com" onChange={(e) => { reset(); setKnown({ ...known, url: e.target.value }); }} /></label>
                <label>{tUi('模型 ID')}<input aria-label={tUi('已知模型 ID')} value={known.modelName} onChange={(e) => { reset(); setKnown({ ...known, modelName: e.target.value }); }} /></label>
            </details>
            <section className="api-agent-setup-llm">
                <div><Sparkles size={14} /><span>{tUi('由 {0} 分析', assistant ? `${assistant.provider}` : 'DeepSeek')}</span>{ready && <small>{tUi('已就绪')}</small>}</div>
                {!ready && <label>{tUi('DeepSeek 官方 API Key')}<input aria-label={tUi('DeepSeek 官方 API Key')} type="password" autoComplete="off" value={assistantKey}
                    placeholder="sk-..." onChange={(e) => { setAssistantKey(e.target.value); setError(''); }} />
                    <small>{tUi('只需填写一次，保存在常用 Key 中。')}<a href={DEEPSEEK_KEY_URL} onClick={(e) => { e.preventDefault(); void openProviderWebsite(DEEPSEEK_KEY_URL).catch(() => setError(tUi('无法打开网站，请复制链接到浏览器打开'))); }}>{tUi('获取 Key')} ↗</a></small></label>}
                <details><summary>{tUi('更换分析模型')}</summary>
                    <CustomModelSelect {...dropdown} label={tUi('分析模型')} value={settings.modelId} options={modelOptions}
                        onSelect={(modelId) => { reset(); const next = { modelId }; setSettings(next); setReady(modelAssistantReady(next)); }} />
                </details>
            </section>
            {busy && <p role="status" className="api-agent-setup-status"><Loader2 size={14} className="animate-spin" />{tUi(busy)}</p>}
            {error && <p role="alert" className="api-access-error">{error}</p>}
            {result && candidate && <section className="api-agent-setup-preview" aria-label={tUi('配置预览')}>
                <strong>{tUi(issues.length ? '配置草稿 · 待补充' : '配置草稿 · 请核对')}</strong>
                <p>{result.proposal.summary}</p>
                {Object.keys(result.proposal.patch).length > 0 && <>
                    <label>{tUi('显示名称')}<input aria-label={tUi('预览显示名称')} value={candidate.provider} onChange={(e) => edit('provider', e.target.value)} /></label>
                    <label>{tUi('模型 ID')}{(result.proposal.modelIds?.length || 0) > 1
                        ? <CustomModelSelect {...dropdown} label={tUi('预览模型 ID')} value={candidate.modelName} options={result.proposal.modelIds!.map(id => ({ value: id, label: id }))} onSelect={(value) => edit('modelName', value)} />
                        : <input aria-label={tUi('预览模型 ID')} value={candidate.modelName} onChange={(e) => edit('modelName', e.target.value)} />}</label>
                    <label>API Base URL<input aria-label={tUi('预览 API Base URL')} value={candidate.url} placeholder="https://api.example.com" onChange={(e) => edit('url', e.target.value)} /></label>
                    <dl><dt>{tUi('模型类别')}</dt><dd>{typeLabel(candidate.type)}</dd>
                        <dt>{tUi('协议')}</dt><dd>{candidate.type === 'Chat' ? candidate.nativeChat?.protocol || (candidate.chatProtocol === 'responses' ? 'Responses' : 'Chat Completions')
                            : `POST ${candidate.customProtocol?.path || ''} · ${candidate.customProtocol?.poll ? tUi('异步任务') : tUi('同步结果')}`}</dd>
                        {candidate.ratios?.length ? <><dt>{tUi('比例')}</dt><dd>{candidate.ratios.join('、')}</dd></> : null}
                        {candidate.resolutions?.length ? <><dt>{tUi('分辨率')}</dt><dd>{candidate.resolutions.join('、')}</dd></> : null}
                        {candidate.durations?.length ? <><dt>{tUi('时长')}</dt><dd>{candidate.durations.join('、')}</dd></> : null}
                        {candidate.qualities?.length ? <><dt>{tUi('画质')}</dt><dd>{candidate.qualities.join('、')}</dd></> : null}
                        {candidate.customProtocol ? <><dt>{tUi('素材输入')}</dt><dd>{[['$images', '参考图'], ['$firstImage', '首帧'], ['$lastImage', '尾帧'], ['$videos', '参考视频'], ['$firstVideo', '输入视频'], ['$audios', '参考音频'], ['$mask', '蒙版']].filter(([key]) => JSON.stringify(candidate.customProtocol!.body).includes(`"${key}"`)).map(([, label]) => tUi(label)).join('、') || tUi('无')}</dd></> : null}</dl>
                </>}
                {issues.length > 0 && <ul className="api-access-error">{issues.map((item, i) => <li key={i}>{item}</li>)}</ul>}
                {result.proposal.warnings.length > 0 && <ul>{result.proposal.warnings.map((item, i) => <li key={i}>{item}</li>)}</ul>}
                {Object.keys(result.proposal.patch).length > 0 && <details><summary>{tUi('查看完整配置')}</summary><pre>{JSON.stringify(result.proposal.patch, null, 2)}</pre></details>}
            </section>}
        </form>
        <footer><span>{tUi('Agent 只调用对话模型分析文档，不会发起绘画或视频生成。')}</span>
            {busy ? <button type="button" onClick={reset}>{tUi('停止')}</button> : <button type="button" onClick={result ? () => setResult(null) : onClose}>{result ? tUi('重新生成') : tUi('取消')}</button>}
            {result ? <button type="button" className="api-access-primary" disabled={!!issues.length} onClick={finish}>{tUi('创建服务商和模型')}</button>
                : <button type="button" className="api-access-primary" disabled={!!busy || !text.trim()} onClick={() => void generate()}><Sparkles size={14} />{tUi('生成配置')}</button>}
        </footer>
    </dialog>, document.body);
}

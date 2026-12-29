import { normalizeProviderBaseUrl, providerModelsUrl, type AccessProvider } from './providerConfig';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function ProviderConnectionPreview({ provider }: { provider: AccessProvider }) {
    useUiLanguage();
    if (provider.kind === 'account' || !provider.url.trim()) return null;
    try { normalizeProviderBaseUrl(provider.url); providerModelsUrl(provider); }
    catch { return <p className="api-access-notice">{tUi("请填写 HTTP/HTTPS 基础地址；不要包含密钥或查询参数。")}</p>; }
    return <div className="api-access-connection-preview">
        <small>{tUi("目录只用于发现模型；不提供目录的接口也可手动添加模型。")}</small>
        {provider.kind === 'responses' && <small>{tUi("Responses 类型用于对话。绘画需单独确认 Images API 或自定义 HTTP 参数；当前接入页不提供 Responses 流式生图适配。")}</small>}
    </div>;
}

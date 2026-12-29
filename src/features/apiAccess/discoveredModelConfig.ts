import { DEFAULT_API_CONFIGS, getRatiosForModel, getResolutionsForModel, getDurationsForModel } from '../../config/api.constants';
import { matchBuiltinMediaTemplate, suggestCanvasUiTemplate } from '../../config/customModelTemplates';
import type { DiscoveredModel } from './modelDiscovery';
import { applyProvider, createProviderModel, type AccessModelType, type AccessProvider } from './providerConfig';

export function createDiscoveredModel(provider: AccessProvider, row: DiscoveredModel, type: AccessModelType) {
    const metadata = row.metadata;
    const describedRequest = metadata?.request || metadata?.note || metadata?.schema || metadata?.protocol === 'responses' || metadata?.endpoints.some((endpoint) => endpoint.startsWith('/'));
    const config = createProviderModel(provider, type, row.id, type === 'Chat' || (!describedRequest && matchBuiltinMediaTemplate(row.id, type)) ? undefined : 'http');
    config.provider = row.name;
    if (row.channelGroups?.length) config.channelGroups = row.channelGroups;
    if (metadata) {
        const { parameters, endpoints, schema, note } = metadata;
        config.discoveredMetadata = { parameters, endpoints, ...(schema ? { schema } : {}), ...(note ? { note } : {}) };
        if (type === 'Chat' && metadata.protocol) {
            config.chatProtocol = metadata.protocol === 'responses' ? 'responses' : 'chat';
            config.nativeChat = metadata.protocol === 'gemini' || metadata.protocol === 'anthropic' ? { protocol: metadata.protocol } : undefined;
        }
        if (type !== 'Chat' && metadata.request) {
            config.templateId = undefined;
            config.customProtocol = { ...metadata.request, ...(type === 'Video' ? { base64Paths: [] } : {}) };
            Object.assign(config, metadata.options);
            config.autoMatchTemplate = false;
            if (metadata.requestOrigin && new URL(provider.url).origin !== metadata.requestOrigin) {
                config.customProtocol.path = '';
                config.discoveredMetadata.note = '目录示例指向其他地址，请手动确认提交路径';
            }
        }
        if (type !== 'Chat' && metadata.note && !metadata.request && config.customProtocol) config.customProtocol.path = '';
        if (type === 'Image' && metadata.protocol === 'responses' && config.customProtocol
            && (!metadata.request || !('input' in metadata.request.body) || !('tools' in metadata.request.body))) {
            config.customProtocol.path = '';
            config.discoveredMetadata.note = '目录标记为 Responses 生图，不能直接套用 Images API。请确认服务商提供 Images API，或补充自定义 HTTP 的请求与返回映射；当前不提供 Responses 流式生图适配。';
        }
    }
    if (type !== 'Chat') {
        config.canvasUiTemplateId = suggestCanvasUiTemplate(row.id, type, DEFAULT_API_CONFIGS);
        if (config.customProtocol && config.canvasUiTemplateId) {
            config.ratios = metadata?.options?.ratios || getRatiosForModel(config.canvasUiTemplateId);
            config.resolutions = metadata?.options?.resolutions || getResolutionsForModel(config.canvasUiTemplateId);
            if (type === 'Video') config.durations = metadata?.options?.durations || getDurationsForModel(config.canvasUiTemplateId);
        }
    }
    return applyProvider(config, provider);
}

import { createGeminiImageProtocol, normalizeCustomMediaResponse } from '../../config/customMediaProtocol';
import { buildGeminiImageOfficialPayload, toGeminiImageOfficialInlineData } from './geminiImageOfficialRequestAdapter';

/** Some image gateways inject a Vertex-only imageOutputOptions into Gemini requests.
 * Only an explicit schema rejection is safe to retry; keep the same provider, key and wire model.
 */
type GeminiImageRequest = { endpoint: string; headers: HeadersInit; payload: FormData | Record<string, unknown> };
type GeminiImageIO = { fetch: (url: string, init?: RequestInit) => Promise<Response>; toDataUrl: (blob: Blob) => Promise<string> };

export async function retryGeminiImageSchemaError(input: GeminiImageRequest & { response: Response }, io: GeminiImageIO): Promise<Response> {
    const { response, endpoint } = input;
    if (![400, 422].includes(response.status) || !/\/v1\/images\/(edits|generations)(\?|$)/.test(endpoint)) return response;
    const error = await response.clone().text();
    if (!/Unknown name\s+["']imageOutputOptions["']/i.test(error.replace(/\\"/g, '"')) || !/generation_config\.image_config/i.test(error)) return response;
    return await submitGeminiImageNative(input, io) ?? response;
}

/** Returns null when the request cannot be represented without dropping fields. */
export async function submitGeminiImageNative(input: GeminiImageRequest, io: GeminiImageIO): Promise<Response | null> {
    const { endpoint, payload } = input;
    if (!/\/v1\/images\/(edits|generations)(\?|$)/.test(endpoint)) return null;
    const form = payload instanceof FormData;
    const fields = form ? Object.fromEntries(payload.entries()) : payload;
    const model = String(fields.model || '');
    if (!/^(gemini-[\w.-]*(image|nano-banana)[\w.-]*|nano-banana[\w.-]*)$/.test(model)) return null;
    const supported = new Set(['model', 'prompt', 'image', 'image[]', 'image_size', 'aspect_ratio', 'response_format', 'n']);
    if (Object.keys(fields).some(key => !supported.has(key)) || (fields.n !== undefined && Number(fields.n) !== 1)) return null;
    const references = form ? [...payload.getAll('image'), ...payload.getAll('image[]')]
        : Array.isArray(fields.image) ? fields.image : fields.image ? [fields.image] : [];
    if (references.length > 14) return null;
    const inlineDataParts = await Promise.all(references.map(async (source) => {
        let dataUrl: string;
        if (source instanceof Blob) dataUrl = await io.toDataUrl(source);
        else if (typeof source === 'string' && source.startsWith('data:image/')) dataUrl = source;
        else if (typeof source === 'string' && /^https?:\/\//i.test(source)) {
            const imageResponse = await io.fetch(source);
            if (!imageResponse.ok) throw new Error(`读取参考图失败: HTTP ${imageResponse.status}`);
            dataUrl = await io.toDataUrl(await imageResponse.blob());
        } else throw new Error('Gemini 兼容重试无法读取参考图');
        if (!/^data:image\/[\w.+-]+;base64,\S+/.test(dataUrl)) throw new Error('Gemini 兼容重试参考图数据无效');
        return toGeminiImageOfficialInlineData(dataUrl);
    }));
    const nativeEndpoint = endpoint.replace(/\/v1\/images\/(edits|generations)(\?.*)?$/, `/v1beta/models/${encodeURIComponent(model)}:generateContent`);
    const headers = new Headers(input.headers);
    headers.set('Content-Type', 'application/json');
    const body = buildGeminiImageOfficialPayload({
        prompt: String(fields.prompt || ''),
        aspectRatio: typeof fields.aspect_ratio === 'string' && fields.aspect_ratio !== 'Auto' ? fields.aspect_ratio : undefined,
        imageSize: String(fields.image_size || '').replace(/^512px$/, '512'),
        includeImageSize: Boolean(fields.image_size), inlineDataParts,
    });
    const nativeResponse = await io.fetch(nativeEndpoint, { method: 'POST', headers, body: JSON.stringify(body) });
    if (!nativeResponse.ok) return nativeResponse;
    const result = await nativeResponse.json();
    // Intermediate thought images are not final generations.
    for (const candidate of result.candidates || []) {
        if (Array.isArray(candidate.content?.parts)) candidate.content.parts = candidate.content.parts.filter((part: { thought?: boolean }) => !part.thought);
    }
    return new Response(JSON.stringify(normalizeCustomMediaResponse(result, createGeminiImageProtocol())), {
        status: 200, headers: { 'Content-Type': 'application/json' },
    });
}

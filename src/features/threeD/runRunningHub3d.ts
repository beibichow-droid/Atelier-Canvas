import { runRunningHubTask } from '../../utils/runningHubTask';
import { detectFormat, type ThreeDGenerationRequest, type ThreedMeta } from './threeDModel';

const MESH = /^(glb|gltf|obj|fbx|usdz|stl|ply)$/i;
const IMAGE = /^(png|jpe?g|webp|gif)$/i;

/** RunningHub 3D（Hunyuan3D / Hitem3D / Meshy）：提交任务并取回模型文件。 */
export async function runRunningHub3dGeneration(request: ThreeDGenerationRequest, options: {
    apiKey: string; onQueued?: (info: { requestId: string }) => void;
}): Promise<ThreedMeta> {
    const prompt = [request.prompt, ...request.textContents].filter(Boolean).join('\n').trim();
    const results = await runRunningHubTask({ modelId: request.model, apiKey: options.apiKey, prompt, images: request.imageUrls,
        onQueued: requestId => options.onQueued?.({ requestId }) });
    const typed = results.map(item => ({ ...item, format: (item.outputType || detectFormat(item.url) || '').toLowerCase() }));
    const meshes = typed.filter(item => MESH.test(item.format));
    const model = meshes.find(item => item.format === 'glb') || meshes[0];
    if (!model) throw new Error('RunningHub 未返回 3D 模型文件');
    const thumbnail = typed.find(item => IMAGE.test(item.format))?.url;
    return {
        asset_source: 'generated', imported_asset_kind: 'object', display_name: prompt.slice(0, 48) || '3D',
        source_url: model.url, source_format: model.format, rendered_image_url: thumbnail, src_thumbnail_url: thumbnail,
        caption: prompt || undefined,
        lod_assets: meshes.filter(item => item !== model).map(item => ({ format: item.format, level: item.format, url: item.url })),
    };
}

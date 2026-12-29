import type { CanvasNode } from '../../types';
import type { ToolboxRunContext } from './toolboxService';
import { extendedToolKinds } from './toolboxExtendedDefinitions';
import { jsonBlob, type ToolboxOutput } from './toolboxArtifacts';

export type ExtendedPrepared = {
    modelId: string; prompt: string; node?: CanvasNode;
    run: (task: string) => Promise<ToolboxOutput>;
    document?: (task: string) => Promise<{ files: { name: string; blob: Blob }[]; details: unknown }>;
};
export async function prepareExtendedTool(id: string, p: Record<string, unknown>, c: ToolboxRunContext): Promise<ExtendedPrepared> {
    const empty = async () => { throw new Error('队列任务由生成宿主完成，不能再次执行'); };
    if (id === 'file-convert') {
        const runtime = await import('../fileConvert/fileConvert');
        if (!c.file) throw new Error('当前会话未连接原始文件读取服务');
        const files = await Promise.all((p.files as number[]).map(index => c.file!(index)));
        return { modelId: 'toolbox-native', prompt: '文件转换', run: empty, document: async task => {
            const paths = await runtime.stageConvertFiles(files);
            const result = await runtime.convertRequest<import('../fileConvert/fileConvert').ConvertResult>({ action: 'convert', paths, options: p.options || {} }, task, value => { if (value.total) c.progress(Math.floor((value.completed || 0) / value.total * 100)); });
            if (result.rows.every(row => row.state !== 'completed')) throw new Error(result.rows.map(row => row.error).filter(Boolean).join('；') || '转换未完成');
            return { files: [], details: result };
        } };
    }
    if (id === 'script') {
        const workflow = await import('../scriptWriter/scriptWriterWorkflow');
        const content = String(p.content).trim(); if (!content) throw new Error('正文不能为空');
        const title = String(p.title || '剧本').replace(/[\\/:*?"<>|]/g, '-');
        const data = p.task === 'shots' ? workflow.parseScriptShots(content, [], (p.roster || []) as string[]) : p.task === 'script' ? workflow.parseScriptScenes(content) : { title, story: content };
        if (p.task === 'script' && Array.isArray(data) && !data.length) throw new Error('剧本没有可解析的 SCENE/【场次】结构');
        return { modelId: 'toolbox-local', prompt: title, run: empty, document: async () => ({ files: [{ name: `${title}.md`, blob: new Blob([content], { type: 'text/markdown' }) }, { name: `${title}.json`, blob: jsonBlob(data) }], details: { title, task: p.task, count: Array.isArray(data) ? data.length : 1 } }) };
    }
    if (id === 'media-download' && p.operation === 'inspect') {
        if (!/^https?:\/\//i.test(String(p.url))) throw new Error('请输入用户提供的HTTP分享链接');
        return { modelId: 'toolbox-native', prompt: '解析媒体格式', run: empty, document: async task => ({ files: [], details: await (await import('../mediaDownload/mediaDownload')).mediaDownloadParse(String(p.url), task) }) };
    }
    if (id === 'scene-generation') {
        const { buildSceneNodes, SCENE_DEFAULTS, scenePrompt } = await import('../sceneGeneration/sceneGeneration');
        const model = c.model(p), draft = { ...SCENE_DEFAULTS, ...p, model: model.config.id, ratio: model.ratio, resolution: model.resolution, platformGroup: model.platformGroup || 'auto', count: 1 };
        return { modelId: model.config.id, prompt: scenePrompt(draft), node: buildSceneNodes(draft, model.config)[0], run: empty };
    }
    if (id === 'motion') {
        const { createMotionDraft, createMotionTask } = await import('../../app/studioShell/studioMotionControl');
        const source = await c.image(Number(p.source)), video = await c.video(Number(p.video));
        const { originalBlob } = await import('./toolboxArtifacts');
        const videoFile = /^https?:/.test(video.url) ? undefined : new File([await originalBlob(video)], video.name, { type: 'video/mp4' });
        const draft = { ...createMotionDraft(), ...p, image: source.url, imageName: source.name, videoUrl: video.url, videoFile };
        const node = createMotionTask(draft, crypto.randomUUID());
        return { modelId: draft.model, prompt: node.prompt || '动作迁移', node, run: empty };
    }
    let run: ExtendedPrepared['run'];
    if (['terrain-editor', 'hd2d-optimize', 'layer-composer', 'spine-lab'].includes(id)) run = await (await import('./toolboxProjectAdapters')).prepareProjectTool(id, p, c);
    else if (extendedToolKinds[id] === 'native') run = await (await import('./toolboxNativeAdapters')).prepareNativeTool(id, p, c);
    else if (extendedToolKinds[id] === 'image') run = await (await import('./toolboxImageAdapters')).prepareImageTool(id, p, c);
    else run = await (await import('./toolboxLocalAdapters')).prepareLocalTool(id, p, c);
    return { modelId: extendedToolKinds[id] === 'image' ? 'toolbox-model' : `toolbox-${extendedToolKinds[id]}`, prompt: String(p.description || p.instruction || id), run };
}

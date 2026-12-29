import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../../types';
import { boardBounds, fitBoardView, justifyRows, layoutWorkspaceBoard } from '../workspaceBoardLayout';
import { attachGenerationSidecars, diskFileGroup, diskFileKind, diskGroupTitle, diskFileTag, joinWorkspacePath, ossImagesFromRecord, ROOT_GROUP, sameWorkspaceRoot, toDiskFile } from '../workspaceDiskFiles';
import { clampWorkspaceColumns } from '../useWorkspaceColumns';
import {
    CANVAS_GROUP, collectWorkspaceFiles, documentSettingsPatch, filterWorkspaceFiles, groupFilesByFolder, groupWorkspaceFiles,
    isDocumentNode, readDocumentContent, resourceMetadata,
} from '../workspaceFiles';

const node = (patch: Partial<CanvasNode>): CanvasNode => ({ id: 'n1', type: 'text-node', x: 0, y: 0, width: 300, height: 200, ...patch });

describe('workspace files', () => {
    it('treats text and novel nodes as documents and reads the field each node edits', () => {
        const text = node({ settings: { text: '# 标题\n正文' } as CanvasNode['settings'] });
        const novel = node({ id: 'n2', type: 'novel-input', settings: { content: '第一章' } as CanvasNode['settings'] });
        expect(isDocumentNode(text)).toBe(true);
        expect(readDocumentContent(text)).toBe('# 标题\n正文');
        expect(readDocumentContent(novel)).toBe('第一章');
        expect(documentSettingsPatch(text, 'x')).toEqual({ text: 'x' });
        expect(documentSettingsPatch(novel, 'y')).toEqual({ content: 'y' });
        expect(readDocumentContent(node({ type: 'gen-image' }))).toBeNull();
    });

    it('lists only nodes that have content to show, grouped documents first', () => {
        const files = collectWorkspaceFiles([
            node({ id: 'img', type: 'input-image', content: 'https://cdn.example.com/a.png', nodeName: '角色' }),
            node({ id: 'empty', type: 'gen-image' }),
            node({ id: 'doc', nodeName: 'SKILL.md', settings: { text: '技能说明' } as CanvasNode['settings'] }),
        ]);
        expect(files.map(file => file.id)).toEqual(['img', 'doc']);
        expect(groupWorkspaceFiles(files).map(group => group.kind)).toEqual(['document', 'image']);
        expect(filterWorkspaceFiles(files, 'skill').map(file => file.id)).toEqual(['doc']);
        expect(filterWorkspaceFiles(files, '技能').map(file => file.id)).toEqual(['doc']);
    });

    it('drops malformed resolutions and shows only metadata that exists', () => {
        const pills = resourceMetadata(node({ type: 'gen-image', settings: { model: 'Flux', resolution: '0x10', imageSize: '2112×1408', ratio: '16:9' } as CanvasNode['settings'] }));
        expect(pills.map(pill => pill.label)).toEqual(['Flux', '2112×1408', '16:9']);
        expect(resourceMetadata(node({ type: 'input-image', content: 'x' })).map(pill => pill.id)).toEqual(['upload']);
    });
});

describe('workspace disk files', () => {
    it('classifies files by extension and skips everything else', () => {
        expect(diskFileKind('剧本.md')).toBe('document');
        expect(diskFileKind('config.yaml')).toBe('document');
        expect(diskFileKind('a.PNG')).toBe('image');
        expect(diskFileKind('clip.mp4')).toBe('video');
        expect(diskFileKind('bgm.mp3')).toBe('audio');
        expect(diskFileKind('main.exe')).toBeNull();
        expect(toDiskFile('bin/tool.exe')).toBeNull();
    });

    it('groups by first folder, splitting outputs into sub-folders', () => {
        expect(diskFileGroup('README.md')).toBe(ROOT_GROUP);
        expect(diskFileGroup('角色/林夏.md')).toBe('角色');
        expect(diskFileGroup('outputs/images/a.png')).toBe('outputs/images');
        expect(diskFileGroup('outputs/a.png')).toBe('outputs');
        expect(diskFileGroup(String.raw`a\b\c.md`)).toBe('a');
        // 每个技能包制作文件夹单独成组，组名只显示制作名。
        expect(diskFileGroup('productions/tnex-20261105-2144/docs/剧本.md')).toBe('productions/tnex-20261105-2144');
        expect(diskFileGroup('productions/tnex-20261105-2144/RUN.md')).toBe('productions/tnex-20261105-2144');
        expect(diskGroupTitle('productions/tnex-20261105-2144')).toBe('tnex-20261105-2144');
        expect(diskGroupTitle('outputs/images')).toBe('outputs/images');
    });

    it('tags skills, agent instructions, documents and generated media', () => {
        expect(diskFileTag('DESIGN.md', 'document')).toBe('视觉规范');
        expect(diskFileTag('REFERENCES.md', 'document')).toBe('资产索引');
        expect(diskFileTag('docs/DESIGN.md', 'document')).toBe('参考文档');
        expect(diskFileTag('skills/x/SKILL.md', 'document')).toBe('Skill');
        expect(diskFileTag('AGENTS.md', 'document')).toBe('指令');
        expect(diskFileTag('notes.md', 'document')).toBe('参考文档');
        expect(diskFileTag('outputs/images/a.png', 'image')).toBe('AI 生成');
        expect(diskFileTag('refs/a.png', 'image')).toBeUndefined();
        const file = toDiskFile(String.raw`outputs\images\a.png`)!;
        expect(file).toMatchObject({ id: 'disk:outputs/images/a.png', source: 'disk', relPath: 'outputs/images/a.png', generated: true });
    });

    it('hides generation sidecars behind the media they describe', async () => {
        const files = ['outputs/images/himg-abc-0-1.png', 'outputs/images/himg-abc-0.json', 'outputs/images/himg-abc-0.prompt.md', 'outputs/images/orphan.prompt.md', 'notes.md']
            .map(path => toDiskFile(path)!);
        const result = attachGenerationSidecars(files);
        expect(result.map(file => file.relPath)).toEqual(['outputs/images/himg-abc-0-1.png', 'outputs/images/orphan.prompt.md', 'notes.md']);
        expect(result[0].metaRelPath).toBe('outputs/images/himg-abc-0.json');
        const grouped = attachGenerationSidecars(['角色/草兽/shot-1.png', '角色/草兽/shot.json', '角色/草兽/shot.prompt.md', '角色/草兽/设定.md'].map(path => toDiskFile(path)!));
        expect(grouped.map(file => file.relPath)).toEqual(['角色/草兽/shot-1.png', '角色/草兽/设定.md']);
        expect(grouped[0].metaRelPath).toBe('角色/草兽/shot.json');
        const oss = ossImagesFromRecord('角色/岛主/shot.json', { displays: [{ ossUrl: 'https://cdn.example/images/shot.png', thumbUrl: 'https://cdn.example/thumbnails/shot.webp' }] });
        expect(oss[0]).toMatchObject({ kind: 'image', group: '角色/岛主', mediaUrl: 'https://cdn.example/images/shot.png', thumbUrl: 'https://cdn.example/thumbnails/shot.webp' });
        const { canvasMediaAddress, workspaceResourceView } = await import('../workspaceResourceSync');
        const view = workspaceResourceView([{ saved: true, item: { id: 'shot', type: 'image', status: 'completed', url: 'https://cdn.example/images/shot.png', thumbnailUrl: 'https://cdn.example/thumbnails/shot.webp', _ossRemoteUrl: 'https://cdn.example/images/shot.png', harnessImage: { workspaceRoot: 'E:/proj', outputDir: '角色/岛主', scope: 's', workspaceFiles: ['角色/岛主/shot-1.png', '角色/岛主/shot.json'] } } as never }], 'E:/proj');
        expect(view.files[0]).toMatchObject({ id: 'resource:shot:0', group: '角色/岛主', relPath: '角色/岛主/shot-1.png', canvasPath: '角色/岛主/shot-1', mediaUrl: 'https://cdn.example/images/shot.png' });
        expect(view.hiddenPaths).toContain('角色/岛主/shot-1.png');
        expect(canvasMediaAddress(view.files[0])).toMatchObject({ url: 'https://cdn.example/images/shot.png', thumb: 'https://cdn.example/thumbnails/shot.webp', group: '角色/岛主' });
        expect(canvasMediaAddress({ ...view.files[0], relPath: view.files[0].canvasPath, mediaUrl: 'https://cdn.example/thumbnails/shot-list.webp', thumbUrl: '' })).toBeNull();
        expect(sameWorkspaceRoot('E:/WS/a/', 'e:/ws/a')).toBe(true);
        expect(sameWorkspaceRoot(['E:', 'ws', 'a'].join(String.fromCharCode(92)), 'e:/ws/a')).toBe(true);
    });

    it('joins paths without doubling separators', () => {
        expect(joinWorkspacePath('E:/ws/', '/a/b.md')).toBe('E:/ws/a/b.md');
    });
});

describe('workspace grouping', () => {
    it('keeps disk and canvas groups apart, in first-seen order, documents first', () => {
        const canvasFiles = collectWorkspaceFiles([
            node({ id: 'img', type: 'input-image', content: 'https://cdn.example.com/a.png' }),
            node({ id: 'doc', settings: { text: '正文' } as CanvasNode['settings'] }),
            node({ id: 'inGroup', settings: { text: '分镜' } as CanvasNode['settings'] }),
        ], [{ name: '分镜组', nodeIds: ['inGroup'] }]);
        expect(canvasFiles.find(file => file.id === 'inGroup')?.group).toBe('分镜组');
        const disk = [toDiskFile('角色/a.png')!, toDiskFile('角色/b.md')!];
        const groups = groupFilesByFolder([...disk, ...canvasFiles]);
        expect(groups.map(group => group.key)).toEqual(['disk:角色', `canvas:${CANVAS_GROUP}`, 'canvas:分镜组']);
        expect(groups[0].files.map(file => file.kind)).toEqual(['document', 'image']);
        expect(groups[1].files.map(file => file.id)).toEqual(['doc', 'img']);
        expect(filterWorkspaceFiles(disk, '角色').length).toBe(2);
    });
});

describe('workspace board layout', () => {
    const files = (count: number, kind: 'image' | 'document' = 'image') => Array.from({ length: count }, (_, i) => toDiskFile(`g/${i}.${kind === 'image' ? 'png' : 'md'}`)!);

    it('keeps media at their real ratio and wraps frames onto a new shelf', () => {
        const wide = (file: { id: string }) => (file.id.endsWith('0.png') ? 16 / 9 : 1);
        const frames = layoutWorkspaceBoard([1, 2, 3, 4].map(i => ({ key: `k${i}`, title: `t${i}`, source: 'disk' as const, files: files(6) })), wide);
        const first = frames[0].items[0];
        expect(first.width / first.height).toBeCloseTo(16 / 9, 1);
        expect(frames[1].x).toBeGreaterThan(frames[0].x + frames[0].width);
        expect(frames[3].x).toBe(0);
        expect(frames[3].y).toBeGreaterThan(frames[0].y + frames[0].height);
        for (const item of frames[0].items) {
            expect(item.y + item.height).toBeLessThanOrEqual(frames[0].height);
            expect(item.x + item.width).toBeLessThanOrEqual(frames[0].width);
        }
    });

    it('justifies rows to the container width and leaves the last row unstretched', () => {
        const rows = justifyRows([1, 1, 1, 1, 2].map((ratio, i) => ({ id: `i${i}`, ratio })), 300, 76, 6);
        const filled = rows[0].items.reduce((sum, item) => sum + item.width, 0) + 6 * (rows[0].items.length - 1);
        expect(filled).toBeLessThanOrEqual(300);
        expect(filled).toBeGreaterThan(290);
        expect(rows[rows.length - 1].height).toBeLessThanOrEqual(76);
        expect(justifyRows([{ id: 'a', ratio: 1 }], 0, 76, 6)).toEqual([]);
    });

    it('fits content into the viewport within the zoom limits', () => {
        const frames = layoutWorkspaceBoard([{ key: 'k', title: 't', source: 'disk', files: files(3, 'document') }]);
        const bounds = boardBounds(frames);
        expect(fitBoardView(bounds, { width: 4000, height: 4000 }).zoom).toBe(1);
        expect(fitBoardView({ width: 100_000, height: 100 }, { width: 800, height: 600 }).zoom).toBe(0.2);
        expect(fitBoardView({ width: 0, height: 0 }, { width: 800, height: 600 })).toEqual({ x: 0, y: 0, zoom: 1 });
    });
});

describe('workspace columns', () => {
    it('keeps the preview column at its minimum width', () => {
        expect(clampWorkspaceColumns({ catalog: 900, chat: 900 }, 1200)).toEqual({ catalog: 560, chat: 320 });
        expect(clampWorkspaceColumns({ catalog: 100, chat: 100 }, 1600)).toEqual({ catalog: 220, chat: 320 });
    });
});

describe('workspace doodle', () => {
    it('scales stroke width with the image and drops empty shapes', async () => {
        const { doodleStrokeWidth, isMeaningfulDoodle, doodleInstruction } = await import('../workspaceDoodle');
        expect(doodleStrokeWidth(2, 2800, 1400)).toBeGreaterThan(doodleStrokeWidth(2, 700, 400));
        const style = { id: 'a', color: '#fff', width: 4, opacity: 1 };
        expect(isMeaningfulDoodle({ ...style, type: 'rect', start: { x: 0, y: 0 }, end: { x: 2, y: 2 } })).toBe(false);
        expect(isMeaningfulDoodle({ ...style, type: 'arrow', start: { x: 0, y: 0 }, end: { x: 40, y: 0 } })).toBe(true);
        expect(isMeaningfulDoodle({ ...style, type: 'text', at: { x: 0, y: 0 }, text: '  ' })).toBe(false);
        const text = doodleInstruction('inputs/a.png', 'inputs/a-doodle.png', '换成红色');
        expect(text).toContain('inputs/a.png');
        expect(text).toContain('inputs/a-doodle.png');
        expect(text).toContain('换成红色');
    });
});

describe('workspace hd upscale', () => {
    it('reuses a linked enhancer and otherwise creates one to the right', async () => {
        const { planHdUpscaleLink, isUpscalableNode } = await import('../workspaceCanvasTools');
        let seq = 0;
        const id = () => `id${++seq}`;
        const source = node({ id: 'src', type: 'input-image', content: 'https://cdn.example.com/a.png', x: 100, y: 50, width: 300 });
        const created = planHdUpscaleLink(source, [source], [], id);
        expect(created.kind).toBe('created');
        if (created.kind !== 'created') return;
        expect(created.node.type).toBe('topaz-upscale');
        expect(created.node.x).toBe(100 + 300 + 88);
        expect(created.connection).toMatchObject({ from: 'src', to: created.node.id });
        const reused = planHdUpscaleLink(source, [source, created.node], [created.connection], id);
        expect(reused).toMatchObject({ kind: 'existing', nodeId: created.node.id });
        expect(isUpscalableNode(source)).toBe(true);
        expect(isUpscalableNode(node({ type: 'text-node' }))).toBe(false);
    });
});

describe('workspace canvas link and board send', () => {
    it('merges a sent canvas node into its workspace file', async () => {
        const { linkCanvasCopies } = await import('../workspaceDiskFiles');
        const file = toDiskFile('outputs/images/a-0-1.png')!;
        const canvasNode = node({ id: 'n9', type: 'input-image', content: 'https://cdn.example.com/a.png', settings: { _localSkillRoot: 'E:/ws', _localSkillPath: 'outputs/images/a-0-1.png' } as CanvasNode['settings'] });
        const canvasFiles = collectWorkspaceFiles([canvasNode]);
        const merged = linkCanvasCopies([file], canvasFiles, [canvasNode], 'e:/ws/');
        expect(merged).toHaveLength(1);
        expect(merged[0].canvasNodeId).toBe('n9');
    });

    it('can locate files on the current canvas and send them to another canvas', async () => {
        const { fileMenuItems } = await import('../WorkspaceFileMenu');
        const ids = (file: Parameters<typeof fileMenuItems>[0]) => fileMenuItems(file).flat().map(item => item.id);
        const file = toDiskFile('inputs/a.png')!;
        expect(ids(file)).toContain('send');
        expect(ids({ ...file, canvasNodeId: 'n1' })).toContain('locate');
        expect(ids({ ...file, canvasNodeId: 'n1' })).toContain('send');
        expect(ids(toDiskFile('docs/a.md')!)).not.toContain('reference');
        expect(ids(toDiskFile('docs/a.md')!)).toContain('send');
    });

    it('sends cloud-only slots as separate images and reuses copies only in the same workspace', async () => {
        const { planBoardSend } = await import('../workspaceBoardSend');
        const { buildWorkspaceCanvasSend, prepareWorkspaceCanvasImage } = await import('../workspaceCanvasSend');
        const root = 'D:/创作台';
        const urls = ['one', 'two'].map(name => `https://oss.example/canvas-materials/images/${name}.png`);
        const thumb = 'https://oss.example/canvas-materials/thumbnails/two.webp';
        const files = ossImagesFromRecord('角色/岛主/shot.json', { displays: [{ ossUrl: urls[0] }, { ossUrl: urls[1], thumbUrl: thumb }] });
        const ref = toDiskFile('场景/草棚/空景.png')!;
        const prop = { ...toDiskFile('道具/红包/红包.png')!, mediaUrl: 'https://oss.example/canvas-materials/images/prop.png' };
        const plan = planBoardSend([ref, ...files, prop], new Map([[files[1].id, { prompt: '角色设定', model: 'model', referencePaths: [ref.relPath!] }]]));
        const images = new Map(await Promise.all(plan.items.slice(1).map(async item => [item.relPath, await prepareWorkspaceCanvasImage(root, item)] as const)));
        const reference = node({ id: 'ref', type: 'input-image', content: urls[0], x: 100, settings: { _localSkillRoot: root, _localSkillPath: ref.relPath } });
        const unrelated = node({ id: 'unrelated', settings: { _localSkillRoot: 'D:/另一创作台', _localSkillPath: plan.items[1].relPath } });
        let sequence = 0;
        const id = () => `generated-${++sequence}`;
        const sent = buildWorkspaceCanvasSend(root, plan, images, { nodes: [reference, unrelated], connections: [] }, id);
        expect(sent).toMatchObject({ created: 3, linked: 0 });
        expect(sent).not.toHaveProperty('groups');
        expect(sent.nodes.slice(0, 2)).toEqual([reference, unrelated]);
        expect(sent.nodes[3]).toMatchObject({ content: thumb, prompt: '角色设定', settings: { _ossRemoteUrl: urls[1], model: 'model' } });
        expect(sent.nodes[3].y).toBe(sent.nodes[2].y);
        expect(sent.nodes[3].x).toBeGreaterThan(sent.nodes[2].x + sent.nodes[2].width);
        expect(sent.nodes[4].x).toBe(sent.nodes[2].x);
        expect(sent.nodes[4].y).toBeGreaterThan(sent.nodes[2].y + sent.nodes[2].height);
        expect(buildWorkspaceCanvasSend(root, plan, new Map(), sent, id)).toMatchObject({ created: 0, linked: 0 });
    });

    it('groups generated images under their root reference image', async () => {
        const { buildAssetGroups } = await import('../workspaceAssetGroups');
        const ref = toDiskFile('inputs/hero.png')!, a = toDiskFile('outputs/images/a-0-1.png')!, b = toDiskFile('outputs/images/b-0-1.png')!;
        const lone = toDiskFile('outputs/images/c-0-1.png')!;
        const refs: Record<string, string[]> = { [a.id]: ['inputs/hero.png'], [b.id]: ['outputs/images/a-0-1.png'] };
        const groups = buildAssetGroups([ref, a, b, lone], file => (refs[file.id] ? { referencePaths: refs[file.id] } : undefined));
        expect(groups[0]).toMatchObject({ key: 'asset:inputs/hero.png', title: 'hero' });
        expect(groups[0].files.map(file => file.id)).toEqual([ref.id, a.id, b.id]);
        expect(groups.slice(1).flatMap(group => group.files.map(file => file.id))).toEqual([lone.id]);
    });

    it('groups a character folder with the images generated from its references', async () => {
        const { buildAssetGroups } = await import('../workspaceAssetGroups');
        expect(diskFileGroup('角色/岛主/参考.png')).toBe('角色/岛主');
        expect(diskGroupTitle('角色/岛主')).toBe('岛主');
        const ref = toDiskFile('角色/岛主/参考.png')!, doc = toDiskFile('角色/岛主/设定.md')!, out = toDiskFile('outputs/images/a-0-1.png')!, other = toDiskFile('outputs/images/b-0-1.png')!;
        const groups = buildAssetGroups([ref, doc, out, other], file => (file.id === out.id ? { prompt: '肥胖岛主 三视图', referencePaths: ['角色/岛主/参考.png'] } : undefined));
        expect(groups[0]).toMatchObject({ title: '角色/岛主', description: '肥胖岛主 三视图' });
        expect(groups[0].files.map(file => file.id)).toEqual(expect.arrayContaining([ref.id, doc.id, out.id]));
        expect(groups.slice(1).flatMap(group => group.files.map(file => file.id))).toEqual([other.id]);
    });
});

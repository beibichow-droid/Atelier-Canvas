import { describe, expect, it, vi } from 'vitest';
import type { ApiConfig } from '../../config/api.types';
import type { HistoryItem } from '../../types';
import type { InteriorMedia } from '../interiorDesign/interiorDesign';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { listingFolderFiles, listingPlatformDefaults, listingPrompt, listingSlots, newListingDraft, type ListingDraft } from './listingSuite';
import { createListingRows, listingCanContinue, runListingRows, type listingIO } from './listingSuiteRuntime';

const model: ApiConfig = { id: 'gpt-image-2', type: 'Image', provider: 'GPT', modelName: 'GPT Image 2', url: 'https://image.test', key: 'secret' };
const chat: ApiConfig = { id: 'vision', type: 'Chat', provider: 'test', modelName: 'vision', url: 'https://vision.test', key: 'secret' };
const media = (id: string) => ({ name: id, url: '', assetId: id, width: 100, height: 100 });
function batch(): ListingDraft {
    const draft = newListingDraft('batch-suite');
    return { ...draft, activeSet: 'detail', model: model.id, chatModel: chat.id, resolution: '2K', platformGroup: 'test-channel',
        detail: { enabled: true, sizes: ['1464:600', '600:450'], scenes: { poster: { count: 1, text: true } } },
        groups: [{ id: 'a', name: 'Camera', images: [media('a-front'), media('a-back')], selling: '' },
            { id: 'b', name: 'T-shirt', images: [media('b-front')], selling: '棉质（用户提供）' }],
    };
}
function setup() {
    const db = new Map<string, HistoryItem>();
    const io = {
        resolve: vi.fn(async (image: InteriorMedia) => 'https://input.test/' + image.assetId),
        selling: vi.fn(async () => ({ selling: '可见特征：复古相机', visualGuide: '浅暖灰背景和柔光' })),
        store: vi.fn(async (url: string) => ({ url, _assetId: 'saved' })),
        persist: vi.fn(async (rows: HistoryItem[]) => rows.forEach(row => db.set(row.id, structuredClone(row)))),
        useOss: () => false,
        analyze: vi.fn(),
    } satisfies typeof listingIO;
    return { db, io, publish: vi.fn() };
}
describe('listing suites', () => {
    it('has distinct defaults, suppresses text on white images and expands A+ into stable slots', () => {
        const fashion = newListingDraft('fashion-suite');
        expect(listingSlots('fashion-suite', fashion).map(slot => slot.sceneId)).toEqual(['model', 'model', 'atmosphere', 'atmosphere', 'atmosphere', 'atmosphere', 'detail', 'white']);
        const local = { ...fashion, ...listingPlatformDefaults('fashion-suite', 'taobao') };
        expect(local.language).toBe('zh');
        expect(listingSlots('fashion-suite', local).some(slot => slot.sceneId === 'white')).toBe(false);
        const eco = newListingDraft('ecommerce-suite');
        expect(listingSlots('ecommerce-suite', eco)).toHaveLength(7);
        expect(listingSlots('ecommerce-suite', eco)[0]).toMatchObject({ sceneId: 'main', text: false });
        expect(listingSlots('batch-suite', batch()).map(slot => slot.key)).toEqual(['detail/poster/1/1464:600', 'detail/poster/1/600:450']);
        const d = { ...batch(), language: '' };
        expect(listingPrompt('batch-suite', d, d.groups[0], listingSlots('batch-suite', d)[0])).toContain('不添加任何文字');
    });

    it('uses folder paths rather than equal file names to group product photos', () => {
        const file = (path: string, type = 'image/png') => ({ name: path.split('/').at(-1), type, webkitRelativePath: path } as File);
        expect(listingFolderFiles([file('root/a/10.png'), file('root/b/2.png'), file('root/a/2.png'), file('root/a/file.txt', 'text/plain'),
            ...[3, 4, 5, 6].map(value => file(`root/a/${value}.png`))]).map(group => [group.name, group.files.map(value => value.name)])).toEqual([
            ['a', ['2.png', '3.png', '4.png', '5.png', '6.png']], ['b', ['2.png']],
        ]);
    });

    it('persists the queue and remote IDs, isolates group sources, and sizes the two A+ outputs', async () => {
        const { db, io, publish } = setup(), draft = batch();
        const edited = '单独编辑的 PC 版提示词';
        draft.overrides['a/detail/poster/1/1464:600'] = edited;
        const rows = createListingRows('batch-suite', draft, model, 'owner', false);
        const run = vi.fn<EditImageRunner>(async (source, prompt, _config, _ratio, _resolution, options) => {
            expect(db.size).toBe(4);
            expect([...db.values()].some(item => item.prompt === prompt && item.listingSuite?.phase === 'submitted')).toBe(true);
            expect(options?.refImages).toEqual(source.endsWith('a-front') ? ['https://input.test/a-back'] : []);
            expect(options?.platformGroup).toBe('test-channel');
            options?.onRemoteTaskId?.('remote-' + crypto.randomUUID());
            return ['https://result.test/output.png'];
        });
        const output = await runListingRows(rows, { config: model, chat, owner: 'owner', run, stopped: () => false, publish }, io);
        expect(io.selling).toHaveBeenCalledExactlyOnceWith(['https://input.test/a-front', 'https://input.test/a-back'], chat, draft.chatGroup);
        expect(run).toHaveBeenCalledTimes(4);
        expect(output[0].prompt).toBe(edited);
        expect(output[1].prompt).toContain('复古相机');
        expect(output[1].prompt).toContain('浅暖灰背景和柔光');
        expect(output[2].prompt).toContain('棉质');
        expect(io.store.mock.calls.map(call => call[0])).toHaveLength(4);
        expect(io.store).toHaveBeenCalledWith(expect.any(String), rows[0].id, '1464:600', '首屏主视觉', { width: 1464, height: 600 });
        expect(io.store).toHaveBeenCalledWith(expect.any(String), rows[1].id, '600:450', '首屏主视觉', { width: 600, height: 450 });
        expect([...db.values()].every(item => item.status === 'completed' && item.listingSuite?.phase === 'done' && item.remoteTaskId && !item.apiConfig?.apiKey)).toBe(true);
    });

    it('uses all five uploaded views for analysis and rotates the lead view across ecommerce outputs and single retries', async () => {
        const draft = newListingDraft('ecommerce-suite'), { io, publish } = setup();
        const views = ['cut', 'basket', 'box', 'orchard', 'whole'];
        draft.groups[0].images = views.map(media);
        draft.chatModel = chat.id;
        draft.notes = '图片3展示包装细节';
        const inputs = views.map(view => 'https://input.test/' + view);
        const run = vi.fn<EditImageRunner>(async () => ['https://result.test/output.png']);
        const options = { config: model, chat, owner: 'owner', run, stopped: () => false, publish };
        const rows = createListingRows('ecommerce-suite', draft, model, 'owner', false);
        const output = await runListingRows(rows, options, io);
        expect(io.selling).toHaveBeenCalledExactlyOnceWith(inputs, chat, draft.chatGroup);
        expect(output.every(row => row.status === 'completed')).toBe(true);
        expect(run.mock.calls.map(call => call[0])).toEqual(rows.map((_, index) => inputs[index % inputs.length]));
        for (const [source, , , , , params] of run.mock.calls) {
            expect(params?.refImages).toEqual(inputs.filter(input => input !== source));
        }
        const redo = { ...output[3], listingSuite: { ...output[3].listingSuite, phase: 'ready' as const } };
        await runListingRows([redo], options, io);
        expect(run.mock.calls.at(-1)?.[0]).toBe(inputs[3]);
        expect(io.selling).toHaveBeenCalledTimes(1);
    });

    it('can retry caching a returned picture without submitting it again', async () => {
        const { db, io, publish } = setup(), draft = batch();
        draft.groups = draft.groups.slice(0, 1);
        draft.autoSelling = false;
        draft.detail.sizes = ['1464:600'];
        const rows = createListingRows('batch-suite', draft, model, 'owner', false);
        io.store.mockRejectedValueOnce(new Error('temporary download error'));
        const run = vi.fn<EditImageRunner>(async () => ['https://result.test/output.png']);
        const options = { config: model, owner: 'owner', run, stopped: () => false, publish };
        await runListingRows(rows, options, io);
        const saved = db.get(rows[0].id)!;
        expect(saved.listingSuite).toMatchObject({ phase: 'saving', resultUrl: 'https://result.test/output.png' });
        expect(listingCanContinue(saved)).toBe(true);
        await runListingRows([saved], { ...options, config: undefined }, io);
        expect(run).toHaveBeenCalledTimes(1);
        expect(db.get(saved.id)).toMatchObject({ status: 'completed', listingSuite: { phase: 'done' } });
        expect(db.get(saved.id)?.listingSuite?.resultUrl).toBeUndefined();
    });

    it('can continue a saved slot but never submits again for an uncertain paid request', async () => {
        const { db, io, publish } = setup(), draft = batch();
        draft.groups = draft.groups.slice(0, 1);
        draft.autoSelling = false;
        let paused = false;
        const run = vi.fn<EditImageRunner>(async (_source, _prompt, _config, _ratio, _resolution, options) => {
            options?.onRemoteTaskId?.('paid-remote');
            paused = true;
            throw new Error('查询超时');
        });
        await runListingRows(createListingRows('batch-suite', draft, model, 'owner', false),
            { config: model, owner: 'owner', run, stopped: () => paused, publish }, io);
        const saved = [...db.values()], [uncertain] = saved;
        expect(uncertain).toMatchObject({ status: 'failed', remoteTaskId: 'paid-remote', listingSuite: { phase: 'submitted', retryBlocked: true } });
        expect(saved.filter(listingCanContinue)).toHaveLength(1);
        const continueRun = vi.fn<EditImageRunner>(async () => ['https://result.test/other.png']);
        await runListingRows(saved.filter(listingCanContinue), { config: model, owner: 'new-window', run: continueRun, stopped: () => false, publish }, io);
        expect(continueRun).toHaveBeenCalledTimes(1);
        expect(db.get(uncertain.id)).toEqual(uncertain);
    });
});

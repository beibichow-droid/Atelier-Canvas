import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiConfig } from '../../config/api.types';
import type { HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { APLUS_RATIOS, COMMERCE_DRAFT_KEY, LANGUAGES, MARKETS, PRODUCT_RATIOS, commerceBatchItems, commerceDraft, commerceModelSettings, commerceProblem, commercePrompt, commerceRatioOptions, parseCommerceDraft } from './commerce';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { toHistoryUpsertItem } from '../../utils/historySqlite';
import { isCacheDirectoryContentKey } from '../../utils/cacheDirectorySwitch';
import { isGenerationSessionAlive } from '../../hooks/useGeneration/generationTaskLifecycle';
vi.mock('../interiorDesign/interiorDesignRuntime', () => ({ interiorMediaUrl: vi.fn(), storeInteriorResult: vi.fn() }));
vi.mock('../../hooks/useGeneration/helpers', () => ({ getBlobFromUrl: vi.fn() }));
import { commerceAnalysisKey, parseCommerceBlueprint } from './commerceAnalysis';
import { planNanoBanana2ComflyRequest } from '../../hooks/useGeneration/nanoBanana2ComflyRequestAdapter';
vi.mock('../../utils/globalOssMaterial', async importOriginal => ({ ...await importOriginal<typeof import('../../utils/globalOssMaterial')>(), isGlobalOssUploadEnabled: vi.fn(() => false) }));
import { canUseComflyOssUrlJsonGenerations, isGlobalOssUploadEnabled } from '../../utils/globalOssMaterial';
import { runCommerceBatch, type commerceIO } from './commerceRuntime';
import { isCommerceModel } from './commerce';
import { buildEditImageConfigList } from '../../utils/paintToolModelIds';
import { createProvider, createProviderModel } from '../apiAccess/providerConfig';
import { createCustomMediaProtocol } from '../../config/customMediaProtocol';

const media = (id: string) => ({ name: `${id}.png`, url: '', assetId: id, width: 1200, height: 900 });
const model: ApiConfig = { id: 'gpt-image-2', modelName: 'gpt-image-2', provider: 'test', type: 'Image', url: 'https://model.test', key: 'secret-not-persisted', ratios: ['1:1', '3:2', '16:9'], resolutions: ['1K', '2K'] };
const chatConfig: ApiConfig = { ...model, id: 'vision-test', modelName: 'vision-test', type: 'Chat', key: 'analysis-secret', chatCapabilities: { images: true } };
const blueprint = { layout: '上文字下商品', product: '中间偏下，占 60%', lighting: '左侧柔光', palette: '灰白底', typography: '顶部大标题', text: '无文字' };
const draft = () => ({ ...commerceDraft(), model: model.id, products: Array.from({ length: 5 }, (_, i) => media(`product-${i}`)), references: [media('ref-0'), media('ref-1'), media('ref-2')] });
function fixture() {
    const saved: HistoryItem[][] = [];
    const io: typeof commerceIO = {
        analyze: vi.fn(async () => ({ ...blueprint })),
        resolve: vi.fn(async image => `https://assets.test/${image.assetId}.png`),
        store: vi.fn(async (_url, id) => ({ url: '', _assetId: `output-${id}`, width: 2048, height: 2048 })),
        persist: vi.fn(async items => { saved.push(structuredClone(items)); }),
    };
    return { io, saved };
}
afterEach(() => vi.mocked(isGlobalOssUploadEnabled).mockReturnValue(false));
describe('commerce feature contract', () => {
    it('lists custom image templates and multi-reference HTTP models for both commerce tools', () => {
        const provider = { ...createProvider(), url: 'https://example.test/v1', key: 'fixture' };
        const templates = ['gpt-image-2.5-flare', 'gpt-image-2.6-flare', 'gpt-image-2.6-sunburst']
            .map(name => createProviderModel(provider, 'Image', name));
        const http = { ...createProviderModel(provider, 'Image', 'my-http-image', 'http'), customProtocol: { ...createCustomMediaProtocol(), body: { images: '$images' } } };
        const gemini = { ...http, id: 'custom-gemini', customProtocol: { ...http.customProtocol, body: { contents: [{ parts: '$imageParts' }] } } };
        const single = { ...http, id: 'custom-single', customProtocol: { ...http.customProtocol, body: { image: '$firstImage' } } };
        const textOnly = { ...http, id: 'custom-text', customProtocol: { ...http.customProtocol, body: { prompt: '$prompt' } } };
        expect(buildEditImageConfigList([...templates, http, gemini, single, textOnly], false).filter(isCommerceModel))
            .toEqual([...templates, http, gemini]);
    });

    it('finishes and saves the analysis batch, then submits remaining async jobs before the first image returns', async () => {
        const { io, saved } = fixture();
        const finishAnalysis: (() => void)[] = [];
        io.analyze = vi.fn(async () => {
            await new Promise<void>(resolve => finishAnalysis.push(resolve));
            return blueprint;
        });
        const acknowledge: (() => void)[] = [];
        const returnImage: (() => void)[] = [];
        const run = vi.fn<EditImageRunner>(async (_source, _prompt, _config, _ratio, _resolution, options) => {
            const index = acknowledge.length;
            acknowledge.push(() => options?.onRemoteTaskId?.(`remote-${index}`));
            await new Promise<void>(resolve => returnImage.push(resolve));
            return ['output'];
        });
        const input = { ...draft(), references: Array.from({ length: 5 }, (_, i) => media(`ref-${i}`)) };
        const batch = runCommerceBatch(input, model, run, vi.fn(), { owner: 'tool', chatConfig, stopped: () => false }, io);
        await vi.waitFor(() => expect(io.analyze).toHaveBeenCalledTimes(3));
        expect(run).not.toHaveBeenCalled();
        finishAnalysis[1]();
        finishAnalysis[2]();
        await vi.waitFor(() => expect(io.analyze).toHaveBeenCalledTimes(5));
        expect(run).not.toHaveBeenCalled();
        for (const index of [0, 3, 4]) finishAnalysis[index]();
        await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(3));
        expect(saved.flat().filter(item => item.commerce?.phase === 'ready')).toHaveLength(5);
        acknowledge[1]();
        await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(4));
        expect(saved.flat().some(item => item.remoteTaskId === 'remote-1')).toBe(true);
        acknowledge[3]();
        await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(5));
        returnImage.forEach(resolve => resolve());
        expect((await batch).map(item => item.status)).toEqual(Array(5).fill('completed'));
    });
    it('runs at most three references, starts the next when any finishes, and retains reference order', async () => {
        const { io } = fixture(), release = new Map<number, () => void>();
        let active = 0, peak = 0;
        const run = vi.fn<EditImageRunner>(async (_s, _p, _c, _r, _z, options) => {
            const index = Number(options!.refImages!.at(-1)!.match(/ref-(\d+)/)![1]);
            peak = Math.max(peak, ++active);
            await new Promise<void>(resolve => release.set(index, resolve));
            active--; return [`output-${index}`];
        });
        const input = { ...draft(), references: Array.from({ length: 5 }, (_, i) => media(`ref-${i}`)) };
        const batch = runCommerceBatch(input, model, run, vi.fn(), { owner: 'tool', chatConfig, stopped: () => false }, io);
        await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(3));
        release.get(1)!();
        await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(4));
        release.get(3)!();
        await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(5));
        for (const index of [0, 2, 4]) release.get(index)!();
        const output = await batch;
        expect(peak).toBe(3); expect(output.map(item => item.commerce!.referenceIndex)).toEqual([0, 1, 2, 3, 4]);
        expect(output.every(item => item.status === 'completed')).toBe(true);
    });
    it('drains submitted work after stop without starting queued references', async () => {
        const { io } = fixture(), release: (() => void)[] = [];
        let stopped = false;
        const run = vi.fn<EditImageRunner>(async () => { await new Promise<void>(resolve => release.push(resolve)); return ['output']; });
        const batch = runCommerceBatch({ ...draft(), references: Array.from({ length: 5 }, (_, i) => media(`ref-${i}`)) }, model, run, vi.fn(), { owner: 'tool', chatConfig, stopped: () => stopped }, io);
        await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(3));
        stopped = true; release.forEach(resolve => resolve());
        const output = await batch;
        expect(run).toHaveBeenCalledTimes(3); expect(output.map(item => item.status)).toEqual(['completed', 'completed', 'completed', 'failed', 'failed']);
        expect(output.some(item => isGenerationSessionAlive(item.id))).toBe(false);
    });
    it('keeps Seedream API serial, as in the canvas batch path', async () => {
        const { io } = fixture(); let active = 0, peak = 0;
        const run = vi.fn<EditImageRunner>(async () => { peak = Math.max(peak, ++active); await Promise.resolve(); active--; return ['output']; });
        await runCommerceBatch(draft(), { ...model, id: 'seedream-5.0-api' }, run, vi.fn(), { owner: 'tool', chatConfig, stopped: () => false }, io);
        expect(run).toHaveBeenCalledTimes(3); expect(peak).toBe(1);
    });
    it('waits for other submitted jobs after a SQL failure and stops queued work', async () => {
        const { io, saved } = fixture(), release: (() => void)[] = [];
        const persist = io.persist;
        io.persist = vi.fn(async items => {
            if (items.some(item => item.status === 'completed' && item.commerce?.referenceIndex === 0)) throw new Error('SQL unavailable');
            await persist(items);
        });
        const run = vi.fn<EditImageRunner>(async () => { await new Promise<void>(resolve => release.push(resolve)); return ['output']; });
        let settled = false;
        const batch = runCommerceBatch({ ...draft(), references: Array.from({ length: 5 }, (_, i) => media(`ref-${i}`)) }, model, run, vi.fn(), { owner: 'tool', chatConfig, stopped: () => false }, io);
        const outcome = batch.catch(error => error).finally(() => { settled = true; });
        await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(3));
        release[0]();
        await vi.waitFor(() => expect(saved.some(items => items.some(item => item.commerce?.referenceIndex === 4 && item.status === 'failed'))).toBe(true));
        expect(settled).toBe(false); expect(isGenerationSessionAlive(saved[0][1].id)).toBe(true);
        release[1](); release[2]();
        expect(await outcome).toMatchObject({ message: 'SQL unavailable' });
        expect(run).toHaveBeenCalledTimes(3); expect(isGenerationSessionAlive(saved[0][1].id)).toBe(false);
    });
    it('honors canvas OSS transport for Soon Gemini without forcing inline references', async () => {
        const { io } = fixture();
        vi.mocked(isGlobalOssUploadEnabled).mockReturnValue(true);
        const soon = { ...model, id: 'gemini-nano-banana-2.1', modelName: 'gemini-nano-banana-2.1', url: 'https://soonstudio.ai', ratios: ['3:4'] };
        const run = vi.fn<EditImageRunner>().mockResolvedValue(['output']);
        await runCommerceBatch({ ...draft(), ratio: '3:4', platformGroup: 'gemini优质' }, soon, run, vi.fn(), { owner: 'tool', chatConfig, referenceIndex: 0, stopped: () => false }, io);
        const options = run.mock.calls[0][5]!;
        expect(options.sourceSettings).toMatchObject({ ratio: '3:4', resolution: '2K' });
        expect(options.sourceSettings).not.toHaveProperty('ossImageBase64'); expect(options.genUseAliyunOss).toBe(true);
        expect(options.platformGroup).toBe('gemini优质'); expect(options.refImages).toHaveLength(5);
        // OSS storage remains enabled; the shared Soon 2.1 adapter uploads reference files.
        const useOssJson = canUseComflyOssUrlJsonGenerations(['https://assets.test/product-0.png', ...options.refImages!], { useOssForApi: true, hasMask: false, baseUrl: soon.url });
        expect(planNanoBanana2ComflyRequest({ currentModel: soon.id, configId: soon.id, modelName: soon.modelName, baseUrl: soon.url!, ratio: '3:4', resolution: '2K', useAsyncMode: true, hasReferenceImage: true, useOssJson }))
            .toMatchObject({ endpoint: 'https://soonstudio.ai/v1/images/edits?async=true', useMultipart: true, model: soon.id, aspectRatio: '3:4', imageSize: '2K' });
        run.mockClear(); vi.mocked(isGlobalOssUploadEnabled).mockReturnValue(false);
        await runCommerceBatch(draft(), model, run, vi.fn(), { owner: 'tool', chatConfig, referenceIndex: 0, stopped: () => false }, io);
        expect(run.mock.calls[0][5]?.sourceSettings).not.toHaveProperty('ossImageBase64');
        expect(run.mock.calls[0][5]?.genUseAliyunOss).toBe(false);
    });
    it('stops on HTTP 415 without retrying, retains analysis and remote ID, and bounds generic upstream rejections', async () => {
        const { io } = fixture();
        const run = vi.fn<EditImageRunner>(async (_s, _p, _c, _r, _z, options) => { options?.onRemoteTaskId?.('rejected-remote'); throw new Error('HTTP 415: Request rejected by the upstream model provider.'); });
        const output = await runCommerceBatch(draft(), model, run, vi.fn(), { owner: 'tool', chatConfig, stopped: () => false }, io);
        expect(run).toHaveBeenCalledTimes(3); expect(io.analyze).toHaveBeenCalledTimes(3);
        expect(output[0].remoteTaskId).toBe('rejected-remote'); expect(output[0].commerce?.analysis?.blueprint).toEqual(blueprint);
        expect(output[0].errorMsg).toContain('HTTP 415'); expect(output[1].errorMsg).toContain('HTTP 415');
        const rejected = vi.fn<EditImageRunner>().mockRejectedValue(new Error('Request rejected by the upstream model provider. Check the request content and try again.'));
        const result = await runCommerceBatch({ ...draft(), references: Array.from({ length: 5 }, (_, i) => media(`ref-${i}`)) }, model, rejected, vi.fn(), { owner: 'tool', chatConfig, stopped: () => false }, io);
        expect(rejected).toHaveBeenCalledTimes(3); expect(result[0].errorMsg).toContain('请求被上游拒绝'); expect(result[3].errorMsg).toContain('已停止后续生成');
    });
    it('aligns all enumerations, image limits and independent country/language settings', () => {
        expect(MARKETS).toHaveLength(13); expect(LANGUAGES).toHaveLength(18); expect(APLUS_RATIOS).toContain('970:600');
        expect(commerceProblem(draft())).toBe('');
        expect(commerceProblem({ ...draft(), products: [] })).toContain('商品');
        expect(commerceProblem({ ...draft(), products: [...draft().products, media('six')] })).toContain('5');
        expect(commerceProblem({ ...draft(), references: Array(11).fill(media('ref')) })).toContain('10');
        expect(commerceProblem({ ...draft(), products: [media('p'), media('p')] })).toContain('重复');
        expect(commerceProblem({ ...draft(), references: [media('product-0')] })).toContain('重复');
        expect(commerceProblem({ ...draft(), requirementEnabled: true, requirement: 'a'.repeat(301) })).toContain('300');
        const restored = parseCommerceDraft({ ...draft(), imageType: 'a_plus', ratio: 'bad', country: 'US', language: 'zh', apiKey: model.key });
        expect(restored).toMatchObject({ ratio: '970:600', country: 'US', language: 'zh' });
        expect(JSON.stringify(restored)).not.toContain(model.key);
        expect(parseCommerceDraft({ ...draft(), products: [{ ...media('bad'), assetId: undefined, url: 'blob:expired' }] }).products).toEqual([]);
        expect(isCacheDirectoryContentKey(COMMERCE_DRAFT_KEY)).toBe(true);
        expect(isCacheDirectoryContentKey(`${COMMERCE_DRAFT_KEY}_teaching`)).toBe(true);
    });
    it('accepts and restores standard ratios alongside the A+ presets in detail-page mode', () => {
        const options = commerceRatioOptions('a_plus');
        expect(options.map(option => option.value)).toEqual([...APLUS_RATIOS, ...PRODUCT_RATIOS]);
        expect(options.slice(0, 3).map(option => option.label)).toEqual(['A+ 高级（PC）1464:600', 'A+ 高级（APP）600:450', 'A+ 普通 970:600']);
        expect(commerceRatioOptions('product').map(option => option.value)).toEqual(PRODUCT_RATIOS);
        for (const ratio of [...APLUS_RATIOS, ...PRODUCT_RATIOS]) {
            const input = { ...draft(), imageType: 'a_plus' as const, ratio };
            expect(commerceProblem(input), ratio).toBe('');
            expect(parseCommerceDraft(JSON.parse(JSON.stringify(input))).ratio, ratio).toBe(ratio);
        }
        expect(parseCommerceDraft({ ...draft(), imageType: 'a_plus', ratio: 'bad' }).ratio).toBe('970:600');
        expect(parseCommerceDraft({ ...draft(), imageType: 'product', ratio: '1464:600' }).ratio).toBe('1:1');
    });
    it('separates product identity, reference layout, language and optional instructions', () => {
        const input = { ...draft(), language: '', requirement: '标题红色', requirementEnabled: false };
        expect(commercePrompt(input)).toContain('第 6 张'); expect(commercePrompt(input)).toContain('无文字模式');
        expect(commercePrompt(input)).not.toContain('标题红色');
        expect(commercePrompt({ ...input, language: 'zh', requirementEnabled: true })).toContain('标题红色');
        expect(commercePrompt({ ...input, language: 'ar' })).toContain('不镜像商品');
        expect(commerceModelSettings({ ...draft(), imageType: 'a_plus', ratio: '970:600' }, model)).toEqual({ ratio: '3:2', resolution: '2K' });
    });
    it('persists before submission, binds all five products and exactly one reference in order, and retains SQL recipes', async () => {
        const { io, saved } = fixture();
        const run = vi.fn<EditImageRunner>(async (_source, _prompt, _config, _ratio, _resolution, options) => {
            expect(saved[0]).toHaveLength(3);
            expect(saved.some(items => items.some(item => item.commerce?.referenceIndex === run.mock.calls.length - 1 && item.commerce.analysis))).toBe(true);
            expect(saved[0].every(item => isGenerationSessionAlive(item.id))).toBe(true);
            options?.onRemoteTaskId?.(`remote-${run.mock.calls.length}`); options?.onProgress?.(65);
            return ['https://result.test/image.png'];
        });
        const output = await runCommerceBatch(draft(), model, run, vi.fn(), { owner: 'tool', chatConfig, stopped: () => false }, io);
        expect(run).toHaveBeenCalledTimes(3); expect(io.analyze).toHaveBeenCalledTimes(3);
        expect(saved.find(items => items[0].commerce?.analysis)?.[0].prompt).toContain(blueprint.layout);
        expect(JSON.stringify(saved)).not.toContain(chatConfig.key);
        for (let i = 0; i < 3; i++) {
            expect(run.mock.calls[i][0]).toBe('https://assets.test/product-0.png');
            expect(run.mock.calls[i][5]?.refImages).toEqual(['product-1', 'product-2', 'product-3', 'product-4', `ref-${i}`].map(id => `https://assets.test/${id}.png`));
            expect(output[i]).toMatchObject({ status: 'completed', remoteTaskId: `remote-${i + 1}`, commerce: { referenceIndex: i } });
            const packed = packHistoryForClosedPanelMemory([output[i]])[0], row = toHistoryUpsertItem(packed)!;
            expect(row.payload.commerce).toEqual(output[i].commerce); expect(row.payload._assetId).toBe(output[i]._assetId);
            expect(JSON.stringify(row)).not.toContain(model.key);
        }
        expect(new Set(output.map(item => item.commerce!.batchId)).size).toBe(1);
        expect(output.some(item => isGenerationSessionAlive(item.id))).toBe(false);
    });
    it('keeps partial success and reruns only the requested reference with its origin', async () => {
        const { io } = fixture(), run = vi.fn<EditImageRunner>().mockResolvedValueOnce(['result-0']).mockRejectedValueOnce(new Error('model rejected image')).mockResolvedValueOnce(['result-2']);
        const output = await runCommerceBatch(draft(), model, run, vi.fn(), { owner: 'tool', chatConfig, stopped: () => false }, io);
        expect(output.map(item => item.status)).toEqual(['completed', 'failed', 'completed']);
        const retry = vi.fn<EditImageRunner>().mockResolvedValue(['retry-result']);
        const batchId = output[1].commerce!.batchId;
        const retried = await runCommerceBatch(draft(), model, retry, vi.fn(), { owner: 'tool', chatConfig, batchId, referenceIndex: 1, originId: output[1].id, cachedAnalyses: [output[1].commerce!.analysis!], stopped: () => false }, io);
        expect(retry).toHaveBeenCalledTimes(1); expect(retry.mock.calls[0][5]?.refImages?.at(-1)).toContain('ref-1');
        expect(retried[0].commerce?.originId).toBe(output[1].id);
        expect(commerceBatchItems([...output, ...retried], batchId).map(item => item.id)).toEqual([output[0].id, retried[0].id, output[2].id]);
        expect(io.analyze).toHaveBeenCalledTimes(3); expect(retried[0].commerce?.analysis).toEqual(output[1].commerce?.analysis);
    });
    it('stops remaining submissions on billing failure, user stop or unavailable persistence', async () => {
        const first = fixture(), run = vi.fn<EditImageRunner>().mockRejectedValue(new Error('余额不足'));
        const output = await runCommerceBatch(draft(), model, run, vi.fn(), { owner: 'tool', chatConfig, stopped: () => false }, first.io);
        expect(run).toHaveBeenCalledTimes(3); expect(output.every(item => item.status === 'failed')).toBe(true);
        const second = fixture(), stoppedRun = vi.fn<EditImageRunner>();
        await runCommerceBatch(draft(), model, stoppedRun, vi.fn(), { owner: 'tool', chatConfig, stopped: () => true }, second.io);
        expect(stoppedRun).not.toHaveBeenCalled();
        second.io.persist = vi.fn().mockRejectedValue(new Error('SQL unavailable'));
        await expect(runCommerceBatch(draft(), model, stoppedRun, vi.fn(), { owner: 'tool', chatConfig, stopped: () => false }, second.io)).rejects.toThrow('SQL unavailable');
        expect(stoppedRun).not.toHaveBeenCalled();
    });
    it('keeps provider URL and remote ID if saving the result fails', async () => {
        const { io } = fixture(); io.store = vi.fn().mockRejectedValue(new Error('disk full'));
        const run: EditImageRunner = async (_s, _p, _c, _r, _z, options) => { options?.onRemoteTaskId?.('remote-save'); return ['https://result.test/original.png']; };
        const output = await runCommerceBatch(draft(), model, run, vi.fn(), { owner: 'tool', chatConfig, referenceIndex: 0, stopped: () => false }, io);
        expect(output[0]).toMatchObject({ status: 'failed', remoteTaskId: 'remote-save', originalUrl: 'https://result.test/original.png' });
    });
    it('rejects invalid analysis and keys reuse by reference, analysis model and channel', () => {
        expect(parseCommerceBlueprint('```json\n' + JSON.stringify(blueprint) + '\n```')).toEqual(blueprint);
        expect(() => parseCommerceBlueprint('an explanation')).toThrow('JSON');
        expect(() => parseCommerceBlueprint('{"layout":"top"}')).toThrow('product');
        expect(parseCommerceDraft({ model: model.id })).toMatchObject({ chatModel: '', chatGroup: commerceDraft().chatGroup });
        const key = commerceAnalysisKey(media('ref'), chatConfig, 'auto');
        expect(commerceAnalysisKey(media('other'), chatConfig, 'auto')).not.toBe(key);
        expect(commerceAnalysisKey(media('ref'), { ...chatConfig, modelName: 'other' }, 'auto')).not.toBe(key);
        expect(commerceAnalysisKey(media('ref'), chatConfig, 'other')).not.toBe(key);
    });
    it('does not render failed analyses, stops on analysis billing errors, and saves before rendering', async () => {
        const { io } = fixture(), run = vi.fn<EditImageRunner>().mockResolvedValue(['output']);
        io.analyze = vi.fn().mockRejectedValueOnce(new Error('invalid JSON')).mockResolvedValue(blueprint);
        const output = await runCommerceBatch(draft(), model, run, vi.fn(), { owner: 'tool', chatConfig, stopped: () => false }, io);
        expect(output.map(item => item.status)).toEqual(['failed', 'completed', 'completed']);
        expect(output[0].errorMsg).toContain('参考图分析失败'); expect(run).toHaveBeenCalledTimes(2);
        run.mockClear();
        io.analyze = vi.fn().mockRejectedValue(Object.assign(new Error('payment required'), { status: 402 }));
        await runCommerceBatch(draft(), model, run, vi.fn(), { owner: 'tool', chatConfig, stopped: () => false }, io);
        expect(io.analyze).toHaveBeenCalledTimes(3); expect(run).not.toHaveBeenCalled();
        const unavailable = fixture();
        unavailable.io.persist = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValue(new Error('SQL unavailable'));
        await expect(runCommerceBatch(draft(), model, run, vi.fn(), { owner: 'tool', chatConfig, stopped: () => false }, unavailable.io)).rejects.toThrow('SQL unavailable');
        expect(run).not.toHaveBeenCalled();
    });
    it('keeps completed analysis when stopped and analyzes again after changing model or invalid cached data', async () => {
        const { io } = fixture(), run = vi.fn<EditImageRunner>().mockResolvedValue(['output']);
        let stopped = false;
        io.analyze = vi.fn(async () => { stopped = true; return blueprint; });
        const output = await runCommerceBatch(draft(), model, run, vi.fn(), { owner: 'tool', chatConfig, stopped: () => stopped }, io);
        expect(run).not.toHaveBeenCalled(); expect(output[0].commerce?.analysis?.blueprint).toEqual(blueprint);
        io.analyze = vi.fn(async () => blueprint);
        const cachedAnalyses = [output[0].commerce!.analysis!];
        await runCommerceBatch(draft(), model, run, vi.fn(), { owner: 'tool', chatConfig: { ...chatConfig, id: 'new' }, cachedAnalyses, referenceIndex: 0, stopped: () => false }, io);
        expect(io.analyze).toHaveBeenCalledTimes(1);
        await runCommerceBatch(draft(), model, run, vi.fn(), { owner: 'tool', chatConfig, cachedAnalyses: [{ ...cachedAnalyses[0], blueprint: {} as typeof blueprint }], referenceIndex: 0, stopped: () => false }, io);
        expect(io.analyze).toHaveBeenCalledTimes(2);
    });

});

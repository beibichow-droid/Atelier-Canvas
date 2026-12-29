import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiConfig } from '../../config/api.types';
import { REPAIR_EXTRACTION_VERSION, newRepairLayer, type RepairProject } from './cutoutRepair';

vi.mock('../../config', () => ({ apiConfigManager: { getResolvedModelBaseUrl: () => 'https://fixture.invalid', getGlobalApiKey: () => '' } }));
vi.mock('../../config/api.manager', () => ({ apiConfigManager: {} }));
vi.mock('../../utils/nodeApiKeyResolver', () => ({ resolveNodeApiKey: () => 'fixture' }));
vi.mock('../../utils/agentChatStream', () => ({ postAgentChatRequest: vi.fn(), readAgentChatStream: vi.fn() }));
vi.mock('../../utils/webSearchChat', () => ({ loadChatApiProtocol: () => 'chat' }));
vi.mock('./repairMedia', () => ({
    loadRepairImage: vi.fn(async () => ({})), repairAnnotation: () => 'annotation',
    prepareRepairTarget: () => ({ image: 'target-input', mask: 'alpha-mask', size: 512, crop: {} }),
    prepareRepairBackground: vi.fn(() => ({ image: 'original-background-input', guide: 'background-guide', mask: 'alpha-mask', size: 512 })),
    placeRepairTarget: vi.fn(() => ({})), placeRepairBackground: vi.fn(() => ({})),
    ensureRepairTransparency: vi.fn(async (image) => image), mergeRepairCompletion: () => ({}),
    repairBlob: async () => new Blob(['PNG']), saveRepairMedia: vi.fn(async () => ({ url: 'saved.png' })),
}));
import { analyzeRepair, runRepair } from './repairRun';
import { saveRepairMedia, prepareRepairBackground, placeRepairBackground, placeRepairTarget, ensureRepairTransparency } from './repairMedia';
import { postAgentChatRequest, readAgentChatStream } from '../../utils/agentChatStream';

function fixture() {
    const project: RepairProject = { version: 1, id: 'project', name: 'source', source: { url: 'original' }, width: 800, height: 600,
        layers: [newRepairLayer([.1, .1, .4, .8], '人物'), newRepairLayer([.5, .5, .9, .9], '玩偶')],
        instruction: '', extract: true, fill: true, imageModelId: 'gpt-image-2', chatModelId: 'vision', imageGroup: 'official', chatGroup: 'auto' };
    const controller = new AbortController();
    return { project, config: { id: 'gpt-image-2', modelName: 'gpt-image-2' } as ApiConfig,
        run: vi.fn(async () => ['returned.png']), signal: controller.signal, controller,
        onStatus: vi.fn(), onPlan: vi.fn(), onLayer: vi.fn(), onMatte: vi.fn(), onReview: vi.fn(), onError: vi.fn() };
}

function scene(f: ReturnType<typeof fixture>) {
    return JSON.stringify({ targets: f.project.layers.filter(l => l.enabled).map((l, i) => ({ id: i + 1, description: `${l.name}及附属物，保留可见细节` })), background: '恢复淡黄色墙面，延续桌沿黑线，保留右侧笔筒' });
}
function mockScene(f: ReturnType<typeof fixture>) {
    vi.mocked(postAgentChatRequest).mockResolvedValueOnce({ ok: true } as Response);
    vi.mocked(readAgentChatStream).mockResolvedValueOnce(scene(f));
}
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

describe('GPT repair orchestration', () => {
    it('plans from the source before drawing and passes the scene plan to background generation', async () => {
        const f = fixture(); mockScene(f);
        vi.mocked(postAgentChatRequest).mockResolvedValueOnce({ ok: true } as Response);
        vi.mocked(readAgentChatStream).mockResolvedValueOnce('{"passed":true,"remainingTargets":[]}');
        f.onPlan.mockImplementationOnce(() => { expect(f.run).not.toHaveBeenCalled(); });
        await runRepair({ ...f, chatConfig: { id: 'vision' } as ApiConfig });
        expect(f.onPlan).toHaveBeenCalledWith(f.project.layers.map(l => ({ ...l, description: `${l.name}及附属物，保留可见细节` })));
        const requests = f.run.mock.calls as unknown[][];
        expect(requests[0][1]).toContain('整张图的分层清单');
        expect(requests[0][1]).toContain('人物及附属物，保留可见细节');
        expect(requests[2][0]).toBe('original-background-input');
        expect(requests[2][1]).toContain('延续桌沿黑线，保留右侧笔筒');
        expect(f.project.layers[0].description).toBe('');
    });
    it('stops an invalid or cancelled scene plan before drawing or overwriting layers', async () => {
        for (const cancelled of [false, true]) {
            const f = fixture();
            vi.mocked(postAgentChatRequest).mockResolvedValueOnce({ ok: true } as Response);
            vi.mocked(readAgentChatStream).mockImplementationOnce(async () => { if (cancelled) f.controller.abort(); return '{}'; });
            await expect(runRepair({ ...f, chatConfig: { id: 'vision' } as ApiConfig })).rejects.toThrow();
            expect(f.run).not.toHaveBeenCalled(); expect(f.onLayer).not.toHaveBeenCalled(); expect(f.onPlan).not.toHaveBeenCalled();
        }
    });
    it('does not save an extraction when shared local cutout cannot produce transparency', async () => {
        const f = fixture();
        vi.mocked(ensureRepairTransparency).mockRejectedValueOnce(new Error('未得到可用的透明图层'));
        await runRepair({ ...f, only: f.project.layers[0].id });
        expect(f.onError).toHaveBeenCalledWith(f.project.layers[0].id, '未得到可用的透明图层');
        expect(f.onMatte).not.toHaveBeenCalled(); expect(f.onLayer).not.toHaveBeenCalled(); expect(saveRepairMedia).not.toHaveBeenCalled();
    });
    it('reserves DeepSeek output budgets for analysis, scene planning and background review', async () => {
        const f = fixture(), chatConfig = { id: 'deepseek-v4-flash-official', modelName: 'deepseek-flash' } as ApiConfig;
        vi.mocked(postAgentChatRequest).mockResolvedValueOnce({ ok: true } as Response)
            .mockResolvedValueOnce({ ok: true } as Response).mockResolvedValueOnce({ ok: true } as Response);
        vi.mocked(readAgentChatStream).mockResolvedValueOnce('{"layers":[{"name":"人物","description":"持笔人物","box":[0,0,1,1]}]}')
            .mockResolvedValueOnce(scene(f)).mockResolvedValueOnce('{"passed":true,"summary":"无残留","remainingTargets":[]}');
        await analyzeRepair(f.project, chatConfig, f.signal, f.onStatus);
        await runRepair({ ...f, chatConfig });
        const requests = vi.mocked(postAgentChatRequest).mock.calls.map(([request]) => request);
        expect(requests.map(request => request.maxTokens)).toEqual([2500, 2500, 700]);
        expect(requests.every(request => request.reasoningEffort === 'none' && request.modelName === 'deepseek-flash')).toBe(true);
        expect(f.onError).not.toHaveBeenCalled();
        expect(f.onReview).toHaveBeenCalledWith(undefined);
    });
    it.each([
        ['reasoning only', { reasoning_content: 'analysis', content: null }, 'stop', '只返回了思考内容'],
        ['thinking exhausted the budget', { reasoning_content: 'analysis', content: null }, 'length', '达到输出上限'],
        ['truncated JSON', { content: '{"layers":[' }, 'max_tokens', '达到输出上限'],
        ['parseable but truncated plan', { content: '{"layers":[{"name":"部分目标","box":[0,0,1,1]}]}' }, 'length', '达到输出上限'],
        ['empty response', { content: '  ' }, 'stop', '没有返回识别结果'],
    ])('reports %s before parsing a plan and retains the project', async (_name, delta, finishReason, message) => {
        const f = fixture(), before = structuredClone(f.project);
        const { readAgentChatStream: readStream } = await vi.importActual<typeof import('../../utils/agentChatStream')>('../../utils/agentChatStream');
        const sse = `data: ${JSON.stringify({ choices: [{ delta, finish_reason: finishReason }] })}\n\ndata: [DONE]\n\n`;
        vi.mocked(postAgentChatRequest).mockResolvedValueOnce(new Response(sse, { headers: { 'Content-Type': 'text/event-stream' } }));
        vi.mocked(readAgentChatStream).mockImplementationOnce(readStream);
        await expect(analyzeRepair(f.project, { id: 'deepseek-v4-flash-official', modelName: 'deepseek-flash' } as ApiConfig,
            f.signal, f.onStatus, f.project.layers[0])).rejects.toThrow(String(message));
        expect(f.project).toEqual(before);
        expect(postAgentChatRequest).toHaveBeenCalledTimes(1);
        expect(f.run).not.toHaveBeenCalled();
    });
    it('still reads the final plan when a provider returns reasoning followed by normal content', async () => {
        const f = fixture();
        const { readAgentChatStream: readStream } = await vi.importActual<typeof import('../../utils/agentChatStream')>('../../utils/agentChatStream');
        const plan = '{"layers":[{"name":"黑猫","description":"保留眼睛与口红","box":[0.1,0.2,0.7,0.9]}]}';
        const events = [
            { choices: [{ delta: { reasoning_content: 'checking image' }, finish_reason: null }] },
            { choices: [{ delta: { content: plan }, finish_reason: 'stop' }] },
        ];
        vi.mocked(postAgentChatRequest).mockResolvedValueOnce(new Response(events.map(e => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n',
            { headers: { 'Content-Type': 'text/event-stream' } }));
        vi.mocked(readAgentChatStream).mockImplementationOnce(readStream);
        const layers = await analyzeRepair(f.project, { id: 'deepseek-v4-flash-official', modelName: 'deepseek-flash' } as ApiConfig,
            f.signal, f.onStatus, f.project.layers[0]);
        expect(layers[0]).toMatchObject({ name: '黑猫', description: '保留眼睛与口红', box: f.project.layers[0].box });
        expect(postAgentChatRequest).toHaveBeenCalledTimes(1);
    });
    it('stops subsequent drawing requests on an unavailable upstream key without discarding successful layers', async () => {
        const f = fixture();
        f.run.mockResolvedValueOnce(['image']).mockRejectedValueOnce(new Error('改图请求失败: 503 {"code":"fail_submit_task","message":"no_upstream_key"}'));
        await expect(runRepair(f)).rejects.toThrow('已停止后续抠补');
        expect(f.run).toHaveBeenCalledTimes(2);
        expect(f.onLayer.mock.calls.map(call => call[0])).toEqual([f.project.layers[0].id]);
        expect(f.onError).toHaveBeenCalledTimes(1);
        expect(prepareRepairBackground).not.toHaveBeenCalled();
    });
    it('analyzes a selected crop while retaining its box, identity, output and user choices', async () => {
        const f = fixture(), target = f.project.layers[0];
        Object.assign(target, { notes: '保留笔', complete: true, visible: false, offset: { x: 12, y: 23 }, output: { url: 'kept.png' }, matte: { url: 'old-matte.png' } });
        const before = structuredClone(f.project);
        vi.mocked(postAgentChatRequest).mockResolvedValueOnce({ ok: true } as Response);
        vi.mocked(readAgentChatStream).mockResolvedValueOnce('{"layers":[{"name":"持笔角色","description":"保留眼睛和手中的笔，排除桌沿","box":[0,0,1,1],"complete":false}]}');
        const layers = await analyzeRepair(f.project, { id: 'vision' } as ApiConfig, f.signal, f.onStatus, target);
        expect(layers).toEqual([{ ...target, name: '持笔角色', description: '保留眼睛和手中的笔，排除桌沿', matte: undefined, dirty: true, error: undefined }]);
        expect(f.project).toEqual(before);
        const request = vi.mocked(postAgentChatRequest).mock.calls[0][0];
        expect(request.reasoningEffort).toBeUndefined();
        expect(request.messages[0].content).toEqual([
            { type: 'text', text: expect.stringContaining('只识别当前框选目标') },
            { type: 'image_url', image_url: { url: 'target-input' } }, { type: 'image_url', image_url: { url: 'annotation' } },
        ]);
        expect(f.run).not.toHaveBeenCalled();
    });
    it('rejects multi-target or empty current-target descriptions without changing the existing project', async () => {
        const f = fixture(), before = structuredClone(f.project), target = f.project.layers[0];
        for (const layers of [[{ name: '角色', description: '', box: [0, 0, 1, 1] }], [target, f.project.layers[1]]]) {
            vi.mocked(postAgentChatRequest).mockResolvedValueOnce({ ok: true } as Response);
            vi.mocked(readAgentChatStream).mockResolvedValueOnce(JSON.stringify({ layers }));
            await expect(analyzeRepair(f.project, { id: 'vision' } as ApiConfig, f.signal, f.onStatus, target)).rejects.toThrow('单个目标的有效说明');
        }
        expect(f.project).toEqual(before);
    });
    it('passes selected resolution and thinking quality through matte, completion and background calls', async () => {
        const f = fixture();
        f.config = { id: 'gpt-image-2.5-flare-fal', modelName: 'gpt-image-2.5-flare' } as ApiConfig;
        f.project.imageResolution = '4K'; f.project.imageQuality = 'max'; f.project.layers[0].complete = true;
        await runRepair(f);
        expect(f.run).toHaveBeenCalledTimes(4);
        for (const call of f.run.mock.calls as unknown[][]) {
            expect(call[2]).toBe(f.config);
            expect(call[4]).toBe('4K');
            expect(call[5]).toMatchObject({ preserveImageDimensions: true,
                sourceSettings: { gptImage2Resolution: '4K', gptImageQuality: 'max' } });
        }
    });
    it('extracts native color layers and repairs the source separately without transplanting generated alpha', async () => {
        const f = fixture(); await runRepair(f);
        expect(f.run).toHaveBeenCalledTimes(3);
        const options = f.run.mock.calls.map(call => (call as unknown[])[5] as Record<string, any>);
        expect(options.map(o => o.sourceSettings.gptImageBackground)).toEqual(['transparent', 'transparent', 'opaque']);
        expect(options.every(o => o.sourceSettings.gptImageQuality === 'high')).toBe(true);
        expect(options[2].refImages).toEqual(['background-guide']);
        expect(options.every(o => o.preserveImageDimensions)).toBe(true);
        expect(options[0].markerMasks).toBeUndefined(); expect(options[1].markerMasks).toBeUndefined();
        expect(options[2].markerMasks[0].width).toBe(512);
        expect(ensureRepairTransparency).toHaveBeenCalledTimes(2); expect(placeRepairTarget).toHaveBeenCalledTimes(2);
        expect(f.onLayer.mock.calls.map(call => call[0])).toEqual([f.project.layers[0].id, f.project.layers[1].id, 'background']);
        expect(prepareRepairBackground).toHaveBeenLastCalledWith({}, f.project.layers.map(l => l.box));
    });
    it('single-layer retry does not regenerate the other layers or background', async () => {
        const f = fixture(); await runRepair({ ...f, only: f.project.layers[1].id });
        expect(f.run).toHaveBeenCalledTimes(1);
        expect(f.onLayer).toHaveBeenCalledWith(f.project.layers[1].id, { url: 'saved.png' });
    });
    it('keeps successful layers and continues after one independent layer fails', async () => {
        const f = fixture(); f.run.mockRejectedValueOnce(new Error('channel failed'));
        await runRepair(f);
        expect(f.onError).toHaveBeenCalledWith(f.project.layers[0].id, 'channel failed');
        expect(f.onLayer.mock.calls.map(call => call[0])).toEqual([f.project.layers[1].id, 'background']);
        expect(f.onError).toHaveBeenCalledTimes(1);
    });
    it('does not save or publish a late return after stopping', async () => {
        const f = fixture(); vi.mocked(saveRepairMedia).mockClear();
        f.run.mockImplementationOnce(async () => { f.controller.abort(); return ['late.png']; });
        await expect(runRepair(f)).rejects.toThrow();
        expect(f.run).toHaveBeenCalledTimes(1);
        expect(saveRepairMedia).not.toHaveBeenCalled();
        expect(f.onLayer).not.toHaveBeenCalled();
    });
    it('awaits saved layer publication before advancing to the next request', async () => {
        const f = fixture(); const events: string[] = [];
        f.run.mockImplementation(async () => { events.push('request'); return ['image']; });
        f.onLayer.mockImplementation(async () => { await Promise.resolve(); events.push('published'); });
        await runRepair(f);
        expect(events).toEqual(['request', 'published', 'request', 'published', 'request', 'published']);
    });
    it('fill-only repairs the original without generating or depending on foreground mattes', async () => {
        const f = fixture(); f.project.extract = false; await runRepair(f);
        expect(f.run).toHaveBeenCalledTimes(1);
        expect(f.onMatte).not.toHaveBeenCalled();
        expect(f.onLayer.mock.calls.map(call => call[0])).toEqual(['background']);
    });
    it('upgrades legacy rectangular/chroma-key outputs when starting repair again', async () => {
        const f = fixture();
        f.project.layers.forEach(l => { l.output = { url: 'legacy.png' }; l.matte = { url: 'old-generated-mask.png' }; l.matteVersion = 1; });
        f.project.background = { url: 'legacy-background.png' }; f.project.backgroundDirty = false;
        await runRepair(f);
        expect(f.run).toHaveBeenCalledTimes(3);
        expect(f.onLayer.mock.calls.map(call => call[0])).toContain('background');
    });
    it('only invokes generative completion when requested and keeps the visible matte separate', async () => {
        const f = fixture(); f.project.layers[0].complete = true;
        await runRepair({ ...f, only: f.project.layers[0].id });
        expect(f.run).toHaveBeenCalledTimes(2);
        const options = (f.run.mock.calls[1] as unknown[])[5] as any;
        expect(options.sourceSettings.gptImageBackground).toBe('transparent');
        expect(f.onMatte).toHaveBeenCalledTimes(1);
        expect(f.onLayer).toHaveBeenCalledTimes(1);
    });
    it('corrects a rejected background once from the original reference and publishes only after a passed review', async () => {
        const f = fixture(); mockScene(f);
        const review = async () => {
            expect(f.onLayer.mock.calls.map(call => call[0])).not.toContain('background');
            expect(vi.mocked(saveRepairMedia).mock.calls.map(call => call[1])).not.toContain('修复背景');
            return { ok: true } as Response;
        };
        vi.mocked(postAgentChatRequest).mockImplementationOnce(review).mockImplementationOnce(review);
        vi.mocked(readAgentChatStream).mockResolvedValueOnce('{"passed":false,"summary":"左侧人物留下黑色剪影","remainingTargets":["人物"]}')
            .mockResolvedValueOnce('{"passed":true,"summary":"背景完整","remainingTargets":[]}');
        await runRepair({ ...f, chatConfig: { id: 'vision' } as ApiConfig });
        expect(f.run).toHaveBeenCalledTimes(4);
        const requests = f.run.mock.calls as unknown[][];
        expect(requests[3][1]).toContain('左侧人物留下黑色剪影');
        expect(requests[3][0]).toEqual(requests[2][0]);
        expect(prepareRepairBackground).toHaveBeenCalledTimes(1);
        expect(f.onLayer.mock.calls.map(call => call[0])).toEqual([...f.project.layers.map(l => l.id), 'background']);
        expect(vi.mocked(saveRepairMedia).mock.calls.filter(call => call[1] === '修复背景')).toHaveLength(1);
        expect(f.onError).not.toHaveBeenCalled();
        expect(f.onReview).toHaveBeenCalledWith(undefined);
    });
    it('rejects both bad candidates without replacing an existing background or retrying again', async () => {
        const f = fixture(); mockScene(f); f.project.background = { url: 'previous.png' };
        vi.mocked(postAgentChatRequest).mockResolvedValueOnce({ ok: true } as Response).mockResolvedValueOnce({ ok: true } as Response);
        const rejected = '{"passed":false,"summary":"人物仍可见","remainingTargets":["人物"]}';
        vi.mocked(readAgentChatStream).mockResolvedValueOnce(rejected).mockResolvedValueOnce(rejected);
        await runRepair({ ...f, chatConfig: { id: 'vision' } as ApiConfig });
        expect(f.run).toHaveBeenCalledTimes(4);
        expect(f.onLayer.mock.calls.map(call => call[0])).toEqual(f.project.layers.map(l => l.id));
        expect(vi.mocked(saveRepairMedia).mock.calls.map(call => call[1])).not.toContain('修复背景');
        expect(f.onError).toHaveBeenCalledWith('background', expect.stringContaining('本次背景未保存'));
        expect(f.project.background.url).toBe('previous.png');
        expect(f.onReview).not.toHaveBeenCalled();
    });
    it('does not spend a correction request on an invalid review response', async () => {
        const f = fixture(); mockScene(f);
        vi.mocked(postAgentChatRequest).mockResolvedValueOnce({ ok: true } as Response);
        vi.mocked(readAgentChatStream).mockResolvedValueOnce('not JSON');
        await runRepair({ ...f, chatConfig: { id: 'vision' } as ApiConfig });
        expect(f.run).toHaveBeenCalledTimes(3);
        expect(f.onLayer.mock.calls.map(call => call[0])).not.toContain('background');
        expect(f.onError).toHaveBeenCalledWith('background', expect.stringContaining('有效的背景检查结果'));
    });
    it('keeps the saved background when the review service fails', async () => {
        const f = fixture(); mockScene(f);
        vi.mocked(postAgentChatRequest).mockRejectedValueOnce(new Error('review offline'));
        await runRepair({ ...f, chatConfig: { id: 'vision' } as ApiConfig });
        expect(f.onLayer).toHaveBeenCalledWith('background', { url: 'saved.png' });
        expect(f.onReview).toHaveBeenCalledWith('review offline');
        expect(f.onError).not.toHaveBeenCalled();
    });
    it('bounds slow review waiting while keeping the background available', async () => {
        vi.useFakeTimers();
        const f = fixture(); mockScene(f);
        vi.mocked(postAgentChatRequest).mockImplementationOnce(({ signal }) => new Promise((_resolve, reject) => {
            signal!.addEventListener('abort', () => reject(signal!.reason), { once: true });
        }));
        const result = runRepair({ ...f, chatConfig: { id: 'vision' } as ApiConfig });
        await vi.advanceTimersByTimeAsync(20_001);
        await result;
        expect(f.onLayer).toHaveBeenCalledWith('background', { url: 'saved.png' });
        expect(f.onReview).toHaveBeenCalledWith(expect.stringContaining('检查超时'));
        expect(f.onError).not.toHaveBeenCalled();
    });
    it('stopping during review retains completed foregrounds without saving or publishing an unchecked background', async () => {
        const f = fixture(); mockScene(f);
        vi.mocked(postAgentChatRequest).mockImplementationOnce(async () => {
            f.controller.abort(new Error('stopped')); throw f.signal.reason;
        });
        await expect(runRepair({ ...f, chatConfig: { id: 'vision' } as ApiConfig })).rejects.toThrow('stopped');
        expect(f.onLayer.mock.calls.map(call => call[0])).toEqual(f.project.layers.map(l => l.id));
        expect(vi.mocked(saveRepairMedia).mock.calls.map(call => call[1])).not.toContain('修复背景');
        expect(f.onReview).not.toHaveBeenCalled();
        expect(f.onError).not.toHaveBeenCalled();
    });
    it('still rejects a background failing the hard pixel checks before saving or reviewing it', async () => {
        const f = fixture(); mockScene(f);
        vi.mocked(placeRepairBackground).mockImplementationOnce(() => { throw new Error('背景仍有透明空洞'); });
        await runRepair({ ...f, chatConfig: { id: 'vision' } as ApiConfig });
        expect(f.onLayer.mock.calls.map(call => call[0])).not.toContain('background');
        expect(f.onError).toHaveBeenCalledWith('background', '背景仍有透明空洞');
        expect(postAgentChatRequest).toHaveBeenCalledTimes(1);
    });
    it('reuses saved mattes for pending extraction, but an explicit target redo regenerates its matte', async () => {
        const f = fixture();
        f.project.layers.forEach(l => { l.matte = { url: 'existing-matte.png' }; l.matteVersion = REPAIR_EXTRACTION_VERSION; });
        await runRepair(f);
        expect(f.run).toHaveBeenCalledTimes(1);
        expect(f.onLayer).toHaveBeenCalledTimes(3);
        expect(f.onMatte).not.toHaveBeenCalled();
        f.run.mockClear();
        await runRepair({ ...f, only: f.project.layers[0].id });
        expect(f.run).toHaveBeenCalledTimes(1);
        expect(f.onMatte).toHaveBeenCalledTimes(1);
    });
    it('reports real provider progress and ignores late progress after the request finishes', async () => {
        const f = fixture(); let progress: (n: number) => void = () => {};
        f.run.mockImplementationOnce(async (...args: unknown[]) => {
            progress = (args[5] as any).onProgress;
            progress(24); progress(24); progress(NaN); return ['image'];
        });
        await runRepair({ ...f, only: f.project.layers[0].id });
        expect(f.onStatus.mock.calls.filter(([s]) => s.includes('24%'))).toHaveLength(1);
        const count = f.onStatus.mock.calls.length;
        progress(80); expect(f.onStatus).toHaveBeenCalledTimes(count);
    });
    it('streams concise target descriptions while the analysis JSON is still incomplete', async () => {
        const f = fixture();
        vi.mocked(postAgentChatRequest).mockResolvedValueOnce({ ok: true } as Response);
        vi.mocked(readAgentChatStream).mockImplementationOnce(async ({ onDelta, onReasoning }) => {
            onReasoning?.();
            onDelta('{"layers":[{"name":"黑猫","description":"手持口红');
            return '{"layers":[{"name":"黑猫","description":"手持口红","box":[0.1,0.2,0.7,0.9]}]}';
        });
        const layers = await analyzeRepair(f.project, { id: 'vision' } as ApiConfig, f.signal, f.onStatus);
        expect(f.onStatus).toHaveBeenCalledWith('正在分析「黑猫」 · 手持口红');
        expect(layers[0].name).toBe('黑猫');
    });
});

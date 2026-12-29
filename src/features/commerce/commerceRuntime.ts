import type { ApiConfig } from '../../config/api.types';
import { isSeedreamApiModel } from '../../config/api.constants';
import type { HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { interiorMediaUrl, storeInteriorResult } from '../interiorDesign/interiorDesignRuntime';
import { getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import { isGlobalOssUploadEnabled } from '../../utils/globalOssMaterial';
import { persistHistoryToStorage } from '../../utils/historyPersistence';
import { isTauriEnvironment } from '../../utils/tauriProxy';
import { createHistoryTimeFields } from '../../utils/historySort';
import { teachingTag } from '../../utils/teachingMode';
import { sanitizeGenerationApiErrorMessage } from '../../utils/apiGenerationErrorMessage';
import { beginLiveGenerationPoll, endLiveGenerationPoll } from '../../hooks/useGeneration/generationTaskLifecycle';
import { commerceModelSettings, commerceProblem, commercePrompt, type CommerceDraft, type CommerceAnalysis } from './commerce';
import { analyzeCommerceReference, commerceAnalysisKey, parseCommerceBlueprint } from './commerceAnalysis';

// Exact requested aspect ratio, without stretching the product. Keep the generated resolution.
export async function storeCommerceResult(url: string, id: string, ratio: string, name = '爆款复刻', size?: { width: number; height: number }): Promise<Partial<HistoryItem>> {
    const bitmap = await createImageBitmap(await getBlobFromUrl(url, { compressForApi: false }));
    let croppedUrl = '';
    try {
        const [a, b] = ratio.split(':').map(Number), target = a / b;
        const width = Math.min(bitmap.width, Math.round(bitmap.height * target)), height = Math.min(bitmap.height, Math.round(bitmap.width / target));
        if (Math.abs(bitmap.width / bitmap.height - target) < .002) return await storeInteriorResult(url, name, id, size);
        const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('无法调整输出比例，请重试保存。');
        ctx.drawImage(bitmap, (bitmap.width - width) / 2, (bitmap.height - height) / 2, width, height, 0, 0, width, height);
        const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('结果图片保存失败')), 'image/png'));
        croppedUrl = URL.createObjectURL(blob);
        return await storeInteriorResult(croppedUrl, name, id, size);
    } finally { bitmap.close(); if (croppedUrl) URL.revokeObjectURL(croppedUrl); }
}
export const commerceIO = {
    analyze: analyzeCommerceReference,
    resolve: interiorMediaUrl,
    store: storeCommerceResult,
    persist: (items: HistoryItem[]) => persistHistoryToStorage(items, { force: true, requireSql: isTauriEnvironment() }),
};

/** Each reference has its own durable history row; never resubmit a completed sibling. */
export async function runCommerceBatch(input: CommerceDraft, model: ApiConfig, run: EditImageRunner,
    update: (items: HistoryItem[]) => void, options: { owner: string; chatConfig: ApiConfig; cachedAnalyses?: CommerceAnalysis[]; signal?: AbortSignal; referenceIndex?: number; batchId?: string; originId?: string; stopped: () => boolean }, io = commerceIO) {
    const draft = structuredClone(input), config = { ...model }, chatConfig = { ...options.chatConfig }, problem = commerceProblem(draft);
    if (problem) throw new Error(problem);
    if (!chatConfig.id || chatConfig.enabled === false || chatConfig.chatCapabilities?.images === false) throw new Error('请选择支持图片输入的分析模型。');
    draft.chatModel = chatConfig.id;
    if (options.referenceIndex !== undefined && (!Number.isInteger(options.referenceIndex) || !draft.references[options.referenceIndex])) throw new Error('对应参考图不存在。');
    const batchId = options.batchId || crypto.randomUUID(), settings = commerceModelSettings(draft, config), prompt = commercePrompt(draft), useOss = isGlobalOssUploadEnabled();
    const indices = options.referenceIndex === undefined ? draft.references.map((_, index) => index) : [options.referenceIndex];
    const items: HistoryItem[] = indices.map(referenceIndex => ({
        id: crypto.randomUUID(), type: 'image', url: '', prompt, modelName: config.modelName, studioTool: 'product-clone',
        sourceNodeId: options.owner, status: 'generating', progress: 0, ratio: draft.ratio, _globalOssUrlOnly: useOss, ...teachingTag(), ...createHistoryTimeFields(Date.now()),
        commerce: { batchId, referenceIndex, originId: options.originId, draft, requestRatio: settings.ratio, resolution: settings.resolution, phase: 'queued' },
        apiConfig: { modelId: config.id, baseUrl: config.url, apiKey: '' },
    }));
    await io.persist(items);
    // Queued siblings are alive too, even when earlier references take several minutes.
    items.forEach(item => beginLiveGenerationPoll(item.id));
    try {
        update([...items]);
        let stopReason = '', products: string[] = [], consecutiveRejections = 0;
        try { products = await Promise.all(draft.products.map(io.resolve)); }
        catch (error) { stopReason = error instanceof Error ? error.message : String(error); }
        let persistenceError: unknown;
        const references: string[] = [];
        const emit = (index: number, patch: Partial<HistoryItem>) => {
            items[index] = { ...items[index], ...patch };
            update([...items]);
        };
        const checkStop = () => {
            if (stopReason) throw new Error(stopReason);
            if (options.stopped() || options.signal?.aborted) throw new Error('已停止后续生成。');
        };
        const persist = async (item: HistoryItem) => {
            try {
                await io.persist([item]);
            } catch (error) {
                persistenceError ||= error;
                stopReason = `记录保存失败，已停止后续提交：${error instanceof Error ? error.message : String(error)}`;
            }
        };
        const fail = (index: number, error: unknown, analyzing = false) => {
            const raw = error instanceof Error ? error.message : String(error);
            const mediaRejected = /\b415\b|unsupported[ _-]*media[ _-]*type/i.test(raw);
            const upstreamRejected = /Request rejected by the upstream model provider/i.test(raw);
            const errorMsg = error instanceof Error && error.name === 'AbortError' ? '任务已中断。'
                : mediaRejected ? '上游拒绝本次请求（HTTP 415）。请在渠道日志中核对任务详情。'
                : upstreamRejected ? '请求被上游拒绝。请在渠道日志中核对状态码和远程任务 ID。'
                : sanitizeGenerationApiErrorMessage(raw);
            emit(index, { status: 'failed', errorMsg: analyzing ? `参考图分析失败：${errorMsg}` : errorMsg });
            if (!analyzing) consecutiveRejections = upstreamRejected ? consecutiveRejections + 1 : 0;
            if (mediaRejected || consecutiveRejections >= 3 || [401, 402, 403].includes((error as { status?: number })?.status || 0)
                || /余额不足|insufficient|unauthorized|api.?key|401|403|quota|credit.*enough|鉴权|未授权/i.test(errorMsg)) {
                stopReason ||= `已停止后续生成：${errorMsg}`;
            }
        };
        const runStage = async (stage: number[], limit: number, task: (index: number) => Promise<void>) => {
            let cursor = 0;
            await Promise.all(Array.from({ length: Math.min(limit, stage.length) }, async () => {
                while (cursor < stage.length) await task(stage[cursor++]);
            }));
        };

        await runStage(items.map((_, index) => index), 3, async index => {
            const recipe = items[index].commerce!;
            try {
                checkStop();
                const media = draft.references[recipe.referenceIndex];
                const reference = await io.resolve(media);
                checkStop();
                references[index] = reference;
                const key = commerceAnalysisKey(media, chatConfig, draft.chatGroup);
                let analysis = options.cachedAnalyses?.find(value => value.key === key);
                if (analysis) {
                    try { analysis = { ...analysis, blueprint: parseCommerceBlueprint(JSON.stringify(analysis.blueprint)) }; }
                    catch { analysis = undefined; }
                }
                if (!analysis) {
                    emit(index, { commerce: { ...recipe, phase: 'analyzing' } });
                    const blueprint = await io.analyze(reference, chatConfig, draft.chatGroup, options.signal);
                    analysis = { key, modelName: chatConfig.modelName || chatConfig.id, createdAt: Date.now(), blueprint };
                }
                emit(index, { prompt: commercePrompt(draft, analysis.blueprint), commerce: { ...recipe, analysis, phase: 'ready' } });
            } catch (error) {
                fail(index, error, items[index].commerce?.phase === 'analyzing');
            }
            await persist(items[index]);
        });

        const serial = isSeedreamApiModel(config.templateId || config.id);
        const renderOne = async (index: number, submitted: () => void) => {
            const recipe = items[index].commerce!;
            let receiving = true;
            let remoteSave = Promise.resolve();
            try {
                checkStop();
                emit(index, { commerce: { ...recipe, phase: 'rendering' } });
                const urls = await run(products[0], items[index].prompt || '', config, settings.ratio, settings.resolution, {
                    rawPrompt: true, preserveImageDimensions: true, retrySchemaErrors: false,
                    refImages: [...products.slice(1), references[index]], platformGroup: draft.platformGroup, genUseAliyunOss: useOss,
                    sourceSettings: { ratio: settings.ratio, resolution: settings.resolution, gptImage2AspectRatio: settings.ratio, gptImage2Resolution: settings.resolution },
                    onProgress: value => { if (receiving) emit(index, { progress: Math.min(99, Math.max(0, Math.round(value))) }); },
                    onRemoteTaskId: remoteTaskId => {
                        if (!receiving) return;
                        emit(index, { remoteTaskId });
                        const snapshot = items[index];
                        remoteSave = remoteSave.then(() => persist(snapshot));
                        if (!serial) void remoteSave.then(submitted);
                    },
                });
                receiving = false;
                if (!urls?.[0]) throw new Error('模型未返回图片，可手动重做此张。');
                // Keep the provider result if downloading/caching fails; do not regenerate to retry saving.
                emit(index, { url: urls[0], originalUrl: urls[0], commerce: { ...recipe, phase: 'saving' } });
                await remoteSave;
                const item = items[index];
                const stored = await io.store(urls[0], item.id, draft.ratio);
                consecutiveRejections = 0;
                emit(index, { ...stored, commerce: { ...recipe, phase: 'completed' }, _globalOssUrlOnly: Boolean(stored._globalOssUrlOnly), status: 'completed', progress: 100, durationMs: Date.now() - (item.startTime || Date.now()) });
            } catch (error) {
                receiving = false;
                await remoteSave;
                fail(index, error);
            }
            await persist(items[index]);
        };
        // The analysis stage has settled and persisted every row before any image submission.
        const ready = items.flatMap((item, index) => item.commerce?.phase === 'ready' ? [index] : []);
        const renders: Promise<void>[] = [];
        await runStage(ready, serial ? 1 : 3, index => new Promise<void>(submitted => {
            // Async jobs free their submit slot once their ID is durable; sync jobs hold it until they return.
            renders.push(renderOne(index, submitted).finally(submitted));
        }));
        await Promise.all(renders);
        if (persistenceError) throw persistenceError;
        return items;
    } finally { items.forEach(item => endLiveGenerationPoll(item.id)); }
}

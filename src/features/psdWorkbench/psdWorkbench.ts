import { invoke, isTauri } from '@tauri-apps/api/core';
import { ensureProductionStateSqlite } from '../../utils/productionStateSqlite';
import { readFileAsDataUrl, writeBlobToFile, writeBlobToFileAtomic } from '../../utils/tauriBinaryIpc';
import { blobToDataURL, getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import { apiConfigManager } from '../../config';
import { buildEditImageConfigList } from '../../utils/paintToolModelIds';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { resolveEditImageUiResolution } from '../../components/nodes/inputImage/utils/inputImageEditImageHelpers';
import type { PsdUiNode } from '../psdUi/psdUi';
import { mapAgentPrefsFieldsToNodePayload, type ChatAgentGenPrefs } from '../../utils/chatAgentGenPrefs';
import { savedApiKeyIdFromPlatformGroup } from '../../utils/savedApiKeys';
import { createHistoryTimeFields } from '../../utils/historySort';
import { assetStore } from '../../utils/assetStore';
import {
    buildHistoryItemPatchFromGlobalOss, buildListPreviewFileFromBlob, isGlobalOssUploadEnabled,
    persistHistoryListThumbnailLocal, uploadGlobalMaterialImage,
} from '../../utils/globalOssMaterial';
import type { HistoryUpdater } from '../../app/history/historyWritePlan';
import type { HistoryItem } from '../../types';

export type WorkLayer = PsdUiNode & { src: number; editable: boolean; children?: WorkLayer[] };
type Variant = { id: number; label: string; text?: string; prompt?: string; model?: string };
export type PsdSummary = { id: string; name: string; revision: number };
export type PsdRow = { label: string; role?: string; description?: string; prompt: string };
export type Eyes = Record<string, boolean>;
export type EyePreview = { eyes: Eyes; file: string };
export type PsdDocument = PsdSummary & {
    mcpLocks?: Record<number, 'direct' | 'parent' | 'child'>;
    visibility?: Eyes;
    pendingEyes?: Eyes | null;
    eyePreviews?: EyePreview[] | null;
    previewFile?: string | null;
    batch?: { id: string; layerId: number; model: string; prefs?: ChatAgentGenPrefs; rows: PsdRow[] };
    dir: string; file: string; plan: { canvas: [number, number]; nodes: WorkLayer[] };
    layers: Record<string, { folderId: number; selectedId: number; variants: Variant[] }>;
};
export type PsdEdit = Pick<ChatAgentGenPrefs, 'ratio' | 'resolution' | 'quality' | 'background' | 'moderation' | 'platformGroup' | 'reasoningEffort' | 'geminiImageFormat'> & {
    id: string; layerId: number; revision: number; kind: 'generate' | 'image' | 'text' | 'select' | 'visibility'; visible?: boolean;
    label?: string; text?: string; prompt?: string; model?: string; channel?: string; batchId?: string; selectedId?: number; nodeId?: string; rows?: PsdRow[];
    refImages?: string[]; useStyleRef?: boolean;
};
type Receipt = { id: string; layerId: number; layerName?: string; selectedId: number; selectedName?: string; revision: number; variants?: {id:number;label:string}[] };
export const PSD_CHANGED = 'atelier-psd-workbench-changed';
export async function psdCall<T>(owner: string, action: string, payload: object = {}): Promise<T> {
    if (!isTauri()) throw new Error('PSD 图层工坊需要 Windows 桌面版和 Photoshop。');
    if (!await ensureProductionStateSqlite()) throw new Error('无法打开当前存储位置的生产数据库。');
    return invoke<T>('psd_workbench', { owner, action, payload });
}

export function psdModels() {
    return buildEditImageConfigList(apiConfigManager.getConfigsByType('Image').filter(c => c.enabled !== false));
}

function selectedVariant(entry?: PsdDocument['layers'][string]) {
    return entry?.variants.find(variant => variant.id === entry.selectedId);
}

export function currentPsdNodes(nodes: WorkLayer[], visibility?: Eyes, layers?: PsdDocument['layers']): WorkLayer[] {
    if (!visibility && !layers) return nodes;
    return nodes.map(node => {
        const variant = selectedVariant(layers?.[node.src]);
        const name = !variant || variant.label === node.name ? node.name :
            variant.label.startsWith(node.name + ' · ') ? variant.label : node.name + ' · ' + variant.label;
        return { ...node, name, visible:visibility?.[node.src] ?? node.visible,
            ...(node.children ? {children:currentPsdNodes(node.children,visibility,layers)} : {}) };
    });
}

export function psdLayerRows(nodes: PsdUiNode[], parent: number | null = null) {
    const rows: Array<{ id: number; parent: number | null; name: string; type: string; editable: boolean; visible: boolean; bbox?: number[]; text?: string }> = [];
    for (const node of nodes as WorkLayer[]) {
        rows.push({ id: node.src, parent, name: node.name, type: node.type, editable: node.editable,
            visible: node.visible !== false, bbox: node.bbox, text: node.text?.content });
        if (node.children) rows.push(...psdLayerRows(node.children, node.src));
    }
    return rows;
}

export function parsePsdRows(rows: string[][]) {
    const data = rows.filter(row => row.some(cell => cell.trim()));
    if (/^(神器名称|名称|方案名称)$/.test(data[0]?.[0]?.trim())) data.shift();
    return data.map((cells, i) => {
        const values = cells.map(s => s.trim());
        while (values.length > 2 && !values.at(-1)) values.pop();
        const [name, second, third] = values;
        const description = third || second, role = third ? second : '';
        if (!name || !description || values.length > 3) throw new Error(`第 ${i+1} 行需要「名称、描述」或「名称、所属角色、描述」。`);
        return { label: name, role, description, prompt: role ? `${name}。所属角色：${role}。样式描述：${description}` : `${name}。${description}` };
    });
}

async function asPng(blob: Blob) {
    const bitmap = await createImageBitmap(blob);
    try {
        const header = new Uint8Array(await blob.slice(0,8).arrayBuffer());
        const size = { width: bitmap.width, height: bitmap.height };
        if ([137,80,78,71,13,10,26,10].every((byte,i)=>header[i]===byte)) {
            return { blob: blob.type === 'image/png' ? blob : blob.slice(0, blob.size, 'image/png'), ...size };
        }
        const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('无法读取替换图片');
        ctx.drawImage(bitmap, 0, 0);
        const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('PNG 编码失败')), 'image/png'));
        return { blob: png, ...size };
    } finally { bitmap.close(); }
}

const generatingDocuments = new Set<string>();
type EditOptions = {
    manual?: boolean; image?: () => Promise<Blob>; check?: () => void; progress?: (n: number) => void;
    stopped?: () => boolean; batchProgress?: (ready: number, total: number) => void;
    setHistory?: (update: HistoryUpdater) => void; projectId?: string | null;
};

async function savePsdHistoryImage(id: string, image: Awaited<ReturnType<typeof asPng>>): Promise<Partial<HistoryItem>> {
    const { blob, width, height } = image;
    const size = { width, height, ratio: `${width}:${height}` };
    if (isGlobalOssUploadEnabled()) {
        const uploaded = await uploadGlobalMaterialImage(new File([blob], `${id}.png`, { type: 'image/png' }));
        return buildHistoryItemPatchFromGlobalOss(
            { displayUrls: [uploaded.displayUrl], remoteUrls: [uploaded.remoteUrl] }, size,
        );
    }
    if (!await assetStore.saveBlobAsset(id, blob, `file://psd-workbench/${id}.png`)) throw new Error('素材保存到本地缓存失败。');
    const previewSaved = await persistHistoryListThumbnailLocal(id, blob);
    const thumbnailUrl = previewSaved ? undefined : await blobToDataURL(await buildListPreviewFileFromBlob(blob, id, 512));
    return { ...size, _assetId: id, thumbnailUrl };
}

// A paid output is staged independently of the optimistic PSD revision.
async function generateVariants(owner: string, doc: PsdDocument, targetName: string, edit: PsdEdit,
    requestId: string, run: EditImageRunner, options: EditOptions): Promise<Receipt> {
    const rows = edit.rows ?? [{label:edit.label!, prompt:edit.prompt!}];
    if (!edit.model?.trim()) throw new Error('请选择已接入的改图模型。');
    if (!Array.isArray(rows) || !rows.length || rows.length > 1000 || rows.some(r =>
        !r || typeof r.label !== 'string' || !r.label.trim() || r.label.length > 160 ||
        typeof r.prompt !== 'string' || !r.prompt.trim() || r.prompt.length > 4000))
        throw new Error('每批支持 1–1000 行，每行需要方案名称（最多 160 字）和描述（最多 4000 字）。');
    if (generatingDocuments.has(doc.id)) throw new Error('这份 PSD 已有生成任务正在执行。');
    const {ratio,resolution,quality,background,moderation,platformGroup,reasoningEffort,geminiImageFormat} = edit;
    const prefs = {ratio,resolution,quality,background,moderation,platformGroup,reasoningEffort,geminiImageFormat};
    const userRefs = (edit.refImages || []).filter(Boolean);
    const useStyleRef = edit.useStyleRef !== false;
    const refSignature = userRefs.map(url => `${url.length}:${url.slice(0,24)}:${url.slice(-24)}`);
    const batch = {model:edit.model, prefs, rows};
    const config = psdModels().find(c => c.id === edit.model);
    const scope = {id:doc.id, layerId:edit.layerId, revision:edit.revision, manual:options.manual === true};
    generatingDocuments.add(doc.id);
    let token: string | undefined;
    let completed = 0;
    try {
        options.check?.();
        const claim = await psdCall<{token:string;stage:string;ready:number[];receipt?:Receipt}>(owner,'claim',{
            ...scope,requestId,batch,signature:JSON.stringify([edit.layerId,edit.revision,batch,useStyleRef,refSignature]),
        });
        if (claim.receipt) return claim.receipt;
        token = claim.token;
        if (!claim.stage || !Array.isArray(claim.ready)) throw new Error('请重启桌面开发版以加载 PSD 批量写入功能。');
        const ready = new Set(claim.ready);
        const missing = rows.map((_,i) => i).filter(i => !ready.has(i));
        completed = ready.size;
        options.batchProgress?.(completed,rows.length);
        if (missing.length) {
            if (!config) throw new Error('请选择已接入的改图模型。');
            const reference = await psdCall<string>(owner,'reference',{id:doc.id,layerId:edit.layerId});
            const [source,style] = await Promise.all([
                readFileAsDataUrl(reference),
                useStyleRef ? readFileAsDataUrl(doc.dir + '/original.png') : Promise.resolve(''),
            ]);
            const extraRefImages = [...(useStyleRef && style ? [style] : []), ...userRefs];
            const refHint = userRefs.length
                ? `另外附带了 ${userRefs.length} 张用户参考图（对应描述中的 @1～@${userRefs.length}），请参考其造型、配色与材质细节。`
                : '';
            const styleHint = useStyleRef
                ? '第二张是整张原始 PSD 的固定风格参考。保持全图的调色、线宽、材质、光源、透视和细节密度。'
                : '保持与原图层协调的画风与细节密度。';
            const base = `制作单独的游戏 UI 素材。第一张是「${targetName}」原图层；${styleHint}${refHint}沿用原图层的朝向与主体占比，只输出替换素材，${background === 'opaque' ? '使用不透明底色' : '保留透明背景'}，不绘制界面边框、其他控件或场景。`;
            const settings = mapAgentPrefsFieldsToNodePayload({}, {...prefs, auto:false, mediaType:'image', modelId:config.id});
            const aspect = ratio && ratio !== '智能' ? ratio : 'Auto';
            let cursor = 0;
            const failures: string[] = [];
            const worker = async () => {
                while (!options.stopped?.() && cursor < missing.length) {
                    options.check?.();
                    const index = missing[cursor++], row = rows[index];
                    const historyId = `psd-${claim.token}-${index}`;
                    const time = createHistoryTimeFields();
                    const updateHistory = (patch: Partial<HistoryItem>) => options.setHistory?.(items =>
                        items.map(item => item.id === historyId ? { ...item, ...patch } : item));
                    options.setHistory?.(items => [{
                        ...time, id: historyId, type: 'image', url: '', status: 'generating', progress: 0,
                        projectId: options.projectId ?? undefined, modelName: config.modelName || config.id, ratio: aspect,
                        prompt: `${row.label} · PSD 图层工坊\n${row.prompt}`,
                    }, ...items]);
                    let image: Awaited<ReturnType<typeof asPng>>;
                    try {
                        const urls = await run(source,base + '\n' + row.prompt,config,aspect,resolution || resolveEditImageUiResolution(config.id,''),{
                            refImages:extraRefImages, rawPrompt:true, preserveImageDimensions:aspect.toLowerCase() === 'auto', platformGroup,
                            savedApiKeyId:savedApiKeyIdFromPlatformGroup(platformGroup) || (platformGroup ? undefined : config.savedApiKeyId),
                            sourceSettings:{...settings,gptImageOutputFormat:'png'}, onProgress:rows.length === 1 ? options.progress : undefined,
                            onRemoteTaskId: options.setHistory ? remoteTaskId => updateHistory({ remoteTaskId }) : undefined,
                        });
                        if (!urls?.[0]) throw new Error('模型没有返回图片。');
                        image = await asPng(await getBlobFromUrl(urls[0],{compressForApi:false}));
                    } catch (error) {
                        const errorMsg = error instanceof Error ? error.message : String(error);
                        updateHistory({ status: 'failed', errorMsg });
                        failures.push(`第 ${index+1} 行「${row.label}」：${errorMsg}`);
                        continue;
                    }
                    const saveMaterial = options.setHistory && savePsdHistoryImage(historyId, image).then(
                        patch => updateHistory({ ...patch, status: 'completed', progress: 100, durationMs: Date.now() - time.startTime }),
                        error => updateHistory({ status: 'failed', errorMsg: `图片已生成，${error instanceof Error ? error.message : String(error)}` }),
                    );
                    try {
                        await writeBlobToFileAtomic(doc.dir + '/' + claim.stage + '-row-' + index + '.png',image.blob,{requireAtomic:true});
                        completed++;
                        options.batchProgress?.(completed,rows.length);
                    } catch (error) {
                        failures.push(`第 ${index+1} 行「${row.label}」：${error instanceof Error ? error.message : String(error)}`);
                    } finally { await saveMaterial; }
                }
            };
            const workers = await Promise.allSettled(Array.from({length:Math.min(3,missing.length)},worker));
            for (const worker of workers) if (worker.status === 'rejected') throw worker.reason;
            if (failures.length) throw new Error(`${failures.length} 项生成失败。 ${failures[0]}`);
        }
        if (options.stopped?.()) throw new Error('已暂停批量任务。');
        options.check?.();
        const result = await psdCall<Receipt>(owner,'edit',{...scope,kind:'batchImages',stage:claim.stage,token});
        window.dispatchEvent(new CustomEvent(PSD_CHANGED,{ detail:{owner,id:doc.id} }));
        return result;
    } catch (e) {
        if (token) await psdCall(owner,'fail',{id:doc.id,token}).catch(() => {});
        if (completed) throw new Error(`${e instanceof Error ? e.message : String(e)} 已保留 ${completed}/${rows.length} 张素材，以当前修订重新提交相同清单和设置即可继续。`);
        throw e;
    } finally { generatingDocuments.delete(doc.id); }
}

export async function editPsd(owner: string, edit: PsdEdit, requestId: string, run: EditImageRunner,
    options: EditOptions = {}) {
    const doc = await psdCall<PsdDocument>(owner, 'get', { id: edit.id });
    const target = psdLayerRows(doc.plan.nodes).find(n => n.id === edit.layerId);
    const kind = edit.kind;
    if (!target || (kind !== 'visibility' && !target.editable) || !Number.isSafeInteger(edit.revision)) throw new Error('请选择可编辑图层并提供 PSD 修订号。');
    if (!['generate', 'image', 'text', 'select', 'visibility'].includes(kind)) throw new Error('未知图层操作');
    if (edit.rows !== undefined && kind !== 'generate') throw new Error('批量清单仅适用于生图。');
    if (kind === 'generate') {
        if (target.type === 'text') throw new Error('请选择图片图层。');
        const generate = () => generateVariants(owner,doc,target.name,edit,requestId,run,options);
        if (globalThis.navigator?.locks) {
            return navigator.locks.request('atelier-psd-generate:'+doc.id,{ifAvailable:true},lock=>{
                if (!lock) throw new Error('这份 PSD 已有生成任务正在执行。');
                return generate();
            });
        }
        return generate();
    }
    if (kind === 'visibility' && typeof edit.visible !== 'boolean') throw new Error('请指定图层是否显示。');
    if (kind !== 'select' && kind !== 'visibility' && (!edit.label?.trim() || edit.label.length > 160)) throw new Error('方案名称需为 1–160 个字符。');
    if (kind === 'text' && (target.type !== 'text' || typeof edit.text !== 'string' || edit.text.length > 8000)) throw new Error('请选择文字图层并填写新文字（最多 8000 字）。');
    if (kind === 'image' && target.type === 'text') throw new Error('请选择图片图层。');
    if (kind === 'image' && !options.image) throw new Error('缺少替换图。');
    options.check?.();
    const claim = await psdCall<{ receipt?: Receipt; token: string }>(owner, 'claim', {
        id: doc.id, requestId, revision: edit.revision, layerId:edit.layerId, manual:options.manual === true,
        signature: JSON.stringify(edit, Object.keys(edit).sort()),
    });
    if (claim.receipt) return claim.receipt;
    try {
        const blob = kind === 'image' ? await options.image!() : undefined;
        options.check?.();
        if (blob) await writeBlobToFile(doc.dir + '/' + claim.token + '-input.png', (await asPng(blob)).blob);
        options.check?.();
        const receipt = await psdCall<Receipt>(owner, 'edit', { ...edit, manual:options.manual === true, token: claim.token });
        window.dispatchEvent(new CustomEvent(PSD_CHANGED, { detail: { owner, id: doc.id } }));
        return receipt;
    } catch (error) {
        await psdCall(owner, 'fail', { id: doc.id, token: claim.token }).catch(() => {});
        throw error;
    }
}

export async function readPsdForMcp(owner: string, p: Record<string, unknown>) {
    if (!p.id) return { ok: true, documents: await psdCall<PsdSummary[]>(owner, 'list') };
    const doc = await psdCall<PsdDocument>(owner, 'get', { id: p.id });
    if (p.view === 'preview' || p.view === 'style') {
        const url = await readFileAsDataUrl(doc.dir + '/' + (p.view === 'style' ? 'original' : doc.previewFile || doc.file) + '.png');
        return { ok: true, id: doc.id, revision: doc.revision, mimeType: 'image/png', data: url.split(',')[1] };
    }
    const rows = psdLayerRows(doc.plan.nodes), start = Math.max(0, Number(p.offset) || 0);
    const query = String(p.query ?? '').trim().toLowerCase();
    const matches = rows.filter(row => (p.layerId == null || row.id === p.layerId) && (!query ||
        [row.name,row.text,selectedVariant(doc.layers[row.id])?.label].some(s=>s?.toLowerCase().includes(query))));
    return { ok: true, id: doc.id, name: doc.name, revision: doc.revision, canvas: doc.plan.canvas, count: rows.length,
        matchCount: matches.length, layers: matches.slice(start,start+100).map(row => {
            const entry = doc.layers[row.id], lockReason = doc.mcpLocks?.[row.id];
            return { ...row, visible:doc.visibility?.[row.id] ?? row.visible, ...entry, selectedId:entry?.selectedId ?? row.id, activeName:selectedVariant(entry)?.label ?? row.name,
                editable:row.editable && !lockReason, mcpLocked:!!lockReason, lockReason };
        }), nextOffset: start+100 < matches.length ? start+100 : null };
}

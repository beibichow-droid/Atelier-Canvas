import { lazy, Suspense, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUpRight, Box, History, Save, X } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import type { HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { GitHubSourceLink } from '../../components/UI/GitHubSourceLink';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { setStudioBusy } from '../../app/studioShell/studioActivity';
import { StudioGenerationMedia, studioHistoryImageEntry } from '../../app/studioShell/StudioGenerationMedia';
import { assetStore } from '../../utils/assetStore';
import { teachingDraftKey, teachingTag } from '../../utils/teachingMode';
import { createHistoryTimeFields } from '../../utils/historySort';
import { filterDeletedHistoryItems, loadAllHistoryPages, lookupHistoryItemByIdFromAuthority, persistHistoryToStorage } from '../../utils/historyPersistence';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { registerCacheDirectorySaver } from '../../utils/cacheDirectorySwitch';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import { storeMatteMedia } from '../imageMatte/imageMatteRuntime';
import { modelOriginalBlob, outputModelHistory, storeModelMedia } from '../hd2dOptimize/hd2dOptimizeRuntime';
import { PROCEDURAL_TERRAIN_CHANNEL as channel, PROCEDURAL_TERRAIN_REPOSITORY, type ProceduralTerrainCapture, type ProceduralTerrainDraft } from './proceduralTerrain';
import { fetchTerrainResource } from './proceduralTerrainNetwork';
import { prepareTerrainAssets } from './terrainAssets';
import '../eightDirections/eightDirections.css';
import './proceduralTerrain.css';

const Legacy = lazy(() => import('./TerrainEditorWorkspace'));
const draftKey = () => teachingDraftKey('qiaodoumayi_terrain_original_v1');
const readDraft = (): ProceduralTerrainDraft | null => { try { const value = JSON.parse(localStorage.getItem(draftKey()) || 'null'); return value?.project && (value.project.assetId || value.project.url) ? value : null; } catch { return null; } };
type Props = { host: HTMLElement | null; apiConfigs: ApiConfig[]; runEditImage: EditImageRunner; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>; onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown> };
type Reply = { resolve: (value: any) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> };

export default function ProceduralTerrainWorkspace(props: Props) {
    const { host, history, setHistory, onBack, onSendToCanvas } = props, appearance = useStudioContentTheme(), { isDark } = appearance;
    const mountHost = useRef(host); if (host) mountHost.current = host;
    const frame = useRef<HTMLIFrameElement>(null), pending = useRef(new Map<string, Reply>()), alive = useRef(true), lock = useRef(false), savingDraft = useRef(false), queuedDraft = useRef<{ project: Blob; seed: number; worldMode: string } | null>(null), draft = useRef(readDraft()), owner = useRef(`terrain-original-${crypto.randomUUID()}`);
    const [ready, setReady] = useState(false), [busy, setBusy] = useState(''), [notice, setNotice] = useState(''), [draftStatus, setDraftStatus] = useState(''), [epoch, setEpoch] = useState(0), [unsaved, setUnsaved] = useState<HistoryItem[] | null>(null);
    const [frameSource, setFrameSource] = useState(''), [resourceError, setResourceError] = useState('');
    const [legacy, setLegacy] = useState(false), [legacyStarted, setLegacyStarted] = useState(false), [legacyHost, setLegacyHost] = useState<HTMLDivElement | null>(null), [picker, setPicker] = useState(false), [older, setOlder] = useState<HistoryItem[]>([]), [historyLoading, setHistoryLoading] = useState(false), [limit, setLimit] = useState(40);
    const dialog = useRef<HTMLDialogElement>(null), state = useRef({ host, legacy, ready }); state.current = { host, legacy, ready };
    const origin = window.location.origin;
    const post = (message: object) => frame.current?.contentWindow?.postMessage({ channel, ...message }, origin);
    const request = <T,>(action: string, data: object = {}): Promise<T> => new Promise((resolve, reject) => {
        if (!frame.current?.contentWindow) { reject(new Error('地形编辑器尚未打开。')); return; }
        const id = crypto.randomUUID(), timer = setTimeout(() => { pending.current.delete(id); reject(new Error('地形编辑器处理超时，当前工程仍保留，可重试。')); }, 180000);
        pending.current.set(id, { resolve, reject, timer }); post({ action, id, ...data });
    });
    const saveDraft = async (value: { project: Blob; seed: number; worldMode: string }) => {
        queuedDraft.current = value; if (savingDraft.current) return;
        savingDraft.current = true;
        try {
            while (queuedDraft.current && alive.current) {
                const next = queuedDraft.current; queuedDraft.current = null;
                const id = draft.current?.project.assetId || `local_procedural_terrain_draft_${crypto.randomUUID()}`;
                if (!await assetStore.saveBlobAsset(id, next.project, '', 'local')) throw new Error('原版地形草稿保存失败，请先下载工程。');
                const saved: ProceduralTerrainDraft = { project: { assetId: id, url: '', name: 'terrain.ptrterrain', bytes: next.project.size }, seed: next.seed, worldMode: next.worldMode, updatedAt: Date.now() };
                localStorage.setItem(draftKey(), JSON.stringify(saved)); draft.current = saved;
                if (alive.current) setDraftStatus('草稿已保存');
            }
        } catch (error) { if (alive.current) setNotice(error instanceof Error ? error.message : String(error)); throw error; }
        finally { savingDraft.current = false; }
    };
    const action = async (label: string, operation: () => Promise<void>) => {
        if (lock.current) return;
        if (isStorageTransactionActive()) { setNotice('存储位置正在切换，请稍后再试。'); return; }
        lock.current = true; setBusy(label); setNotice(''); setStudioBusy('canvas', owner.current, true);
        try { await operation(); } catch (error) { if (alive.current) setNotice(error instanceof Error ? error.message : String(error)); }
        finally { lock.current = false; setStudioBusy('canvas', owner.current, false); if (alive.current) setBusy(''); }
    };
    const hostStatus = busy || notice || draftStatus || (ready ? '原版地形引擎已就绪' : '正在加载原版地形引擎…');
    const callbacks = useRef({ request, saveDraft, action, appearance, hostStatus: '' }); callbacks.current = { request, saveDraft, action, appearance, hostStatus };
    useEffect(() => {
        let current = true;
        const controller = new AbortController(), timeout = setTimeout(() => controller.abort(new Error('地形资源下载超时，请检查网络后重试。')), 90000);
        setFrameSource(''); setResourceError(''); setReady(false);
        void prepareTerrainAssets(controller.signal).then(source => { if (current) setFrameSource(source); })
            .catch(error => { if (current) setResourceError(error?.message || String(error)); }).finally(() => clearTimeout(timeout));
        return () => { current = false; clearTimeout(timeout); controller.abort(); };
    }, [epoch]);
    useEffect(() => {
        alive.current = true;
        const resources = new Map<string, AbortController>();
        const onMessage = (event: MessageEvent) => {
            if (event.source !== frame.current?.contentWindow || event.origin !== origin || event.data?.channel !== channel) return;
            const message = event.data;
            if (message.type === 'mounted') {
                post({ action: 'active', active: !!state.current.host && !state.current.legacy });
                post({ action: 'appearance', ...callbacks.current.appearance });
                post({ action: 'status', text: callbacks.current.hostStatus }); return;
            }
            if (message.type === 'resource-cancel') { resources.get(message.id)?.abort(); return; }
            if (message.type === 'resource') {
                if (typeof message.id !== 'string' || typeof message.url !== 'string' || resources.has(message.id)) return;
                const controller = new AbortController(); resources.set(message.id, controller);
                const timeout = setTimeout(() => controller.abort(new Error('地图加载超时，请检查网络后重试。')), 20000);
                void fetchTerrainResource(message.url, controller.signal).then(blob => {
                    if (alive.current && !controller.signal.aborted) post({ action: 'resource-result', id: message.id, blob });
                }).catch(error => { if (alive.current) post({ action: 'resource-result', id: message.id, error: error?.message || String(error) }); }).finally(() => { clearTimeout(timeout); resources.delete(message.id); });
                return;
            }
            if (message.type === 'response') {
                const reply = pending.current.get(message.id); if (!reply) return; pending.current.delete(message.id); clearTimeout(reply.timer);
                if (message.error) reply.reject(new Error(message.error)); else reply.resolve(message.result); return;
            }
            if (message.type === 'ready') {
                void callbacks.current.action('正在恢复原版地形…', async () => {
                    draft.current = readDraft();
                    const blob = draft.current ? await modelOriginalBlob(draft.current.project) : null;
                    await callbacks.current.request('init', { blob });
                    await callbacks.current.request('active', { active: !!state.current.host && !state.current.legacy });
                    if (alive.current) { setReady(true); setDraftStatus(blob ? '已恢复上次工程' : ''); }
                }); return;
            }
            if (message.type === 'autosave' && message.blob instanceof Blob && !isStorageTransactionActive()) void callbacks.current.saveDraft({ project: message.blob, seed: message.seed, worldMode: message.worldMode }).catch(() => {});
            if (message.type === 'save-error') setNotice(`地形自动保存失败：${message.error}`);
            if (message.type === 'download' && message.artifact?.blob instanceof Blob) {
                const { blob, filename } = message.artifact;
                setStudioBusy('canvas', `${owner.current}-download`, true);
                void downloadBlobToUserFolder(blob, filename, 'image').then(saved => {
                    if (alive.current) { post({ action: 'download-result', id: message.id, error: saved.ok ? undefined : saved.error || '保存未完成。' }); setNotice(saved.ok ? saved.hint : saved.error || '保存失败。'); }
                }).catch(error => { if (alive.current) post({ action: 'download-result', id: message.id, error: String(error) }); }).finally(() => setStudioBusy('canvas', `${owner.current}-download`, false));
            }
        };
        window.addEventListener('message', onMessage);
        const reset = () => { for (const controller of resources.values()) controller.abort(); draft.current = readDraft(); setFrameSource(''); setReady(false); setOlder([]); setPicker(false); setUnsaved(null); setNotice(''); setEpoch(n => n + 1); };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, reset);
        return () => {
            for (const controller of resources.values()) controller.abort(); resources.clear();
            post({ action: 'dispose' }); alive.current = false; window.removeEventListener('message', onMessage); window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, reset);
            for (const reply of pending.current.values()) { clearTimeout(reply.timer); reply.reject(new Error('地形工具已关闭。')); } pending.current.clear();
            setStudioBusy('canvas', owner.current, false); setStudioBusy('canvas', `${owner.current}-download`, false);
        };
    }, []);
    useEffect(() => {
        post({ action: 'active', active: !!host && !legacy });
        if (!host || legacy) setPicker(false);
    }, [host, legacy, ready]);
    useEffect(() => { if (ready) post({ action: 'appearance', ...appearance }); }, [appearance, ready]);
    useEffect(() => { post({ action: 'status', text: hostStatus }); }, [hostStatus, epoch]);
    useEffect(() => registerCacheDirectorySaver(async () => {
        if (lock.current || savingDraft.current || unsaved) throw new Error('地形正在处理或保存，请完成后再切换存储位置。');
        if (state.current.ready) await callbacks.current.saveDraft(await callbacks.current.request('project'));
    }), [unsaved]);
    useEffect(() => {
        if (!picker || !host) { dialog.current?.close(); return; }
        dialog.current?.showModal(); setHistoryLoading(true); setLimit(40); let valid = true;
        void Promise.all([loadAllHistoryPages({ mediaType: 'image' }), loadAllHistoryPages({ mediaType: '3d' })]).then(pages => { if (valid) setOlder(pages.flatMap(page => page.items)); }).catch(() => { if (valid) setNotice('地形记录读取失败，请重试。'); }).finally(() => { if (valid) setHistoryLoading(false); }); return () => { valid = false; };
    }, [picker, host]);
    const records = filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...new Map([...older, ...history].map(item => [item.id, item])).values()])).filter(item => item.proceduralTerrain && item.status === 'completed').sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    const persist = async (items: HistoryItem[]) => {
        setUnsaved(items); await persistHistoryToStorage(items, { force: true });
        if (!alive.current) return; setHistory(old => [...items, ...old.filter(item => !items.some(next => next.id === item.id))]); setUnsaved(null); setNotice('原版地形工程与结果已保存。');
    };
    const capture = (kind: 'image' | 'model', send = false) => void action(kind === 'model' ? '正在导出原版地形模型…' : '正在保存原版地形…', async () => {
        const output = await request<ProceduralTerrainCapture>('capture', { kind }); if (!alive.current) return;
        await saveDraft(output);
        const id = crypto.randomUUID(), project = await storeModelMedia(output.project, 'terrain.ptrterrain', `${id}-project`), bitmap = await createImageBitmap(output.preview), width = bitmap.width, height = bitmap.height; bitmap.close();
        const base = { studioTool: 'terrain-editor' as const, modelName: 'Procedural Terrains 2.0.1', status: 'completed' as const, progress: 100, ...teachingTag(), ...createHistoryTimeFields() };
        const recipe = { version: 1 as const, upstreamVersion: '2.0.1' as const, project, seed: output.seed, worldMode: output.worldMode, kind };
        const worldLabel = ({ studio: '区块', infinite: '无限世界', planet: '行星' } as Record<string, string>)[output.worldMode] || output.worldMode;
        const items: HistoryItem[] = [];
        if (kind === 'model') {
            if (!output.model) throw new Error('原版编辑器没有返回模型包。');
            const { default: JSZip } = await import('jszip'), zip = await JSZip.loadAsync(output.model), models = zip.file(/\.glb$/i);
            if (!models.length) throw new Error('导出包没有 GLB，请使用原版导出面板检查当前模式。');
            for (const [index, file] of models.entries()) {
                const itemId = `${id}-${index}`, media = await storeModelMedia(await file.async('blob'), file.name.split('/').pop() || 'terrain.glb', itemId, output.preview);
                items.push({ ...base, id: itemId, type: '3d', threeDFormat: 'glb', ...outputModelHistory(media), proceduralTerrain: recipe, prompt: `原版地形 · ${worldLabel} · 种子 ${output.seed}` });
            }
        } else {
            const media = await storeMatteMedia(output.preview, '原版地形.png', id, width, height);
            items.push({ ...base, id, type: 'image', ...outputModelHistory({ ...media, name: '原版地形.png', bytes: output.preview.size }), width, height, proceduralTerrain: recipe, prompt: `原版地形 · ${worldLabel} · 种子 ${output.seed}` });
        }
        if (!alive.current) return; await persist(items); if (send && alive.current) { await onSendToCanvas?.(items); setNotice('原版地形成果已发送到画布。'); }
    });
    const restore = (item: HistoryItem) => void action('正在恢复原版地形工程…', async () => {
        const full = await lookupHistoryItemByIdFromAuthority(item.id) || item, recipe = full.proceduralTerrain;
        if (!recipe) throw new Error('该记录没有原版地形工程。');
        const blob = await modelOriginalBlob(recipe.project); await request('restore', { blob }); await saveDraft({ project: blob, seed: recipe.seed, worldMode: recipe.worldMode }); if (alive.current) { setPicker(false); setNotice('已恢复原版工程、世界模式和手绘数据。'); }
    });
    if (!mountHost.current) return null;
    return createPortal(<section className={`pt-workspace ed-workspace ${isDark ? 'is-dark' : 'is-light'}`} hidden={!host} aria-label="原版地形编辑">
        <header className="pt-header"><button className="ed-icon" aria-label="返回工具" onClick={onBack}><ArrowLeft size={18} /></button><div className="pt-title"><h1>地形编辑</h1><small>Procedural Terrains · 2.0.1</small></div><GitHubSourceLink repository={PROCEDURAL_TERRAIN_REPOSITORY} /><div className="pt-actions">{!legacy && <><button disabled={!ready || !!busy || !!unsaved} onClick={() => setPicker(true)}><History size={14} />地形记录</button><button disabled={!ready || !!busy || !!unsaved} onClick={() => capture('image')}><Save size={14} />保存到记录</button><button disabled={!ready || !!busy || !!unsaved || !onSendToCanvas} title="将当前视图保存并发送到画布，可继续图生图与编辑" onClick={() => capture('image', true)}><ArrowUpRight size={14} />发送视图</button><button disabled={!ready || !!busy || !!unsaved || !onSendToCanvas} title="使用原版导出器生成 GLB，保存并发送到画布" onClick={() => capture('model', true)}><Box size={14} />发送 3D</button></>}<button disabled={!!busy} onClick={() => { setLegacy(!legacy); setLegacyStarted(true); }}>{legacy ? '返回原版' : '旧版工程'}</button></div></header>
        <div className="pt-content">{frameSource ? <iframe key={epoch} ref={frame} hidden={legacy} title="Procedural Terrains 原版地形编辑器" src={frameSource} allow="fullscreen; clipboard-write" /> : !legacy && <div className="pt-resource-state" role="status"><p>{resourceError || '正在准备地形资源，首次使用需要联网…'}</p>{resourceError ? <button onClick={() => setEpoch(n => n + 1)}>重新加载</button> : <small>素材按需下载，并保存在设置中的缓存目录。</small>}</div>}<div className="pt-legacy" ref={setLegacyHost} hidden={!legacy} />{!!busy && !legacy && <div className="pt-operation-blocker" aria-label="正在处理地形" />}</div>
        {!legacy && unsaved && <footer className="pt-status has-retry"><button disabled={!!busy} onClick={() => void action('正在重试保存…', async () => persist(unsaved))}>重试保存结果</button></footer>}
        {legacyStarted && <Suspense fallback={null}><Legacy {...props} host={host && legacy ? legacyHost : null} onBack={() => setLegacy(false)} /></Suspense>}
        <dialog ref={dialog} className="ed-picker" onCancel={() => setPicker(false)} onClick={event => { if (event.target === event.currentTarget) setPicker(false); }}><header><strong>原版地形记录</strong><button className="ed-icon" aria-label="关闭地形记录" onClick={() => setPicker(false)}><X size={18} /></button></header>{historyLoading && <p role="status">正在读取记录…</p>}<div className="ed-picker-grid">{records.slice(0, limit).map(item => <button key={item.id} disabled={!!busy} onClick={() => restore(item)}><StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(item)} /><span>{item.prompt}</span></button>)}</div>{!historyLoading && !records.length && <p>保存后可在这里继续编辑原版工程。</p>}{records.length > limit && <button onClick={() => setLimit(n => n + 40)}>加载更多</button>}</dialog>
    </section>, mountHost.current);
}

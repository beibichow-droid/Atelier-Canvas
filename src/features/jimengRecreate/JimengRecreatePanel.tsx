import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Loader2, Plus, Sparkles, X } from 'lucide-react';
import type { CanvasNode, Connection } from '../../types';
import type { GenerationDocumentSession } from '../../app/generation/generationDocumentSession';
import { captureRefreshCanvasWrites } from '../../app/generation/generationDocumentCanvasWrites';
import { useApplyCanvasLockedUiScale } from '../../hooks/useApplyCanvasLockedUiScale';
import { JIMENG_CANVAS_RECREATE_MODELS, getJimengCanvasRecreateModel } from '../../utils/jimengCanvasModels';
import { requestJimengCanvasAccount } from '../../utils/jimengCanvasAccount';
import { mediaUrl } from '../jimengWorkbench/jimengWorkbench';
import {
    RECREATE_SUB_MODE_LABELS,
    collectRecreateCandidateImages,
    continueRecreate,
    imageUrlToDataUrl,
    prepareRecreate,
    readRecreateJob,
    recreateSourceFile,
    recreateSourceKey,
    saveRecreateJob,
    withRecreateLock,
    type RecreateJob,
    type RecreateSubMode,
} from './jimengRecreate';
import './jimengRecreate.css';

type LocalRef = { id: string; label: string; url: string; dataUrl?: string };

export default function JimengRecreatePanel({ sourceNode, videoUrl, nodes = [], generateId, setNodes, setConnections, documentSession, onClose, isDark = true }: {
    sourceNode: CanvasNode; videoUrl: string; nodes?: CanvasNode[]; generateId: () => string;
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>; setConnections?: Dispatch<SetStateAction<Connection[]>>;
    documentSession?: GenerationDocumentSession; onClose: () => void; isDark?: boolean;
}) {
    const sourceKey = recreateSourceKey(sourceNode, documentSession?.current().projectId || '', videoUrl);
    const scope = useRef(sourceKey); scope.current = sourceKey;
    const [job, setJob] = useState<RecreateJob | undefined>(() => readRecreateJob(sourceKey));
    const [model, setModel] = useState<string>(JIMENG_CANVAS_RECREATE_MODELS[0].model);
    const spec = useMemo(() => getJimengCanvasRecreateModel(model) || JIMENG_CANVAS_RECREATE_MODELS[0], [model]);
    const [subMode, setSubMode] = useState<RecreateSubMode>('object_swap');
    const [resolution, setResolution] = useState<string>('');
    const [prompt, setPrompt] = useState<string>('');
    const [refs, setRefs] = useState<LocalRef[]>([]);
    const [showPicker, setShowPicker] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const busyRef = useRef(false), mounted = useRef(true), fileRef = useRef<HTMLInputElement>(null), cardRef = useRef<HTMLDivElement>(null);
    const candidates = useMemo(() => collectRecreateCandidateImages(nodes, sourceNode.id), [nodes, sourceNode.id]);

    useApplyCanvasLockedUiScale(cardRef, '50% 0%', true);
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
    useEffect(() => { setJob(readRecreateJob(sourceKey)); setError(''); }, [sourceKey]);
    useEffect(() => {
        if (!spec.subModes.includes(subMode)) setSubMode(spec.subModes[0] as RecreateSubMode);
        if (resolution && !spec.resolutions.includes(resolution)) setResolution('');
    }, [spec, subMode, resolution]);
    useEffect(() => {
        const close = (event: KeyboardEvent) => {
            if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
        };
        document.addEventListener('keydown', close, true);
        return () => document.removeEventListener('keydown', close, true);
    }, [onClose]);

    const save = (next: RecreateJob) => {
        saveRecreateJob(sourceKey, next);
        if (mounted.current && scope.current === sourceKey) setJob(next);
    };

    const toggleCandidate = (cand: { id: string; label: string; url: string }) => {
        setRefs(prev => {
            if (prev.some(r => r.id === cand.id)) return prev.filter(r => r.id !== cand.id);
            if (prev.length >= spec.maxImages) return prev;
            return [...prev, cand];
        });
    };

    const handleUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(event.target.files || []);
        event.target.value = '';
        for (const file of files) {
            const reader = new FileReader();
            reader.onload = () => {
                const dataUrl = String(reader.result || '');
                if (!dataUrl) return;
                setRefs(prev => prev.length >= spec.maxImages ? prev : [...prev, { id: `local:${crypto.randomUUID()}`, label: file.name, url: dataUrl, dataUrl }]);
            };
            reader.readAsDataURL(file);
        }
    };

    const run = async (approve = false) => {
        if (!setNodes || busyRef.current) return;
        busyRef.current = true; setBusy(true); setError('');
        const writes = captureRefreshCanvasWrites(setNodes, documentSession);
        const assertCurrent = () => {
            if (!writes.isCurrent() || !mounted.current || scope.current !== sourceKey) {
                throw new Error('复刻面板已关闭或画布已切换，请重新打开继续查询');
            }
        };
        try {
            await withRecreateLock(sourceKey, async () => {
                const saved = readRecreateJob(sourceKey);
                if (saved?.phase === 'confirmation' && approve) {
                    const { ask } = await import('@tauri-apps/plugin-dialog');
                    if (!await ask(`即梦原片复刻最多使用 ${saved.ceiling} 积分，是否继续？`, {
                        title: '即梦原片复刻积分确认', kind: 'info', okLabel: '确认复刻', cancelLabel: '取消',
                    })) return;
                }
                assertCurrent();
                let next: RecreateJob;
                if (!saved || saved.phase === 'failed') {
                    if (!refs.length) throw new Error('请至少添加 1 张参考图');
                    const videoFile = await recreateSourceFile(sourceNode, videoUrl);
                    assertCurrent();
                    const refFiles: string[] = [];
                    for (const ref of refs) {
                        refFiles.push(ref.dataUrl || await imageUrlToDataUrl(ref.url));
                        assertCurrent();
                    }
                    next = await prepareRecreate({
                        source: sourceNode, videoFile, refFiles, model, subMode, resolution, prompt, save, assertCurrent,
                    });
                } else if (saved.phase === 'succeeded') {
                    next = saved;
                } else {
                    next = await continueRecreate(saved, save, assertCurrent, approve);
                }
                if (next.phase !== 'succeeded' || !next.urls?.[0]) return;
                assertCurrent();
                const id = next.resultNodeId || generateId();
                next = { ...next, resultNodeId: id }; save(next);
                const { getBlobFromUrl } = await import('../../hooks/useGeneration/helpers');
                const blob = await getBlobFromUrl(mediaUrl(next.urls![0]), { compressForApi: false });
                const { getVideoMetadata } = await import('../../utils/image');
                const url = URL.createObjectURL(blob);
                let meta;
                try { meta = await getVideoMetadata(url); } finally { URL.revokeObjectURL(url); }
                assertCurrent();
                const { persistDepthVideoForInputImage } = await import('../videoDepth/convertDepthVideo');
                const title = `${sourceNode.nodeName?.trim() || '视频'}_复刻`;
                const persisted = await persistDepthVideoForInputImage(blob, {
                    sourceNodeId: id, width: meta.w, height: meta.h,
                    fileName: `${title}.mp4`, source: 'jimeng_recreate', assetPrefix: 'jimeng_recreate',
                    extraSettings: { sourceNodeId: sourceNode.id, videoDuration: meta.duration },
                });
                assertCurrent();
                const result: CanvasNode = {
                    id, type: 'input-image', nodeName: title,
                    x: sourceNode.x + sourceNode.width + 24, y: sourceNode.y, width: sourceNode.width, height: sourceNode.height,
                    content: persisted.content, prompt: '', videoPosterUrl: persisted.videoPosterUrl,
                    settings: { ...persisted.settings, mediaType: 'video' },
                };
                writes.setNodes(previous => previous.some(n => n.id === id) || !previous.some(n => n.id === sourceNode.id) ? previous : [...previous, result]);
                setConnections?.(previous => writes.isCurrent() && !previous.some(c => c.id === `jimeng-recreate-${id}`)
                    ? [...previous, { id: `jimeng-recreate-${id}`, from: sourceNode.id, to: id }] : previous);
                void requestJimengCanvasAccount('status').catch(() => {});
                onClose();
            });
        } catch (e) {
            if (mounted.current && scope.current === sourceKey) {
                setJob(readRecreateJob(sourceKey));
                setError(e instanceof Error ? e.message : String(e));
            }
        } finally { busyRef.current = false; if (mounted.current) setBusy(false); }
    };

    useEffect(() => {
        if (job?.phase !== 'submitted') return;
        const timer = window.setInterval(() => { if (!busyRef.current) void run(); }, 15000);
        return () => window.clearInterval(timer);
    }, [job, sourceKey]);

    const pending = job?.phase === 'submitted' || job?.phase === 'confirmation';
    const status = error || job?.error || (busy ? '即梦正在处理…'
        : job?.phase === 'confirmation' ? `本次最多 ${job.ceiling} 积分，点击确认后继续。`
        : job?.phase === 'submitted' ? (job.importing ? '正在导入原片，可关闭后继续查询。' : '复刻处理中，可关闭面板后恢复查询。')
        : job?.phase === 'succeeded' ? '复刻已完成，点击添加到画布。' : '');

    return (
        <div className={`jm-recreate-host nodrag nopan nowheel${isDark ? '' : ' jm-recreate-light'}`}
            data-jimeng-recreate-panel onPointerDown={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()}
            onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}>
            <div ref={cardRef} className="jm-recreate-card" role="dialog" aria-label="即梦原片复刻">
                <div className="jm-recreate-head">
                    <span className="jm-recreate-title"><Sparkles size={14} />即梦原片复刻</span>
                    <button className="jm-recreate-close" aria-label="关闭原片复刻" onClick={onClose}><X size={14} /></button>
                </div>
                <div className="jm-recreate-row">
                    <label>模型</label>
                    <select className="jm-recreate-select" value={model} disabled={busy || pending}
                        onChange={e => setModel(e.target.value)}>
                        {JIMENG_CANVAS_RECREATE_MODELS.map(item => (
                            <option key={item.model} value={item.model}>{item.provider}</option>
                        ))}
                    </select>
                </div>
                <div className="jm-recreate-row">
                    <label>方式</label>
                    <div className="jm-recreate-row" role="group" aria-label="复刻方式">
                        {spec.subModes.map(mode => (
                            <button key={mode} type="button" className="jm-recreate-chip" disabled={busy || pending}
                                aria-pressed={subMode === mode} onClick={() => setSubMode(mode as RecreateSubMode)}>
                                {RECREATE_SUB_MODE_LABELS[mode as RecreateSubMode] || mode}
                            </button>
                        ))}
                    </div>
                </div>
                <div className="jm-recreate-row">
                    <label>分辨率</label>
                    <div className="jm-recreate-row" role="group" aria-label="分辨率">
                        <button type="button" className="jm-recreate-chip" disabled={busy || pending}
                            aria-pressed={!resolution} onClick={() => setResolution('')}>默认（{spec.defaultResolution.toUpperCase()}）</button>
                        {spec.resolutions.map(res => (
                            <button key={res} type="button" className="jm-recreate-chip" disabled={busy || pending}
                                aria-pressed={resolution === res} onClick={() => setResolution(res)}>{res.toUpperCase()}</button>
                        ))}
                    </div>
                </div>
                <div className="jm-recreate-row">
                    <label>参考图</label>
                    <span style={{ fontSize: 11, opacity: 0.7 }}>{refs.length} / {spec.maxImages} 张</span>
                </div>
                <div className="jm-recreate-refs">
                    {refs.map(ref => (
                        <div key={ref.id} className="jm-recreate-thumb" title={ref.label}>
                            <img src={ref.url} alt={ref.label} />
                            <button type="button" disabled={busy || pending} aria-label="移除参考图"
                                onClick={() => setRefs(prev => prev.filter(r => r.id !== ref.id))}>×</button>
                        </div>
                    ))}
                    <button type="button" className="jm-recreate-add" disabled={busy || pending || refs.length >= spec.maxImages}
                        onClick={() => fileRef.current?.click()}><Plus size={12} />本地图片</button>
                    {candidates.length > 0 && (
                        <button type="button" className="jm-recreate-add" disabled={busy || pending}
                            onClick={() => setShowPicker(v => !v)}>画布图片</button>
                    )}
                    <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={handleUpload} />
                </div>
                {showPicker && candidates.length > 0 && (
                    <div className="jm-recreate-candidates">
                        {candidates.map(cand => (
                            <button key={cand.id} type="button" className="jm-recreate-cand"
                                aria-pressed={refs.some(r => r.id === cand.id)}
                                onClick={() => toggleCandidate(cand)}>
                                <img src={cand.url} alt={cand.label} /><span>{cand.label}</span>
                            </button>
                        ))}
                    </div>
                )}
                <input className="jm-recreate-input" type="text" placeholder="可选提示词（如：将商品替换为参考图中的瓶子）"
                    value={prompt} disabled={busy || pending} onChange={e => setPrompt(e.target.value)} />
                {status && <p className="jm-recreate-status" role={error || job?.error ? 'alert' : 'status'}>{status}</p>}
                <div className="jm-recreate-actions">
                    <button type="button" className="jm-recreate-confirm"
                        disabled={busy || !setNodes || (!pending && job?.phase !== 'succeeded' && !refs.length)}
                        onClick={() => void run(job?.phase === 'confirmation')}>
                        {busy && <Loader2 size={14} className="animate-spin" />}
                        {job?.phase === 'submitted' ? '查询进度' : job?.phase === 'confirmation' ? '确认积分并复刻' : job?.phase === 'succeeded' ? '添加到画布' : '开始复刻'}
                    </button>
                </div>
            </div>
        </div>
    );
}

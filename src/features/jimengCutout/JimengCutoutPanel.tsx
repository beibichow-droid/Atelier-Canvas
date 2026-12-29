import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { CanvasNode, Connection } from '../../types';
import type { GenerationDocumentSession } from '../../app/generation/generationDocumentSession';
import { captureRefreshCanvasWrites } from '../../app/generation/generationDocumentCanvasWrites';
import { requestJimengCanvasAccount } from '../../utils/jimengCanvasAccount';
import { mediaUrl } from '../jimengWorkbench/jimengWorkbench';
import { continueCutout, cutoutSourceData, prepareCutout, readCutoutJob, saveCutoutJob, withCutoutLock, type CutoutJob } from './jimengCutout';
import JimengMaskEditor from './JimengMaskEditor';
import './jimengCutout.css';

export default function JimengCutoutPanel({ sourceNode, displayUrl, generateId, setNodes, setConnections, documentSession, onClose, isDark = true }: {
    sourceNode: CanvasNode; displayUrl?: string; generateId: () => string;
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>; setConnections?: Dispatch<SetStateAction<Connection[]>>;
    documentSession?: GenerationDocumentSession; onClose: () => void; isDark?: boolean;
}) {
    const identity = String(sourceNode.settings?._contentAssetId || sourceNode.settings?._assetId || displayUrl || sourceNode.content || '');
    let hash = 2166136261;
    for (let i = 0; i < identity.length; i++) hash = Math.imul(hash ^ identity.charCodeAt(i), 16777619);
    const taskKey = `${documentSession?.current().projectId || ''}:${sourceNode.id}:${hash >>> 0}`;
    const scope = useRef(taskKey); scope.current = taskKey;
    const [job, setJob] = useState(() => readCutoutJob(taskKey));
    const [sourceUrl, setSourceUrl] = useState(''), [subjectUrl, setSubjectUrl] = useState('');
    const [busy, setBusy] = useState(false), [error, setError] = useState('');
    const [subjectAttempt, setSubjectAttempt] = useState(0);
    const busyRef = useRef(false), mounted = useRef(true);
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
    useEffect(() => {
        let active = true;
        setSourceUrl(''); setSubjectUrl(''); setError(''); setJob(readCutoutJob(taskKey));
        void cutoutSourceData(sourceNode, displayUrl).then(url => { if (active) setSourceUrl(url); }).catch(e => { if (active) setError(e.message); });
        return () => { active = false; };
    }, [taskKey]);
    useEffect(() => {
        if (job?.phase !== 'succeeded' || !job.urls?.[0]) return;
        let active = true, url = '';
        void (async () => {
            try {
                const { getBlobFromUrl } = await import('../../hooks/useGeneration/helpers');
                const blob = await getBlobFromUrl(mediaUrl(job.urls![0]), { compressForApi: false });
                if (!active) return;
                url = URL.createObjectURL(blob); setSubjectUrl(url);
            } catch (e) { if (active) setError(e instanceof Error ? e.message : String(e)); }
        })();
        return () => { active = false; if (url) URL.revokeObjectURL(url); };
    }, [job?.urls?.[0], taskKey, subjectAttempt]);
    const save = (next: CutoutJob) => {
        saveCutoutJob(taskKey, next);
        if (mounted.current && scope.current === taskKey) setJob(next);
    };
    const publish = async (blob: Blob) => {
        if (!setNodes) throw new Error('当前画布无法添加抠图节点');
        const writes = captureRefreshCanvasWrites(setNodes, documentSession);
        const { persistExtractedFrameForInputImage } = await import('../../utils/videoFrameExtract');
        const persisted = await persistExtractedFrameForInputImage(blob, 'jimeng-cutout', { sourceNodeId: sourceNode.id });
        if (!writes.isCurrent() || !mounted.current || scope.current !== taskKey) throw new Error('画布已切换，未向其他画布添加结果');
        const id = generateId();
        const result: CanvasNode = { id, type: 'input-image', nodeName: `${sourceNode.nodeName?.trim() || '图片'}_抠图`,
            x: sourceNode.x + sourceNode.width + 24, y: sourceNode.y, width: sourceNode.width, height: sourceNode.height,
            content: persisted.content, prompt: '', settings: { ...persisted.settings, mediaType: 'image', source: 'jimeng_cutout' } };
        writes.setNodes(previous => previous.some(node => node.id === sourceNode.id) ? [...previous, result] : previous);
        const edge = { id: `jimeng-cutout-${id}`, from: sourceNode.id, to: id };
        setConnections?.(previous => writes.isCurrent() ? [...previous, edge] : previous);
        onClose();
    };
    const run = async (approve = false) => {
        if (!setNodes || !sourceUrl || busyRef.current) return;
        busyRef.current = true; setBusy(true); setError('');
        const writes = captureRefreshCanvasWrites(setNodes, documentSession);
        const assertCurrent = () => {
            if (!writes.isCurrent() || !mounted.current || scope.current !== taskKey) throw new Error('图片编辑已关闭或画布已切换，请重新打开面板继续查询');
        };
        try {
            await withCutoutLock(taskKey, async () => {
                const saved = readCutoutJob(taskKey);
                if (saved?.phase === 'confirmation' && approve) {
                    const { ask } = await import('@tauri-apps/plugin-dialog');
                    if (!await ask(`即梦官方 CLI 抠图最多消耗 ${saved.ceiling} 积分，是否继续？`, { title: '即梦抠图积分确认', kind: 'info', okLabel: '确认抠图', cancelLabel: '取消' })) return;
                }
                assertCurrent();
                let next: CutoutJob;
                if (!saved || saved.phase === 'failed') next = await prepareCutout(sourceNode, sourceUrl, save, assertCurrent);
                else if (saved.phase === 'succeeded') { next = saved; setSubjectAttempt(n => n + 1); }
                else next = await continueCutout(saved, save, assertCurrent, approve);
                if (next.phase === 'succeeded') void requestJimengCanvasAccount('status').catch(() => {});
            });
        } catch (e) {
            if (scope.current === taskKey) { setJob(readCutoutJob(taskKey)); setError(e instanceof Error ? e.message : String(e)); }
        } finally { busyRef.current = false; setBusy(false); }
    };
    useEffect(() => {
        if (job?.phase !== 'submitted') return;
        const timer = window.setInterval(() => { if (!busyRef.current) void run(); }, 10000);
        return () => window.clearInterval(timer);
    }, [job, sourceUrl, taskKey]);
    const recognizeLabel = job?.importing ? '查询导入结果' : job?.phase === 'confirmation' ? `确认抠图 · 最多 ${job.ceiling} 积分`
        : job?.phase === 'submitted' ? '查询识别进度' : '自动识别主体';
    if (!sourceUrl) return <div className="jm-mask-loading" role="status">{error || '正在读取原图…'}<button onClick={onClose}>关闭</button></div>;
    return <JimengMaskEditor key={taskKey} sourceUrl={sourceUrl} subjectUrl={subjectUrl} busy={busy}
        status={busy ? '即梦正在处理…' : job?.phase === 'submitted' ? '即梦正在识别主体，可关闭面板后恢复查询。' : ''}
        error={error || job?.error || ''} recognizeLabel={recognizeLabel} onRecognize={() => void run(job?.phase === 'confirmation')}
        onGenerate={publish} onClose={onClose} isDark={isDark} />;
}

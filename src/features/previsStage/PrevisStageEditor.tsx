import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronUp, Loader2, X } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import { Viewport3D, type Viewport3DHandle } from '../director3d/components/Viewport3D';
import { AxisGizmo } from '../director3d/components/ViewportChrome';
import { useDirector3DStore } from '../director3d/useDirector3DStore';
import { exportDirector3DPersistedState, type Director3DPersistedState } from '../director3d/director3dPersistence';
import { defaultPrevisScene } from './previsAgentProtocol';
import type { AspectRatio, CameraKeyframe, CameraObject, CameraPathDraft, DirectorSceneSettings, ObjectPathDraft, SceneObject, TransformSpace, Vec3 } from '../director3d/types';
import { advanceDraft, applyObjectPathGesture, applyPathGesture, canAdvance, canConfirmObjectPath, draftHint, initialObjectDraft, objectDraftHint, controlPointsFrom } from '../director3d/pathDrawing';
import { bakeObjectPathKeyframes, bakePathKeyframes, replaceCameraKeysInRange, replaceObjectKeysInRange } from '../director3d/cameraMovePresets';
import { PrevisStageHeader, type PrevisPopover } from './components/PrevisStageHeader';
import { PrevisOutlinerPanel } from './components/PrevisOutlinerPanel';
import { PrevisLightPanel } from './components/PrevisLightPanel';
import { PrevisCameraMonitor } from './components/PrevisCameraMonitor';
import { PrevisTimeline, PREVIS_TIMELINE_HEIGHT } from './components/PrevisTimeline';
import { PrevisChatPanel } from './components/PrevisChatPanel';
import { PrevisTransformToolbar } from './components/PrevisTransformToolbar';
import { PrevisPropertyPanel } from './components/PrevisPropertyPanel';
import { usePrevisPlayback } from './usePrevisPlayback';
import { applyShotEdge, buildShotSegments, segmentAtFrame, thumbnailFrames, timelineOf, totalFramesOf, type PrevisShotSegment } from './previsTimelineModel';
import { requestPrevisAgentTurn, type PrevisAgentProgress } from './previsAgentRequest';
import { toPrevisStageDocument, type PrevisChatEntry, type PrevisStageDocument } from './previsStagePersistence';
import { composeContactSheet, downscaleDataUrl, encodeFramesToVideo, nextPaint } from './previsCapture';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import './previsStage.css';

const HEADER_BOTTOM = 12 + 38 + 8;
const MAX_THUMBNAILS = 32;
const MAX_CHECK_SHOTS = 6;
/** 预演里平时不画运动轨迹，只在“编辑路径”时显示正在编辑的那一条。 */
const NO_PATHS: string[] = [];

const aspectNumber = (ratio: AspectRatio) => {
    if (ratio === 'auto') return 16 / 9;
    const [w, h] = ratio.split(':').map(Number);
    return w / Math.max(0.01, h);
};
const makeId = () => `msg-${crypto.randomUUID()}`;

interface Props {
    isOpen: boolean;
    title: string;
    initialDocument: PrevisStageDocument | null;
    apiConfigs: ApiConfig[];
    chatModel: string;
    globalApiKey: string;
    onClose: () => void;
    onRename?: (title: string) => void;
    onDocumentChange?: (document: PrevisStageDocument) => void;
    onSendImageToCanvas?: (dataUrl: string, name: string) => void | Promise<unknown>;
    onSendMediaToCanvas?: (url: string, kind: 'image' | 'video', name: string) => void | Promise<void>;
}

/** 预演片场：导演台场景模型 + 对话编排 + 镜头组合时间线，作为画布节点的全屏编辑器。 */
export function PrevisStageEditor({ isOpen, title, initialDocument, apiConfigs, chatModel, globalApiKey, onClose, onRename, onDocumentChange, onSendImageToCanvas, onSendMediaToCanvas }: Props) {
    useUiLanguage();
    const initialScene = useMemo(() => initialDocument?.scene ?? defaultPrevisScene(), []);
    const { state, actions } = useDirector3DStore(initialScene);
    const stateRef = useRef(state);
    stateRef.current = state;
    const viewportRef = useRef<Viewport3DHandle>(null);
    const pipCanvasRef = useRef<HTMLCanvasElement>(null);
    const panelCanvasRef = useRef<HTMLCanvasElement>(null);
    const [transformSpace, setTransformSpace] = useState<TransformSpace>('world');
    const [pathDraft, setPathDraft] = useState<CameraPathDraft | null>(null);
    const [objectPathDraft, setObjectPathDraft] = useState<ObjectPathDraft | null>(null);
    /** 物体路径写回的帧范围：沿用已有轨迹的首尾关键帧；没有轨迹时从播放头写到片尾。 */
    const objectPathRangeRef = useRef<{ start: number; end: number } | null>(null);
    /** 用户手动关掉属性面板的物体；换选中物体后重新显示。 */
    const [panelDismissedId, setPanelDismissedId] = useState<string | null>(null);
    const [viewportReady, setViewportReady] = useState(false);
    const [modelsReady, setModelsReady] = useState(false);
    const [popover, setPopover] = useState<PrevisPopover>(null);
    const [chatOpen, setChatOpen] = useState(true);
    const [timelineOpen, setTimelineOpen] = useState(true);
    const [chat, setChat] = useState<PrevisChatEntry[]>(() => initialDocument?.chat ?? []);
    const [busy, setBusy] = useState(false);
    const [progress, setProgress] = useState<PrevisAgentProgress | null>(null);
    const [exporting, setExporting] = useState(false);
    const [saving, setSaving] = useState(false);
    const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
    const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
    const [previewUrl, setPreviewUrl] = useState(initialDocument?.previewUrl);
    const [selectedKeyframeId, setSelectedKeyframeId] = useState<string | null>(null);
    const [pipSize, setPipSize] = useState({ w: 312, h: 176 });
    const pxPerFrameRef = useRef(1);
    const controllerRef = useRef<AbortController | null>(null);
    const undoScenesRef = useRef(new Map<string, Director3DPersistedState>());
    const capturingRef = useRef(false);

    const timeline = timelineOf(state);
    const totalFrames = totalFramesOf(timeline);
    const fps = timeline.fps || 24;
    // 只有机位的入出点、顺序、显隐变了才重算镜头段；播放头写回机位位置不应让缩略图重拍。
    const segmentSignature = state.objects.filter(o => o.kind === 'camera')
        .map(o => `${o.id}:${o.name}:${o.inFrame ?? ''}:${o.outFrame ?? ''}:${o.visible === false ? 0 : 1}:${JSON.stringify(o.clips ?? null)}`).join('|');
    const segments = useMemo(() => buildShotSegments(stateRef.current.objects, totalFrames), [segmentSignature, totalFrames]);
    const writeBack = useCallback((id: string, patch: Partial<SceneObject>) => actions.updateObject(id, patch, true), [actions.updateObject]);
    const playback = usePrevisPlayback({ viewportRef, stateRef, timeline, totalFrames, writeBack });
    const { frame, playing, setFrame, togglePlay, applyFrame, setPlaying } = playback;
    // 播放时主视口直接进入镜头画面，暂停后回到播放前的视角。
    const viewBeforePlayRef = useRef<typeof state.viewMode | null>(null);
    useEffect(() => {
        if (playing) {
            if (viewBeforePlayRef.current === null) viewBeforePlayRef.current = stateRef.current.viewMode;
            if (stateRef.current.viewMode !== 'camera') actions.setViewMode('camera');
            return;
        }
        const previous = viewBeforePlayRef.current;
        viewBeforePlayRef.current = null;
        if (previous && previous !== stateRef.current.viewMode) actions.setViewMode(previous);
    }, [playing, actions.setViewMode]);
    const activeSegment = segmentAtFrame(segments, frame);
    const activeCamera = activeSegment ? state.objects.find(o => o.id === activeSegment.cameraId) ?? null : null;
    const selectedObject = state.selectedId ? state.objects.find(o => o.id === state.selectedId) ?? null : null;
    const pathEditing = Boolean(pathDraft || objectPathDraft);
    const panelObject = !playing && !popover && !pathEditing && selectedObject && selectedObject.kind !== 'crowd' && panelDismissedId !== selectedObject.id ? selectedObject : null;
    // 属性面板打开机位时，监视器跟着看这个机位；否则看时间线当前镜头。
    const monitorCamera = panelObject?.kind === 'camera' ? panelObject : activeCamera;
    const aspect = aspectNumber(state.aspectRatio);

    const flash = useCallback((text: string, kind: 'info' | 'error' = 'info') => setNotice({ kind, text }), []);
    useEffect(() => {
        if (!notice) return;
        const timer = window.setTimeout(() => setNotice(null), notice.kind === 'error' ? 6000 : 3000);
        return () => window.clearTimeout(timer);
    }, [notice]);

    useEffect(() => {
        if (!isOpen) return;
        let inner = 0;
        const outer = requestAnimationFrame(() => { inner = requestAnimationFrame(() => setViewportReady(true)); });
        const fallback = window.setTimeout(() => setModelsReady(true), 3500);
        const overflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => { cancelAnimationFrame(outer); cancelAnimationFrame(inner); window.clearTimeout(fallback); document.body.style.overflow = overflow; controllerRef.current?.abort(); };
    }, [isOpen]);

    // 场景、对话或封面变化后 400ms 回写节点。
    const documentRef = useRef<PrevisStageDocument | null>(null);
    useEffect(() => {
        documentRef.current = toPrevisStageDocument(exportDirector3DPersistedState(state), chat, previewUrl);
        if (!onDocumentChange) return;
        setSaving(true);
        const timer = window.setTimeout(() => { onDocumentChange(documentRef.current!); setSaving(false); }, 400);
        return () => window.clearTimeout(timer);
    }, [state, chat, previewUrl, onDocumentChange]);
    const close = useCallback(() => {
        controllerRef.current?.abort();
        if (documentRef.current) onDocumentChange?.(documentRef.current);
        onClose();
    }, [onClose, onDocumentChange]);

    // 路径确认：机位写进它所在镜头段的范围，物体从播放头写到片尾。
    const lastFrame = Math.max(1, totalFrames - 1);
    const cameraRange = (cameraId: string) => {
        const segment = segments.find(s => s.cameraId === cameraId && frame >= s.startFrame && frame < s.endFrame) ?? segments.find(s => s.cameraId === cameraId);
        return segment ? { start: segment.startFrame, end: Math.max(segment.startFrame + 1, segment.endFrame - 1) } : { start: 0, end: lastFrame };
    };
    const startPath = () => {
        const object = selectedObject;
        if (!object || object.locked) return;
        setPlaying(false);
        if (stateRef.current.viewMode !== 'director') actions.setViewMode('director');
        const current = timelineOf(stateRef.current);
        if (object.kind === 'camera') {
            // 已有运镜就把它的轨迹抽成控制点，拖点修改；没有运镜时从机位当前位置开始画。
            setObjectPathDraft(null);
            const range = cameraRange(object.id);
            const keys = (current.keyframes ?? []).filter(k => k.cameraId === object.id && k.frame >= range.start && k.frame <= range.end).sort((a, b) => a.frame - b.frame);
            const cameraPoints = keys.length >= 2 ? controlPointsFrom(keys.map(k => k.position)) : [[...object.position] as Vec3];
            const targetPoints = keys.length >= 2 ? controlPointsFrom(keys.map(k => k.lookAt), 4) : [[...object.lookAt] as Vec3];
            setPathDraft({ mode: 'fixed_target', step: 'draw_camera', targetPoints, cameraPoints, hoverPoint: null });
        } else if (object.kind !== 'crowd') {
            setPathDraft(null);
            const keys = (current.objectKeyframes ?? []).filter(k => k.objectId === object.id && (!k.channels || k.channels.includes('position'))).sort((a, b) => a.frame - b.frame);
            const points = keys.length >= 2 ? controlPointsFrom(keys.map(k => k.position)) : [];
            objectPathRangeRef.current = points.length >= 2 ? { start: keys[0].frame, end: keys[keys.length - 1].frame } : null;
            setObjectPathDraft({ ...initialObjectDraft(object.id), points: points.length >= 2 ? points : [[object.position[0], 0.05, object.position[2]]] });
        }
    };
    const cancelPath = () => { setPathDraft(null); setObjectPathDraft(null); };
    const confirmPath = () => {
        const snap = stateRef.current;
        const current = timelineOf(snap);
        if (pathDraft) {
            const camera = snap.objects.find((o): o is CameraObject => o.kind === 'camera' && o.id === snap.selectedId);
            if (!camera || pathDraft.cameraPoints.length < 2) return;
            const range = cameraRange(camera.id);
            const keys = bakePathKeyframes({ cameraId: camera.id, fov: camera.fov, startFrame: range.start, endFrame: range.end,
                cameraPoints: pathDraft.cameraPoints, targetPoints: pathDraft.targetPoints, fallbackPosition: camera.position, fallbackLookAt: camera.lookAt });
            actions.setTimeline({ keyframes: replaceCameraKeysInRange(current.keyframes ?? [], camera.id, range.start, range.end, keys) });
            setPathDraft(null);
            flash(tUi('已写入运镜路径'));
            return;
        }
        if (objectPathDraft && canConfirmObjectPath(objectPathDraft)) {
            const object = snap.objects.find(o => o.id === objectPathDraft.objectId);
            if (!object) return;
            const kept = objectPathRangeRef.current;
            const start = kept ? kept.start : frame < lastFrame - fps ? Math.round(frame) : 0;
            const end = kept ? Math.max(kept.start + 1, kept.end) : lastFrame;
            const scale = 'scale' in object && object.scale ? object.scale as Vec3 : [1, 1, 1] as Vec3;
            const keys = bakeObjectPathKeyframes({ objectId: object.id, points: objectPathDraft.points, rotation: object.rotation, scale, startFrame: start, endFrame: end });
            actions.setTimeline({ objectKeyframes: replaceObjectKeysInRange(current.objectKeyframes ?? [], object.id, start, end, keys) });
            setObjectPathDraft(null);
            flash(tUi('已写入移动路径'));
        }
    };
    const confirmPathRef = useRef(confirmPath);
    confirmPathRef.current = confirmPath;
    useEffect(() => { if (playing) cancelPath(); }, [playing]);
    useEffect(() => {
        if (pathDraft && selectedObject?.kind !== 'camera') setPathDraft(null);
        if (objectPathDraft && selectedObject?.id !== objectPathDraft.objectId) setObjectPathDraft(null);
    }, [selectedObject?.id]);

    /** 渲染指定帧的时间线镜头；返回 PNG data URL */
    const captureAt = useCallback((value: number) => {
        const sampled = applyFrame(value, false);
        const url = sampled?.pose ? viewportRef.current?.captureCamera(sampled.cameraId, stateRef.current.aspectRatio, sampled.pose) ?? null : null;
        // 同步复原到当前帧，主视口在两次截帧之间不会露出别的帧的机位和物体位置。
        applyFrame(playback.frameRef.current, false);
        return url;
    }, [applyFrame, playback.frameRef]);
    const restoreFrame = useCallback(() => applyFrame(playback.frameRef.current), [applyFrame, playback.frameRef]);

    // 镜头组合缩略图：每次提交（撤销栈变化）后重拍，播放与导出时不拍。
    const contentVersion = useMemo(() => ({}), [state.past, state.future, viewportReady, modelsReady]);
    const playingNowRef = useRef(playing);
    playingNowRef.current = playing;
    useEffect(() => {
        if (!viewportReady || !modelsReady || playingNowRef.current) return;
        let cancelled = false;
        const timer = window.setTimeout(async () => {
            if (capturingRef.current) return;
            capturingRef.current = true;
            try {
                const next: Record<string, string> = {};
                let budget = MAX_THUMBNAILS;
                for (const segment of segments) {
                    const frames = thumbnailFrames(segment, (segment.endFrame - segment.startFrame) * pxPerFrameRef.current, 96).slice(0, Math.max(1, budget));
                    for (const [i, f] of frames.entries()) {
                        if (cancelled || budget <= 0) break;
                        const url = captureAt(f);
                        if (url) next[`${segment.key}@${i}`] = await downscaleDataUrl(url, 192, 0.7);
                        budget -= 1;
                    }
                    await nextPaint();
                }
                if (cancelled) return;
                const coverFrame = segments[0] ? Math.round((segments[0].startFrame + segments[0].endFrame) / 2) : 0;
                const cover = captureAt(coverFrame);
                if (cover) setPreviewUrl(await downscaleDataUrl(cover, 480, 0.72));
                if (!cancelled) setThumbnails(next);
            } finally {
                capturingRef.current = false;
                restoreFrame();
            }
        }, 700);
        return () => { cancelled = true; window.clearTimeout(timer); };
    }, [contentVersion, segments]);

    const sendTurn = async (prompt: string, config: ApiConfig, platformGroup: string) => {
        if (controllerRef.current) return;
        const controller = new AbortController();
        controllerRef.current = controller;
        setPlaying(false);
        const history = chat.filter(entry => !entry.error).map(entry => ({ role: entry.role, content: entry.content }));
        setChat(previous => [...previous, { id: makeId(), role: 'user', content: prompt }]);
        setBusy(true);
        setProgress({ stage: 'connecting' });
        const before = exportDirector3DPersistedState(stateRef.current);
        try {
            const result = await requestPrevisAgentTurn({ config, globalApiKey, platformGroup, history, prompt, scene: before, signal: controller.signal,
                onProgress: next => setProgress(previous => ({ ...previous, ...next })) });
            if (controller.signal.aborted) return;
            const changed = result.applied.ops + result.applied.motions + result.applied.shots > 0;
            const id = makeId();
            if (changed) {
                undoScenesRef.current.set(id, before);
                actions.replaceScene({ ...result.scene, viewMode: stateRef.current.viewMode, selectedId: result.createdIds[0] ?? result.scene.selectedId });
            }
            const meta = changed ? [
                result.applied.ops ? tUi('{0} 个场景操作', result.applied.ops) : '',
                result.applied.motions ? tUi('{0} 段动作', result.applied.motions) : '',
                result.applied.shots ? tUi('{0} 个镜头', result.applied.shots) : '',
                result.substitutions.length ? tUi('已自动替换道具：{0}', result.substitutions.slice(0, 4).join('、')) : '',
            ].filter(Boolean).join(' · ') : undefined;
            setChat(previous => [...previous.map(entry => ({ ...entry, undoable: false })),
                { id, role: 'assistant', content: result.reply || tUi('已更新场景'), meta, undoable: changed }]);
            if (changed) setFrame(0);
        } catch (error) {
            if (controller.signal.aborted) return;
            const message = error instanceof Error ? error.message : String(error);
            setChat(previous => [...previous, { id: makeId(), role: 'assistant', content: tUi('这一步没有写入场景：{0}', message), error: true }]);
        } finally {
            if (controllerRef.current === controller) { controllerRef.current = null; setBusy(false); setProgress(null); }
        }
    };
    const stopTurn = () => {
        controllerRef.current?.abort();
        controllerRef.current = null;
        setBusy(false);
        setProgress(null);
        setChat(previous => [...previous, { id: makeId(), role: 'assistant', content: tUi('已停止，场景未改动。') }]);
    };
    const undoEntry = (id: string) => {
        const before = undoScenesRef.current.get(id);
        if (!before) return;
        undoScenesRef.current.delete(id);
        actions.replaceScene(before);
        setChat(previous => previous.map(entry => entry.id === id ? { ...entry, undoable: false, meta: [entry.meta, tUi('已撤回')].filter(Boolean).join(' · ') } : entry));
    };
    const checkShots = async () => {
        if (capturingRef.current || !segments.length) return;
        capturingRef.current = true;
        setPlaying(false);
        try {
            const picks = segments.slice(0, MAX_CHECK_SHOTS);
            const urls: string[] = [];
            for (const segment of picks) {
                const url = captureAt(Math.round((segment.startFrame + segment.endFrame) / 2));
                if (url) urls.push(await downscaleDataUrl(url, 480, 0.8));
                await nextPaint();
            }
            const sheet = await composeContactSheet(urls);
            const names = picks.map(s => `${String(s.index + 1).padStart(2, '0')} ${s.name}`).join('、');
            setChat(previous => [...previous, { id: makeId(), role: 'assistant', content: tUi('各镜头中段画面：{0}', names), imageUrl: sheet ?? undefined,
                meta: segments.length > MAX_CHECK_SHOTS ? tUi('只抽查了前 {0} 个镜头', MAX_CHECK_SHOTS) : undefined }]);
        } finally {
            capturingRef.current = false;
            restoreFrame();
        }
    };

    const exportToCanvas = async (kind: 'frame' | 'shots' | 'video') => {
        if (exporting || capturingRef.current) return;
        setExporting(true);
        capturingRef.current = true;
        setPlaying(false);
        try {
            if (kind === 'frame') {
                const url = captureAt(frame);
                if (!url) throw new Error(tUi('当前没有可拍摄的机位'));
                await onSendImageToCanvas?.(url, `${title}·${activeSegment?.name ?? ''}`);
                flash(tUi('已输出当前画面到画布'));
            } else if (kind === 'shots') {
                for (const segment of segments) {
                    const url = captureAt(segment.startFrame);
                    if (url) await onSendImageToCanvas?.(url, `${title}·${String(segment.index + 1).padStart(2, '0')} ${segment.name}`);
                    await nextPaint();
                }
                flash(tUi('已输出 {0} 个镜头首帧到画布', segments.length));
            } else {
                if (!onSendMediaToCanvas) throw new Error(tUi('当前画布不支持接收视频'));
                const frames: string[] = [];
                for (let f = 0; f < totalFrames; f += 1) {
                    const url = captureAt(f);
                    if (url) frames.push(await downscaleDataUrl(url, 1280, 0.86));
                    if (f % 12 === 0) setNotice({ kind: 'info', text: tUi('正在渲染预演视频 {0}/{1} 帧', f + 1, totalFrames) });
                    await nextPaint();
                }
                const video = await encodeFramesToVideo(frames, fps);
                if (!video) throw new Error(tUi('当前环境不支持视频编码'));
                const url = URL.createObjectURL(video.blob);
                try { await onSendMediaToCanvas(url, 'video', `${title}.${video.extension}`); }
                finally { window.setTimeout(() => URL.revokeObjectURL(url), 30_000); }
                flash(tUi('已输出预演视频到画布'));
            }
        } catch (error) {
            flash(error instanceof Error ? error.message : tUi('输出到画布失败'), 'error');
        } finally {
            capturingRef.current = false;
            setExporting(false);
            restoreFrame();
        }
    };

    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (target?.matches('input, textarea, select, [contenteditable="true"]')) return;
            const mod = event.ctrlKey || event.metaKey;
            if (event.key === 'Escape') { if (pathDraft || objectPathDraft) cancelPath(); else if (popover) setPopover(null); else if (stateRef.current.tool !== 'select') actions.setTool('select'); return; }
            if (event.key === 'Enter' && (pathDraft || objectPathDraft)) { event.preventDefault(); confirmPathRef.current(); return; }
            if (!mod && !event.altKey && (event.key === 'm' || event.key === 'M')) { actions.setTool(stateRef.current.tool === 'move' ? 'select' : 'move'); return; }
            if (!mod && !event.altKey && (event.key === 'r' || event.key === 'R')) { actions.setTool(stateRef.current.tool === 'rotate' ? 'select' : 'rotate'); return; }
            if (event.code === 'Space') { event.preventDefault(); togglePlay(); return; }
            if (mod && event.key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) actions.redo(); else actions.undo(); return; }
            if ((event.key === 'Delete' || event.key === 'Backspace') && stateRef.current.selectedId) { event.preventDefault(); actions.deleteObject(stateRef.current.selectedId); return; }
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); setFrame(playback.frameRef.current + (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? fps : 1)); }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen, popover, togglePlay, setFrame, fps, pathDraft, objectPathDraft]);

    if (!isOpen) return null;
    const togglePopover = (next: Exclude<PrevisPopover, null>) => setPopover(current => current === next ? null : next);
    const timelineSpace = timelineOpen ? PREVIS_TIMELINE_HEIGHT + 12 : 12 + 40;
    const toolbarBottom = timelineSpace + 12;
    // 取景框避开顶部工具条和底部时间线 + 变换条，在中间可见区域居中。
    const frameInsets = { top: HEADER_BOTTOM, right: 16, bottom: toolbarBottom + 48, left: 16 };
    // 路径编辑：草稿上的每个点都可拖；机位草稿同时给出注视点。
    const pathHandles = pathDraft
        ? [...pathDraft.cameraPoints.map((point, i) => ({ key: `cam:${i}`, point })), ...pathDraft.targetPoints.map((point, i) => ({ key: `tgt:${i}`, point }))]
        : objectPathDraft ? objectPathDraft.points.map((point, i) => ({ key: `obj:${i}`, point })) : null;
    const onPathHandleDrag = (key: string, point: Vec3) => {
        const [kind, raw] = key.split(':');
        const index = Number(raw);
        const replace = (points: Vec3[]) => points.map((p, i) => i === index ? point : p);
        if (kind === 'obj') setObjectPathDraft(d => d ? { ...d, points: replace(d.points) } : d);
        else setPathDraft(d => d ? (kind === 'cam' ? { ...d, cameraPoints: replace(d.cameraPoints) } : { ...d, targetPoints: replace(d.targetPoints) }) : d);
    };
    const onPathFinish = () => {
        if (objectPathDraft && canConfirmObjectPath(objectPathDraft)) confirmPath();
        else if (pathDraft && pathDraft.cameraPoints.length >= 2) confirmPath();
    };
    const updateSettings = (patch: Partial<DirectorSceneSettings>) => actions.updateSettings(patch);
    const selectSegment = (segment: PrevisShotSegment) => { setFrame(segment.startFrame); actions.select(segment.cameraId); };
    const selectKeyframe = (keyframe: CameraKeyframe) => { setSelectedKeyframeId(keyframe.id); setFrame(keyframe.frame); };
    return (
        <div className="previs-stage" data-previs-stage onContextMenu={e => e.preventDefault()}>
            <div className="previs-stage-main">
                <div className="previs-stage-viewport">
                    {viewportReady ? (
                        <Viewport3D ref={viewportRef} clayMode objects={state.objects} selectedId={state.selectedId} settings={state.settings} viewMode={state.viewMode} tool={state.tool}
                            aspectRatio={state.aspectRatio} playing={playing} playheadFrame={frame} totalFrames={totalFrames} timelineCameraId={activeCamera?.id ?? null}
                            onSelect={id => { actions.select(id); setPanelDismissedId(null); }} onObjectTransform={(id, patch, transient) => actions.updateObject(id, patch, transient)}
                            onBlankClick={() => { if (pathEditing) return; actions.select(null); setPopover(current => current === 'shortcuts' ? null : current); }}
                            onStandingReady={() => setModelsReady(true)} livePreviewCameraId={monitorCamera?.id ?? null} pipPreviewCanvasRef={pipCanvasRef} panelPreviewCanvasRef={panelCanvasRef}
                            lockCameraToView={Boolean(state.settings.lockCameraToView)} cameraKeyframes={timeline.keyframes ?? []} objectKeyframes={timeline.objectKeyframes ?? []}
                            transformSpace={transformSpace} pathSubjectIds={NO_PATHS} pathHandles={pathHandles} onPathHandleDrag={onPathHandleDrag} pathDraft={pathDraft} objectPathDraft={objectPathDraft} onPathFinish={onPathFinish}
                            onPathGesture={gesture => setPathDraft(draft => draft ? applyPathGesture(draft, gesture) : draft)}
                            onObjectPathGesture={gesture => setObjectPathDraft(draft => draft ? applyObjectPathGesture(draft, gesture) : draft)}
                            frameInsets={frameInsets} previewSize={pipSize} />
                    ) : null}
                </div>
                {!modelsReady ? <div className="previs-loading"><span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Loader2 size={18} className="animate-spin" />{tUi('正在进入预演片场')}</span></div> : null}
                <PrevisStageHeader title={title} saving={saving} popover={popover} chatOpen={chatOpen} canUndo={state.past.length > 0} canRedo={state.future.length > 0}
                    onRename={name => onRename?.(name)} onBack={close} onTogglePopover={togglePopover} onToggleChat={() => setChatOpen(v => !v)}
                    onUndo={actions.undo} onRedo={actions.redo} />
                {popover === 'outliner' ? (
                    <PrevisOutlinerPanel title={title} objects={state.objects} selectedId={state.selectedId} fps={fps} top={HEADER_BOTTOM}
                        onSelect={id => actions.select(id)} onToggleVisible={actions.toggleObjectVisible} onToggleLocked={actions.toggleObjectLocked}
                        onDelete={actions.deleteObject} onFocus={id => viewportRef.current?.focusObject(id)}
                        onAdd={tab => tab === 'camera' ? actions.addCamera() : tab === 'character' ? actions.addCharacter() : actions.addGeometry('box')}
                        onClose={() => setPopover(null)} />
                ) : null}
                {popover === 'light' ? <PrevisLightPanel settings={state.settings} left={16} top={HEADER_BOTTOM} onChange={updateSettings} onClose={() => setPopover(null)} /> : null}
                {popover === 'shortcuts' ? (
                    <div className="previs-stage-panel" style={{ left: 16, top: HEADER_BOTTOM, width: 260 }} role="dialog" aria-label={tUi('快捷键')}>
                        <div className="previs-stage-panel-head"><div className="previs-stage-panel-title">{tUi('快捷键')}</div>
                            <button type="button" className="previs-icon-btn" onClick={() => setPopover(null)} aria-label={tUi('关闭')}><X size={16} strokeWidth={1.25} /></button></div>
                        <div className="previs-shortcuts">
                            {[['播放 / 暂停', 'Space'], ['逐帧 / 逐秒', '← → / Shift'], ['移动 / 旋转', 'M / R'], ['确认 / 取消路径', 'Enter / Esc'], ['撤销', 'Ctrl+Z'], ['重做', 'Ctrl+Shift+Z'], ['删除选中', 'Delete'], ['框住全部', 'Home']].map(([label, key]) =>
                                <div key={label}><span>{tUi(label)}</span><kbd>{key}</kbd></div>)}
                        </div>
                    </div>
                ) : null}
                <AxisGizmo activeAxis={state.viewMode === 'top' ? 'y' : null} getCamera={() => viewportRef.current?.getViewCamera() ?? null}
                    onAlign={axis => {
                        if (axis === 'y') { actions.setViewMode('top'); return; }
                        if (state.viewMode !== 'director') actions.setViewMode('director');
                        if (axis === 'perspective') viewportRef.current?.resetView(); else viewportRef.current?.alignViewAxis(axis);
                    }}
                    onReset={() => viewportRef.current?.resetView()} onFrameAll={() => viewportRef.current?.frameAll()} />
                {panelObject ? (
                    <PrevisPropertyPanel object={panelObject} objects={state.objects} top={HEADER_BOTTOM} aspect={aspect} previewRef={panelCanvasRef}
                        onUpdate={(id, patch, transient) => actions.updateObject(id, patch, transient)} onClose={() => setPanelDismissedId(panelObject.id)} />
                ) : null}
                {!playing && selectedObject && selectedObject.kind !== 'crowd' ? (
                    <PrevisTransformToolbar tool={state.tool} space={transformSpace} canScale={selectedObject.kind !== 'camera' && selectedObject.kind !== 'light'}
                        pathLabel={selectedObject.kind === 'camera' ? '编辑运镜路径' : '编辑路径'} pathEditing={pathEditing} bottom={toolbarBottom}
                        pathHint={pathDraft ? (pathDraft.cameraPoints.length >= 2 ? tUi('拖动黄点改机位路线、红点改注视点，点地面追加点 · 回车写入镜头关键帧') : tUi(draftHint(pathDraft))) : objectPathDraft ? (objectPathDraft.points.length >= 2 ? tUi('拖动圆点改移动路线，点地面追加点 · 回车写入关键帧') : tUi(objectDraftHint(objectPathDraft))) : undefined}
                        canConfirmPath={pathDraft ? pathDraft.cameraPoints.length >= 2 : objectPathDraft ? canConfirmObjectPath(objectPathDraft) : false}
                        canAdvancePath={pathDraft ? canAdvance(pathDraft) : false}
                        onAdvancePath={pathDraft && pathDraft.step !== 'draw_camera' && pathDraft.step !== 'review' ? () => setPathDraft(d => d && canAdvance(d) ? advanceDraft(d) : d) : undefined}
                        onTool={actions.setTool} onToggleSpace={() => setTransformSpace(s => s === 'world' ? 'local' : 'world')}
                        onStartPath={startPath} onConfirmPath={confirmPath} onCancelPath={cancelPath} />
                ) : null}
                <PrevisCameraMonitor canvasRef={pipCanvasRef} cameraName={monitorCamera?.name ?? null} aspect={aspect} bottom={timelineSpace} onResize={setPipSize} />
                {timelineOpen ? (
                    <PrevisTimeline timeline={timeline} totalFrames={totalFrames} frame={frame} playing={playing} segments={segments} thumbnails={thumbnails}
                        activeSegmentKey={activeSegment?.key ?? null} selectedKeyframeId={selectedKeyframeId} aspectRatio={state.aspectRatio}
                        cameraView={state.viewMode === 'camera'} exporting={exporting}
                        onFrame={setFrame} onTogglePlay={togglePlay} onRewind={() => setFrame(0)}
                        onToggleCameraView={() => actions.setViewMode(state.viewMode === 'camera' ? 'director' : 'camera')}
                        onAspectRatio={actions.setAspectRatio} onSelectSegment={selectSegment} onSelectKeyframe={selectKeyframe}
                        onMoveKeyframe={actions.moveCameraKeyframe}
                        onSplitShot={(segment, at) => actions.splitObjectAt(segment.cameraId, at, totalFrames)}
                        onResizeShot={(index, edge, at) => actions.replaceScene({ ...applyShotEdge(exportDirector3DPersistedState(stateRef.current), segments, index, edge, at), viewMode: stateRef.current.viewMode })}
                        onVisibleWidth={value => { pxPerFrameRef.current = value; }}
                        onExport={kind => void exportToCanvas(kind)} onClose={() => setTimelineOpen(false)} />
                ) : (
                    <button type="button" className="previs-timeline-chip previs-timeline-reopen" onClick={() => setTimelineOpen(true)}>
                        <ChevronUp size={14} strokeWidth={1} />{tUi('展开时间线')}
                    </button>
                )}
                {notice ? <div className="previs-toast" data-kind={notice.kind} role="status">{notice.text}</div> : null}
            </div>
            {chatOpen ? (
                <PrevisChatPanel apiConfigs={apiConfigs} chatModel={chatModel} globalApiKey={globalApiKey} messages={chat} busy={busy} progress={progress}
                    onSend={(prompt, config, group) => void sendTurn(prompt, config, group)} onStop={stopTurn} onUndoEntry={undoEntry}
                    onCheckShots={() => void checkShots()} onNewChat={() => { setChat([]); undoScenesRef.current.clear(); }} onClose={() => setChatOpen(false)} />
            ) : null}
        </div>
    );
}

export type { Vec3 };

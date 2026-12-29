import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, GripVertical, Loader2 } from 'lucide-react';
import { BottomToolbar } from './components/BottomToolbar';
import { DirectorHelpModal } from './components/DirectorHelpModal';
import { DirectorLeftSidebar } from './components/DirectorLeftSidebar';
import { DirectorWorkspaceHeader } from './components/DirectorWorkspaceHeader';
import { PropertiesPanel } from './components/PropertiesPanel';
import { PlanViewControls } from './components/PlanViewOverlay';
import { Viewport3D, type Viewport3DHandle } from './components/Viewport3D';
import { TimelineBar } from './components/TimelineBar';
import { SmartBuildPanel } from './components/SmartBuildPanel';
import type { ApiConfig } from '../../config/api.types';
import { AxisGizmo, type ViewAxis } from './components/ViewportChrome';
import { bakeCameraMoveKeyframes, bakeObjectPathKeyframes, bakePathKeyframes, replaceCameraKeysInRange, replaceObjectKeysInRange, resolveMoveRange } from './cameraMovePresets';
import { advanceDraft, applyObjectPathGesture, applyPathGesture, canAdvance, canConfirmObjectPath, draftHint, initialDraft, initialObjectDraft, objectDraftHint } from './pathDrawing';
import { exportDirector3DPersistedState } from './director3dPersistence';
import type { Director3DPersistedState } from './director3dPersistence';
import { useDirector3DStore } from './useDirector3DStore';
import { setDirectorAgentPort } from './directorAgentPort';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { hasMixamoBoneNames, inspectFbxHeader } from './fbxImport';
import type { CameraKeyframe, CameraKeyframeChannel, CameraMoveDirection, CameraMoveKind, CameraObject, CameraPathDraft, CameraPathMode, CharacterAnimationClip, CharacterAnimationPlaybackMode, CharacterPoseAdjust, CompositionGuide, DirectorTimeline, DirectorViewMode, ObjectKeyframe, ObjectKeyframeChannel, ObjectPathDraft, SceneObject, TransformSpace, Vec3, WorkspaceChrome } from './types';
import { collectKeyframeFrames, jumpKeyframeFrame } from './playheadJump';
import { lookAtFromRotation, sanitizeViewRollDeg } from './cameraAim';
import { isCameraChannelOn, isObjectChannelOn, sampleDirectedCamera, sampleObjectChannel, snapshotCameraKeyframe, snapshotObjectKeyframe, stripCameraChannel, stripObjectChannel } from './timelineChannels';
import { cameraAtFrame, layerInFrame, layerOutFrame } from './sceneVisibility';
import { DIRECTOR_CHARACTER_ANIMATIONS, getDirectorCharacterAnimation } from './characterAnimationLibrary';
import { clipContainsPlayhead, findCharacterAnimationClipAtPlayhead, sampleCharacterAnimation, splitCharacterAnimationClipAt } from './characterAnimationTimeline';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import './director3d.css';


interface Director3DWorkbenchProps {
    isOpen: boolean;
    initialSmartBuild?: boolean;
    apiConfigs?: ApiConfig[];
    chatModel?: string;
    globalApiKey?: string;
    onClose: () => void;
    initialScene?: Director3DPersistedState | null;
    onSceneChange?: (scene: Director3DPersistedState) => void;
    onSendScreenshotToCanvas?: (dataUrl: string, cameraName: string) => void | Promise<void>;
    onSendMediaToCanvas?: (url: string, kind: 'image' | 'video', name: string) => void | Promise<void>;
}

export const Director3DWorkbench: React.FC<Director3DWorkbenchProps> = ({ isOpen, onClose, initialScene, onSceneChange, onSendScreenshotToCanvas, onSendMediaToCanvas, initialSmartBuild = false, apiConfigs = [], chatModel = '', globalApiKey = '' }) => {
    useUiLanguage();
    const [smartBuildOpen, setSmartBuildOpen] = useState(initialSmartBuild);
    const viewportRef = useRef<Viewport3DHandle>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    const [frameHeight, setFrameHeight] = useState(() => {
        if (typeof document === 'undefined') return 0;
        const host = document.querySelector('.studio-canvas-host');
        return host instanceof HTMLElement ? host.clientHeight : window.innerHeight;
    });
    const { state, selectedObject, actions } = useDirector3DStore(initialScene);
    const updateObject = actions.updateObject;
    const [viewportReady, setViewportReady] = useState(false);
    const [standingModelsReady, setStandingModelsReady] = useState(false);
    const pipPreviewCanvasRef = useRef<HTMLCanvasElement>(null);
    const panelPreviewCanvasRef = useRef<HTMLCanvasElement>(null);
    const [frame, setFrame] = useState(0);
    const [playing, setPlaying] = useState(false);
    const frameRef = useRef(0);
    const playingRef = useRef(false);
    const viewModeBeforePlayRef = useRef<DirectorViewMode | null>(null);
    const [exporting, setExporting] = useState(false);
    const [helpOpen, setHelpOpen] = useState(false);
    const [timelineHeightUser, setTimelineHeightUser] = useState<number | null>(null);
    const [timelineCollapsed, setTimelineCollapsed] = useState(true);
    const [monitorSize, setMonitorSize] = useState({ w: 288, h: 202 });
    const [monitorDrag, setMonitorDrag] = useState({ x: 0, y: 0 });
    const [monitorCollapsed, setMonitorCollapsed] = useState(false);
    const monitorMenuRef = useRef<HTMLDetailsElement>(null);
    const [transformSpace] = useState<TransformSpace>('world');
    const [isolatedId, setIsolatedId] = useState<string | null>(null);
    const [hideChrome, setHideChrome] = useState(false);
    const [workspaceChrome, setWorkspaceChrome] = useState<WorkspaceChrome>('preview');
    const [splitPreview, setSplitPreview] = useState(false);
    const [splitRatio, setSplitRatio] = useState(0.58);
    const [splitCameraId, setSplitCameraId] = useState<string | null>(null);
    const [splitSize, setSplitSize] = useState({ w: 640, h: 360 });
    const [pathDraft, setPathDraft] = useState<CameraPathDraft | null>(null);
    const [objectPathDraft, setObjectPathDraft] = useState<ObjectPathDraft | null>(null);
    const [saveState, setSaveState] = useState<'saving' | 'saved'>('saved');
    const splitPaneRef = useRef<HTMLDivElement | null>(null);
    const splitRowRef = useRef<HTMLDivElement | null>(null);
    const pathDraftRef = useRef<CameraPathDraft | null>(null);
    pathDraftRef.current = pathDraft;
    const objectPathDraftRef = useRef<ObjectPathDraft | null>(null);
    objectPathDraftRef.current = objectPathDraft;
    const confirmCustomPathRef = useRef<() => void>(() => {});
    const confirmObjectPathRef = useRef<() => void>(() => {});
    const [characterControlOn, setCharacterControlOn] = useState(false);
    const [characterAnimationId, setCharacterAnimationId] = useState<string | null>(null);
    const [selectedAnimationClipId, setSelectedAnimationClipId] = useState<string | null>(null);
    const selectedAnimationClipIdRef = useRef<string | null>(null);
    selectedAnimationClipIdRef.current = selectedAnimationClipId;
    const characterControlOnRef = useRef(false);
    characterControlOnRef.current = characterControlOn;
    useEffect(() => {
        if (characterControlOn) document.body.dataset.director3dControl = '1';
        else delete document.body.dataset.director3dControl;
        return () => { delete document.body.dataset.director3dControl; };
    }, [characterControlOn]);
    useEffect(() => {
        if (!selectedAnimationClipId) return;
        const exists = (state.timeline?.characterAnimationClips ?? []).some((item) => item.id === selectedAnimationClipId);
        if (!exists) setSelectedAnimationClipId(null);
    }, [selectedAnimationClipId, state.timeline?.characterAnimationClips]);
    const monitorDragRef = useRef<{ startX: number; startY: number; baseX: number; baseY: number } | null>(null);
    const monitorResizeRef = useRef<{ startX: number; startY: number; w: number; h: number } | null>(null);
    const stateRef = useRef(state);
    const followPositionsRef = useRef(new Map<string, Vec3>());
    const keyClipboardRef = useRef<Array<{ kind: 'camera' | 'object'; keyframe: CameraKeyframe | ObjectKeyframe }>>([]);
    stateRef.current = state;

    const jumpPlayhead = (direction: -1 | 1) => {
        const snap = stateRef.current;
        const tl = snap.timeline ?? { fps: 24, durationSeconds: 15, loop: false, keyframes: [] };
        const next = jumpKeyframeFrame(collectKeyframeFrames(tl, snap.selectedId), Math.round(frameRef.current), direction);
        if (next == null) return;
        frameRef.current = next;
        setFrame(next);
    };

    useEffect(() => {
        if (!isOpen) { setViewportReady(false); setStandingModelsReady(false); return; }
        setStandingModelsReady(false);
        let cancelled = false;
        let outerFrame = 0;
        let innerFrame = 0;
        outerFrame = requestAnimationFrame(() => { innerFrame = requestAnimationFrame(() => !cancelled && setViewportReady(true)); });
        return () => { cancelled = true; cancelAnimationFrame(outerFrame); cancelAnimationFrame(innerFrame); };
    }, [isOpen]);

    /** 兜底：模型加载失败/过慢时 3.5s 后仍进入场景（退回胶囊占位），避免一直卡在加载 */
    useEffect(() => {
        if (!isOpen || standingModelsReady) return;
        const timer = window.setTimeout(() => setStandingModelsReady(true), 3500);
        return () => window.clearTimeout(timer);
    }, [isOpen, standingModelsReady]);

    useEffect(() => {
        if (!isOpen) return;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => { document.body.style.overflow = previousOverflow; };
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen) return;
        const el = rootRef.current;
        if (!el) return;
        const sync = () => setFrameHeight(el.clientHeight);
        sync();
        const observer = new ResizeObserver(sync);
        observer.observe(el);
        return () => observer.disconnect();
    }, [isOpen]);

    const closeRef = useRef<() => void>(() => {});
    useEffect(() => {
        if (!isOpen || !viewportReady || !standingModelsReady) return;
        const nextFrames = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        setDirectorAgentPort({
            getScene: () => exportDirector3DPersistedState(stateRef.current),
            replaceScene: (scene) => actions.replaceScene(scene),
            // Two frames let the viewport rebuild meshes for a scene the agent just replaced.
            captureCamera: async (cameraId, aspectRatio) => {
                await nextFrames();
                return viewportRef.current?.captureCamera(cameraId, aspectRatio) ?? null;
            },
            close: () => closeRef.current(),
        });
        return () => setDirectorAgentPort(null);
    }, [isOpen, viewportReady, standingModelsReady]);

    useEffect(() => {
        if (!isOpen || !onSceneChange) return;
        setSaveState('saving');
        const timer = window.setTimeout(() => {
            onSceneChange(exportDirector3DPersistedState(stateRef.current));
            setSaveState('saved');
        }, 400);
        return () => window.clearTimeout(timer);
    }, [isOpen, onSceneChange, state]);

    useEffect(() => {
        const tl = state.timeline;
        state.objects.forEach((object) => {
            if (object.kind !== 'camera') return;
            const followTarget = object.followTargetId ? state.objects.find((item) => item.id === object.followTargetId) : null;
            const followKey = `${object.id}:${object.followTargetId ?? ''}`;
            const lookTarget = object.lookAtMode === 'target' ? state.objects.find((item) => item.id === object.lookAtTargetId) : null;
            const lookKey = `${object.id}:look:${object.lookAtTargetId ?? ''}`;
            const camHasPosKeys = tl ? isCameraChannelOn(tl, object.id, 'position') : false;
            const targetHasPosKeys = followTarget && tl ? isObjectChannelOn(tl, followTarget.id, 'position') : false;
            if (!followTarget) {
                followPositionsRef.current.delete(followKey);
            } else if (camHasPosKeys || targetHasPosKeys) {
                followPositionsRef.current.set(followKey, [...followTarget.position]);
            } else {
                const previous = followPositionsRef.current.get(followKey);
                followPositionsRef.current.set(followKey, [...followTarget.position]);
                if (previous) {
                    const delta = followTarget.position.map((value, index) => value - previous[index]) as Vec3;
                    if (delta.some((value) => Math.abs(value) > 0.001)) {
                        updateObject(object.id, {
                            position: object.position.map((value, index) => value + delta[index]) as Vec3,
                            lookAt: object.lookAt.map((value, index) => value + delta[index]) as Vec3,
                        } as Partial<SceneObject>, true);
                    }
                }
            }
            if (!lookTarget || lookTarget.id === object.followTargetId) {
                followPositionsRef.current.delete(lookKey);
                return;
            }
            const lookHasKeys = tl ? isCameraChannelOn(tl, object.id, 'lookAt') : false;
            const lookTargetHasPosKeys = tl ? isObjectChannelOn(tl, lookTarget.id, 'position') : false;
            if (lookHasKeys || lookTargetHasPosKeys) {
                followPositionsRef.current.set(lookKey, [...lookTarget.position]);
                return;
            }
            const previousLook = followPositionsRef.current.get(lookKey);
            followPositionsRef.current.set(lookKey, [...lookTarget.position]);
            if (!previousLook) return;
            const lookDelta = lookTarget.position.map((value, index) => value - previousLook[index]) as Vec3;
            if (lookDelta.some((value) => Math.abs(value) > 0.001)) {
                updateObject(object.id, { lookAt: object.lookAt.map((value, index) => value + lookDelta[index]) as Vec3 } as Partial<SceneObject>, true);
            }
        });
    }, [state.objects, state.timeline, updateObject]);

    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (target?.matches('input, textarea, select, [contenteditable="true"]')) return;
            if (characterControlOnRef.current && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
                event.preventDefault();
                event.stopPropagation();
                return;
            }
            if (event.key === 'Escape' && (pathDraftRef.current || objectPathDraftRef.current)) {
                event.preventDefault();
                setPathDraft(null);
                setObjectPathDraft(null);
                return;
            }
            if (event.key === 'Enter' && objectPathDraftRef.current) {
                event.preventDefault();
                confirmObjectPathRef.current();
                return;
            }
            if (event.key === 'Enter' && pathDraftRef.current) {
                event.preventDefault();
                const draft = pathDraftRef.current;
                if (draft.step === 'review') confirmCustomPathRef.current();
                else setPathDraft((current) => (current && canAdvance(current) ? advanceDraft(current) : current));
                return;
            }
            if (event.key === 'Escape' && helpOpen) { event.preventDefault(); setHelpOpen(false); return; }
            const mod = event.ctrlKey || event.metaKey;
            if ((event.key === 'Delete' || event.key === 'Backspace') && state.selectedId) { event.preventDefault(); actions.deleteObject(state.selectedId); }
            else if (mod && event.key.toLowerCase() === 'z' && event.shiftKey) { event.preventDefault(); actions.redo(); }
            else if (mod && event.key.toLowerCase() === 'z') { event.preventDefault(); actions.undo(); }
            else if (mod && event.shiftKey && event.key.toLowerCase() === 'd') {
                event.preventDefault();
                const snap = stateRef.current;
                const id = snap.selectedId;
                const frameNow = Math.max(0, Math.round(frameRef.current));
                const total = Math.max(1, Math.round((snap.timeline?.durationSeconds ?? 15) * (snap.timeline?.fps ?? 24)));
                const clips = snap.timeline?.characterAnimationClips ?? [];
                const preferredId = selectedAnimationClipIdRef.current;
                const preferred = preferredId ? clips.find((clip) => clip.id === preferredId) : undefined;
                if (preferred) {
                    const targetId = clipContainsPlayhead(preferred, frameNow)
                        ? preferred.id
                        : findCharacterAnimationClipAtPlayhead(clips, preferred.objectId, frameNow)?.id;
                    if (targetId) {
                        const next = splitCharacterAnimationClipAt(clips, targetId, frameNow, `anim-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`);
                        if (next) {
                            actions.setTimeline({ characterAnimationClips: next });
                            setSelectedAnimationClipId(targetId);
                        }
                    }
                    return;
                }
                if (id) actions.splitObjectAt(id, frameNow, total);
            }
            if (event.key === 'Home') {
                event.preventDefault();
                viewportRef.current?.frameAll();
                return;
            }
            if (event.altKey && event.key.toLowerCase() === 'h') {
                event.preventDefault();
                setIsolatedId(null);
                return;
            }
            else if (!mod && !event.altKey) {
                if (event.key.toLowerCase() === 'f' && state.selectedId) {
                    event.preventDefault();
                    viewportRef.current?.focusObject(state.selectedId);
                } else if (event.code === 'Space') {
                    event.preventDefault();
                    (document.activeElement as HTMLElement | null)?.blur?.();
                    if (characterControlOnRef.current) return;
                    setPlaying((prev) => {
                        if (!prev) {
                            const snap = stateRef.current;
                            const total = Math.max(1, Math.round((snap.timeline?.durationSeconds ?? 15) * (snap.timeline?.fps ?? 24)));
                            const last = Math.max(0, total - 1);
                            const start = Math.max(0, Math.min(last, Math.round(snap.timeline?.workAreaStart ?? 0)));
                            const end = Math.max(start, Math.min(last, Math.round(snap.timeline?.workAreaEnd ?? last)));
                            if (frameRef.current >= end) frameRef.current = start;
                        }
                        return !prev;
                    });
                } else if (event.key.toLowerCase() === 'k') {
                    event.preventDefault();
                    const snap = stateRef.current;
                    const fr = Math.max(0, Math.round(frameRef.current));
                    const selected = snap.objects.find((item) => item.id === snap.selectedId) ?? null;
                    if (selected && selected.kind !== 'camera' && selected.kind !== 'crowd') {
                        const channels: ObjectKeyframeChannel[] = selected.kind === 'character'
                            ? ['position', 'rotation', 'scale', 'opacity', 'pose']
                            : ['position', 'rotation', 'scale', 'opacity'];
                        const existing = (snap.timeline?.objectKeyframes ?? []).find((k) => k.objectId === selected.id && k.frame === fr);
                        actions.recordObjectKeyframe(snapshotObjectKeyframe(selected, fr, channels, existing));
                    } else {
                        const cam = (selected?.kind === 'camera' ? selected : snap.objects.find((item): item is CameraObject => item.kind === 'camera')) ?? null;
                        if (cam) {
                            const existing = (snap.timeline?.keyframes ?? []).find((k) => k.cameraId === cam.id && k.frame === fr);
                            actions.recordCameraKeyframe(snapshotCameraKeyframe(cam, fr, ['position', 'lookAt', 'fov'], existing));
                        }
                    }
                } else if (event.key.toLowerCase() === 'h') {
                    event.preventDefault();
                    const id = stateRef.current.selectedId;
                    if (event.shiftKey) {
                        setIsolatedId((current) => (current && current === id ? null : id));
                    } else if (id) {
                        actions.toggleObjectVisible(id);
                    }
                } else if (event.key === ',' || event.key === '<') {
                    event.preventDefault();
                    jumpPlayhead(-1);
                } else if (event.key === '.' || event.key === '>') {
                    event.preventDefault();
                    jumpPlayhead(1);
                } else if (event.key.toLowerCase() === 'v') {
                    event.preventDefault();
                    if (event.shiftKey) setHideChrome((value) => !value);
                    else {
                        setCharacterControlOn(false);
                        actions.setTool('select');
                    }
                } else if (event.key.toLowerCase() === 'b') {
                    event.preventDefault();
                    setCharacterControlOn(false);
                    actions.setTool('pose');
                } else if (event.key.toLowerCase() === 'c') {
                    event.preventDefault();
                    const snap = stateRef.current;
                    const selected = snap.objects.find((item) => item.id === snap.selectedId);
                    if (selected?.kind === 'character') {
                        setCharacterControlOn((value) => {
                            if (!value) setPlaying(false);
                            return !value;
                        });
                    } else {
                        const firstCharacter = snap.objects.find((item) => item.kind === 'character');
                        if (firstCharacter) {
                            actions.select(firstCharacter.id);
                            setPlaying(false);
                            setCharacterControlOn(true);
                        }
                    }
                }
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [actions, helpOpen, isOpen, jumpPlayhead, state.selectedId]);

    useEffect(() => {
        if (pathDraft?.step === 'review') setSplitPreview(true);
    }, [pathDraft?.step]);
    useEffect(() => {
        const node = splitPaneRef.current;
        if (!splitPreview || smartBuildOpen || !node) return;
        const update = () => setSplitSize({ w: Math.max(320, node.clientWidth), h: Math.max(180, node.clientHeight) });
        update();
        const observer = new ResizeObserver(update);
        observer.observe(node);
        return () => observer.disconnect();
    }, [splitPreview, smartBuildOpen]);

    const previewCamera = (selectedObject?.kind === 'camera' ? selectedObject : null) ?? state.objects.find((object): object is CameraObject => object.kind === 'camera') ?? null;

    if (!isOpen) return null;

    let currentCamera = previewCamera;
    const activeShot = (state.shots ?? []).find((s) => s.id === state.activeShotId) ?? null;
    const viewSettings = useMemo(() => {
        if (activeShot?.referenceImageUrl == null) return state.settings;
        return {
            ...state.settings,
            referenceImageUrl: activeShot.referenceImageUrl,
            referenceOpacity: activeShot.referenceOpacity ?? state.settings.referenceOpacity,
            referenceScale: activeShot.referenceScale ?? state.settings.referenceScale,
            referenceRotation: activeShot.referenceRotation ?? state.settings.referenceRotation,
            referenceInExport: activeShot.referenceInExport ?? state.settings.referenceInExport,
        };
    }, [state.settings, activeShot]);
    const timeline: DirectorTimeline = state.timeline ?? { fps: 24, durationSeconds: 15, loop: false, keyframes: [] };
    const totalFrames = Math.max(1, Math.round((timeline.durationSeconds ?? 15) * (timeline.fps ?? 24)));
    const lastFrame = Math.max(0, totalFrames - 1);
    const workAreaStart = Math.max(0, Math.min(lastFrame, Math.round(timeline.workAreaStart ?? 0)));
    const workAreaEnd = Math.max(workAreaStart, Math.min(lastFrame, Math.round(timeline.workAreaEnd ?? lastFrame)));
    const layerCount = Math.max(1, state.objects.filter((item) => item.kind === 'camera' || (item.kind !== 'crowd' && !(item.kind === 'character' && item.parentCrowdId))).length);
    const timelineCap = frameHeight > 0 ? Math.max(160, Math.min(420, Math.round(frameHeight * 0.42))) : 420;
    const autoTimelineHeight = Math.min(timelineCap, Math.max(160, Math.min(420, 58 + 22 + layerCount * 52)));
    const timelineHeight = smartBuildOpen ? 0 : timelineCollapsed ? 36 : workspaceChrome === 'compose' ? 52 : Math.min(timelineCap, timelineHeightUser ?? autoTimelineHeight);
    const shotCamera = cameraAtFrame(state.objects, frame, totalFrames);
    const activeTimelineCamId = (playing ? shotCamera?.id : previewCamera?.id) ?? shotCamera?.id ?? null;
    if (playing) currentCamera = shotCamera ?? previewCamera;
    const objectIdsWithKfs = [...new Set((timeline.objectKeyframes ?? []).map((k) => k.objectId))];
    const vecNear = (a: Vec3, b: Vec3) => Math.abs(a[0] - b[0]) < 0.0008 && Math.abs(a[1] - b[1]) < 0.0008 && Math.abs(a[2] - b[2]) < 0.0008;
    const roundVec = (value: Vec3): Vec3 => [Number(value[0].toFixed(3)), Number(value[1].toFixed(3)), Number(value[2].toFixed(3))];
    const applyFrame = (frameVal: number, camId: string | null) => {
        if (viewportRef.current?.isGizmoDragging()) return;
        const live = !playingRef.current;
        const objectsNow = stateRef.current.objects;
        const cam = camId ? objectsNow.find((item): item is CameraObject => item.kind === 'camera' && item.id === camId) : null;
        const sample = cam ? sampleDirectedCamera(timeline, cam, objectsNow, frameVal) : null;
        const hasDirectedMotion = Boolean(cam && (
            isCameraChannelOn(timeline, cam.id, 'position')
            || isCameraChannelOn(timeline, cam.id, 'lookAt')
            || isCameraChannelOn(timeline, cam.id, 'fov')
            || cam.followTargetId
            || cam.lookAtMode === 'target'
        ));
        if (cam && sample) {
            const { position, lookAt, fov } = sample;
            const constrained = Boolean(cam.followTargetId || cam.lookAtMode === 'target');
            if (live && hasDirectedMotion && !constrained) {
                const patch: Partial<CameraObject> = {};
                if (!vecNear(position, cam.position)) patch.position = roundVec(position);
                if (!vecNear(lookAt, cam.lookAt)) patch.lookAt = roundVec(lookAt);
                if (Math.abs(fov - cam.fov) > 0.05) patch.fov = Number(fov.toFixed(1));
                if (Object.keys(patch).length) actions.updateObject(cam.id, patch as Partial<SceneObject>, true);
                viewportRef.current?.clearPlayback();
            } else if (!live || constrained) {
                viewportRef.current?.applyPlaybackFrame(cam.id, position, lookAt, fov);
            } else {
                viewportRef.current?.clearPlayback();
            }
        } else {
            viewportRef.current?.clearPlayback();
        }
        objectIdsWithKfs.forEach((oid) => {
            if (characterControlOnRef.current && oid === stateRef.current.selectedId) {
                viewportRef.current?.clearObjectPlayback(oid);
                return;
            }
            const s = sampleObjectChannel(timeline, oid, frameVal);
            const obj = stateRef.current.objects.find((item) => item.id === oid);
            if (!s || !obj) {
                viewportRef.current?.clearObjectPlayback(oid);
                return;
            }
            const scale = 'scale' in obj && obj.scale ? obj.scale : [1, 1, 1] as Vec3;
            const nextPos = s.position ?? obj.position;
            const nextRot = s.rotation ?? obj.rotation;
            const nextScale = s.scale ?? scale;
            const nextOpacity = s.opacity ?? obj.opacity ?? 1;
            if (live) {
                const patch: Partial<SceneObject> = {};
                if (s.position && !vecNear(s.position, obj.position)) (patch as { position: Vec3 }).position = roundVec(s.position);
                if (s.rotation && !vecNear(s.rotation, obj.rotation)) (patch as { rotation: Vec3 }).rotation = roundVec(s.rotation);
                if (s.scale && !vecNear(s.scale, scale)) (patch as { scale: Vec3 }).scale = roundVec(s.scale);
                if (s.opacity != null && Math.abs(s.opacity - (obj.opacity ?? 1)) > 0.001) patch.opacity = Number(s.opacity.toFixed(3));
                if (Object.keys(patch).length) actions.updateObject(oid, patch, true);
                viewportRef.current?.applyAuthoredTransform(oid, nextPos, nextRot, nextScale, nextOpacity);
            } else if (s.position || s.rotation || s.scale || s.opacity != null) {
                viewportRef.current?.applyObjectPlayback(oid, nextPos, nextRot, nextScale, nextOpacity);
            } else {
                viewportRef.current?.clearObjectPlayback(oid);
            }
            if (s.hasPose && obj.kind === 'character') {
                viewportRef.current?.applyCharacterPose(oid, s.pose ?? obj.pose, (s.poseAdjust ?? obj.poseAdjust) as CharacterPoseAdjust, s.bonePoses ?? obj.bonePoses);
            }
        });
        const characterObjects = objectsNow.filter((object) => object.kind === 'character');
        const preferredCharacter = characterObjects.find((object) => object.id === stateRef.current.selectedId) ?? characterObjects[0];
        const animationSample = preferredCharacter
            ? sampleCharacterAnimation(timeline.characterAnimationClips ?? [], preferredCharacter.id, frameVal, timeline.fps ?? 24)
            : null;
        if (preferredCharacter && animationSample) {
            viewportRef.current?.applyCharacterAnimationFrame(
                preferredCharacter.id,
                animationSample.clip.animationId,
                animationSample.timeSeconds,
                animationSample.clip.mode,
            );
        } else {
            viewportRef.current?.clearCharacterAnimation();
        }
    };

    useEffect(() => { playingRef.current = playing; }, [playing]);
    useEffect(() => {
        if (characterControlOn && selectedObject?.kind !== 'character') {
            setCharacterControlOn(false);
        }
    }, [characterControlOn, selectedObject?.kind]);
    useEffect(() => {
        if (characterControlOn) return;
        const camId = playing
            ? (shotCamera?.id ?? null)
            : (previewCamera?.id ?? shotCamera?.id ?? null);
        applyFrame(frameRef.current, camId);
    }, [characterControlOn]);
    useEffect(() => {
        if (playing) {
            if (stateRef.current.viewMode !== 'camera') {
                viewModeBeforePlayRef.current = stateRef.current.viewMode;
                actions.setViewMode('camera');
            }
            return;
        }
        const restore = viewModeBeforePlayRef.current;
        if (restore) {
            viewModeBeforePlayRef.current = null;
            actions.setViewMode(restore);
        }
    }, [playing]);
    useEffect(() => {
        const camId = playing
            ? (shotCamera?.id ?? null)
            : (previewCamera?.id ?? shotCamera?.id ?? null);
        applyFrame(frame, camId);
    }, [frame, previewCamera?.id, shotCamera?.id, timeline.keyframes, timeline.objectKeyframes, timeline.characterAnimationClips, timeline.interpolation, playing, totalFrames]);
    useEffect(() => {
        if (playing) return;
        const cam = previewCamera ?? shotCamera;
        if (!cam || !(cam.followTargetId || cam.lookAtMode === 'target')) return;
        applyFrame(frame, cam.id);
    }, [state.objects, frame, playing, previewCamera?.id, shotCamera?.id]);
    useEffect(() => {
        if (!playing) return;
        let raf = 0;
        let last = performance.now();
        const tick = (now: number) => {
            const dt = (now - last) / 1000;
            last = now;
            const fps = timeline.fps ?? 24;
            frameRef.current += dt * fps;
            if (frameRef.current > workAreaEnd) {
                frameRef.current = workAreaEnd;
                setPlaying(false);
            }
            setFrame(Math.min(Math.floor(frameRef.current), workAreaEnd, lastFrame));
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [playing, lastFrame, timeline.fps, workAreaEnd]);
    const resolveMoveLookAt = (camera: CameraObject): Vec3 => {
        const selected = stateRef.current.objects.find((item) => item.id === stateRef.current.selectedId);
        if (selected && selected.kind !== 'camera' && selected.kind !== 'crowd') return [...selected.position];
        return [...camera.lookAt];
    };
    const applyBakedCameraKeys = (incoming: CameraKeyframe[], cameraId: string, start: number, end: number) => {
        const snap = stateRef.current;
        const current = snap.timeline ?? timeline;
        actions.setTimeline({
            keyframes: replaceCameraKeysInRange(current.keyframes ?? [], cameraId, start, end, incoming),
        });
        setWorkspaceChrome('preview');
    };
    const applyCameraMove = (kind: CameraMoveKind, direction?: CameraMoveDirection) => {
        const snap = stateRef.current;
        const camera = (snap.objects.find((item) => item.id === snap.selectedId)?.kind === 'camera'
            ? snap.objects.find((item): item is CameraObject => item.id === snap.selectedId)
            : snap.objects.find((item): item is CameraObject => item.kind === 'camera')) ?? null;
        if (!camera) return;
        const range = resolveMoveRange({
            workAreaStart,
            workAreaEnd,
            playhead: frameRef.current,
            fps: timeline.fps ?? 24,
            lastFrame,
        });
        applyBakedCameraKeys(bakeCameraMoveKeyframes({
            camera,
            kind,
            direction,
            lookAt: resolveMoveLookAt(camera),
            startFrame: range.start,
            endFrame: range.end,
        }), camera.id, range.start, range.end);
        actions.select(camera.id);
    };
    const confirmCustomPath = () => {
        const draft = pathDraftRef.current;
        const snap = stateRef.current;
        const camera = (snap.objects.find((item) => item.id === snap.selectedId)?.kind === 'camera'
            ? snap.objects.find((item): item is CameraObject => item.id === snap.selectedId)
            : snap.objects.find((item): item is CameraObject => item.kind === 'camera')) ?? null;
        if (!draft || draft.step !== 'review' || !camera) return;
        const range = resolveMoveRange({
            workAreaStart,
            workAreaEnd,
            playhead: frameRef.current,
            fps: timeline.fps ?? 24,
            lastFrame,
        });
        applyBakedCameraKeys(bakePathKeyframes({
            cameraId: camera.id,
            fov: camera.fov,
            startFrame: range.start,
            endFrame: range.end,
            cameraPoints: draft.cameraPoints,
            targetPoints: draft.targetPoints,
            fallbackPosition: camera.position,
            fallbackLookAt: resolveMoveLookAt(camera),
        }), camera.id, range.start, range.end);
        actions.select(camera.id);
        setPathDraft(null);
    };
    const confirmObjectPath = () => {
        const draft = objectPathDraftRef.current;
        const snap = stateRef.current;
        const object = draft ? snap.objects.find((item) => item.id === draft.objectId) : null;
        if (!draft || !object || !canConfirmObjectPath(draft)) return;
        const range = resolveMoveRange({
            workAreaStart,
            workAreaEnd,
            playhead: frameRef.current,
            fps: timeline.fps ?? 24,
            lastFrame,
        });
        const scale = 'scale' in object && object.scale ? object.scale : [1, 1, 1] as Vec3;
        const current = snap.timeline ?? timeline;
        actions.setTimeline({
            objectKeyframes: replaceObjectKeysInRange(
                current.objectKeyframes ?? [],
                object.id,
                range.start,
                range.end,
                bakeObjectPathKeyframes({
                    objectId: object.id,
                    points: draft.points,
                    rotation: object.rotation,
                    scale,
                    startFrame: range.start,
                    endFrame: range.end,
                }),
            ),
        });
        actions.select(object.id);
        setObjectPathDraft(null);
        setWorkspaceChrome('preview');
    };
    confirmCustomPathRef.current = confirmCustomPath;
    confirmObjectPathRef.current = confirmObjectPath;
    const startObjectPath = (objectId?: string | null) => {
        const id = objectId ?? stateRef.current.selectedId;
        const object = id ? stateRef.current.objects.find((item) => item.id === id) : null;
        if (!object || object.kind === 'camera' || object.kind === 'crowd') return;
        actions.setViewMode('director');
        setPathDraft(null);
        setObjectPathDraft(initialObjectDraft(object.id));
    };
    const handleClose = () => { onSceneChange?.(exportDirector3DPersistedState(stateRef.current)); onClose(); };
    closeRef.current = handleClose;
    const currentFrame = () => Math.max(0, Math.round(frameRef.current));
    const autoKeyFromPatch = (id: string, patch: Partial<SceneObject>) => {
        if (playingRef.current) return;
        const snap = stateRef.current;
        const obj = snap.objects.find((item) => item.id === id);
        if (!obj) return;
        const fr = currentFrame();
        const tl = snap.timeline ?? timeline;
        const merged = { ...obj, ...patch } as SceneObject;
        if (merged.kind === 'camera') {
            const channels: CameraKeyframeChannel[] = [];
            if (patch.position) channels.push('position');
            if ('lookAt' in patch && patch.lookAt) channels.push('lookAt');
            if ('fov' in patch && patch.fov != null) channels.push('fov');
            if (!channels.length) return;
            const existing = (tl.keyframes ?? []).find((k) => k.cameraId === id && k.frame === fr);
            actions.recordCameraKeyframe(snapshotCameraKeyframe(merged, fr, channels, existing));
            return;
        }
        if (merged.kind === 'crowd') return;
        const channels: ObjectKeyframeChannel[] = [];
        if (patch.position) channels.push('position');
        if (patch.rotation) channels.push('rotation');
        if ('scale' in patch && patch.scale) channels.push('scale');
        if ('opacity' in patch && patch.opacity != null) channels.push('opacity');
        if ('bonePoses' in patch || 'pose' in patch || 'poseAdjust' in patch) channels.push('pose');
        if (!channels.length) return;
        const existing = (tl.objectKeyframes ?? []).find((k) => k.objectId === id && k.frame === fr);
        actions.recordObjectKeyframe(snapshotObjectKeyframe(merged, fr, channels, existing));
    };
    const updateObjectAndAutoKey = (id: string, patch: Partial<SceneObject>, transient = false) => {
        const current = stateRef.current.objects.find((item) => item.id === id);
        let nextPatch = patch;
        if (current?.kind === 'camera' && current.lookAtMode !== 'target') {
            const cameraPatch = patch as Partial<CameraObject>;
            const position = (patch.position as Vec3 | undefined) ?? current.position;
            const rotation = (patch.rotation as Vec3 | undefined) ?? current.rotation;
            if (patch.rotation) {
                const sanitized: Vec3 = [rotation[0], rotation[1], sanitizeViewRollDeg(rotation[2])];
                nextPatch = { ...nextPatch, rotation: sanitized };
                const onlyRoll = !cameraPatch.lookAt
                    && Math.abs(rotation[0] - current.rotation[0]) < 1e-3
                    && Math.abs(rotation[1] - current.rotation[1]) < 1e-3;
                if (!cameraPatch.lookAt && !onlyRoll) {
                    nextPatch = { ...nextPatch, lookAt: lookAtFromRotation(position, sanitized, current.lookAt) };
                }
            } else if (current.lookAtMode === 'rotation' && patch.position && !cameraPatch.lookAt) {
                nextPatch = { ...patch, lookAt: lookAtFromRotation(position, rotation, current.lookAt) };
            }
        }
        if (characterControlOnRef.current && current?.kind === 'character' && 'pose' in nextPatch) {
            const rest = { ...nextPatch };
            delete rest.pose;
            if (Object.keys(rest).length) actions.updateObject(id, rest, transient);
            if (!transient && stateRef.current.settings.autoKeyframe === true) autoKeyFromPatch(id, nextPatch);
            return;
        }
        actions.updateObject(id, nextPatch, transient);
        if (!transient && stateRef.current.settings.autoKeyframe === true) autoKeyFromPatch(id, nextPatch);
    };
    const addCharacterAnimationClip = (animationId: string | null, mode: CharacterAnimationPlaybackMode = 'loop') => {
        if (!animationId) {
            const target = selectedObject?.kind === 'character'
                ? selectedObject
                : state.objects.find((object) => object.kind === 'character');
            const activeClip = target
                ? (timeline.characterAnimationClips ?? [])
                    .filter((clip) => clip.objectId === target.id && clip.startFrame <= frameRef.current)
                    .sort((a, b) => (b.startFrame - a.startFrame) || b.id.localeCompare(a.id))[0]
                : null;
            if (activeClip) {
                setSelectedAnimationClipId((current) => current === activeClip.id ? null : current);
                actions.setTimeline({ characterAnimationClips: (timeline.characterAnimationClips ?? []).filter((clip) => clip.id !== activeClip.id) });
            }
            setCharacterAnimationId(null);
            setPlaying(false);
            viewportRef.current?.clearCharacterAnimation();
            return;
        }
        const animation = getDirectorCharacterAnimation(animationId);
        const target = selectedObject?.kind === 'character'
            ? selectedObject
            : state.objects.find((object) => object.kind === 'character');
        if (!animation || !target) return;
        const startFrame = Math.max(0, Math.min(totalFrames - 1, Math.round(frameRef.current)));
        const durationFrames = Math.max(1, Math.round(animation.durationSeconds * (timeline.fps ?? 24)));
        const clip: CharacterAnimationClip = {
            id: `anim-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
            objectId: target.id,
            animationId: animation.id,
            name: animation.name,
            startFrame,
            durationFrames,
            sourceDurationSeconds: animation.durationSeconds,
            mode,
        };
        actions.select(target.id);
        actions.setTimeline({ characterAnimationClips: [...(timeline.characterAnimationClips ?? []), clip] });
        setSelectedAnimationClipId(clip.id);
        setCharacterAnimationId(animation.id);
        frameRef.current = startFrame;
        setFrame(startFrame);
        setPlaying(true);
    };
    const onControlTick = (deltaSeconds: number, recording: boolean) => {
        if (!recording || !characterControlOnRef.current) return;
        if (stateRef.current.settings.autoKeyframe !== true) return;
        const fps = stateRef.current.timeline?.fps ?? 24;
        const end = workAreaEnd;
        const prev = frameRef.current;
        frameRef.current = Math.min(end, prev + deltaSeconds * fps);
        const nextInt = Math.min(Math.floor(frameRef.current), end, lastFrame);
        if (nextInt !== Math.floor(prev)) {
            setFrame(nextInt);
            frameRef.current = Math.max(frameRef.current, nextInt);
        }
    };
    const toggleChannel = (layerId: string, kind: 'camera' | 'object', channel: string) => {
        const tl = stateRef.current.timeline ?? timeline;
        const fr = currentFrame();
        const obj = stateRef.current.objects.find((item) => item.id === layerId);
        if (!obj) return;
        if (kind === 'camera' && obj.kind === 'camera') {
            const ch = channel as CameraKeyframeChannel;
            if (isCameraChannelOn(tl, layerId, ch)) {
                const next = stripCameraChannel(tl, layerId, ch);
                actions.setTimeline({ keyframes: next.keyframes, objectKeyframes: next.objectKeyframes });
                return;
            }
            const existing = (tl.keyframes ?? []).find((k) => k.cameraId === layerId && k.frame === fr);
            actions.recordCameraKeyframe(snapshotCameraKeyframe(obj, fr, [ch], existing));
            return;
        }
        if (kind === 'object' && obj.kind !== 'camera' && obj.kind !== 'crowd') {
            const ch = channel as ObjectKeyframeChannel;
            if (isObjectChannelOn(tl, layerId, ch)) {
                const next = stripObjectChannel(tl, layerId, ch);
                actions.setTimeline({ keyframes: next.keyframes, objectKeyframes: next.objectKeyframes });
                return;
            }
            const existing = (tl.objectKeyframes ?? []).find((k) => k.objectId === layerId && k.frame === fr);
            actions.recordObjectKeyframe(snapshotObjectKeyframe(obj, fr, [ch], existing));
        }
    };
    const waitFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const saveExportBlob = async (blob: Blob, defaultName: string, extensions: string[]) => {
        try {
            const { save } = await import('@tauri-apps/plugin-dialog');
            const { writeFile } = await import('@tauri-apps/plugin-fs');
            const filePath = await save({
                defaultPath: defaultName,
                filters: [{ name: extensions.map((ext) => ext.toUpperCase()).join('/'), extensions }],
            });
            if (!filePath) return false;
            await writeFile(filePath, new Uint8Array(await blob.arrayBuffer()));
            return true;
        } catch {
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = defaultName;
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 1000);
            return true;
        }
    };
    const captureWorkAreaFrames = async () => {
        const prevMode = state.viewMode;
        const prevPlaying = playingRef.current;
        playingRef.current = true;
        if (prevMode !== 'camera') actions.setViewMode('camera');
        await waitFrame();
        await waitFrame();
        await waitFrame();
        const frames: string[] = [];
        const objects = stateRef.current.objects;
        for (let i = workAreaStart; i <= workAreaEnd; i += 1) {
            const camId = cameraAtFrame(objects, i, totalFrames)?.id ?? previewCamera?.id ?? null;
            applyFrame(i, camId);
            await waitFrame();
            const url = viewportRef.current?.capture();
            if (url) frames.push(url);
        }
        playingRef.current = prevPlaying;
        if (prevMode !== 'camera') actions.setViewMode(prevMode);
        const restoreFrame = Math.max(0, Math.round(frameRef.current));
        applyFrame(restoreFrame, cameraAtFrame(stateRef.current.objects, restoreFrame, totalFrames)?.id ?? previewCamera?.id ?? null);
        return frames;
    };
    const encodeVideoFromFrames = async (frames: string[], fps: number) => {
        if (frames.length === 0 || typeof MediaRecorder === 'undefined') return null;
        const image = new Image();
        image.src = frames[0];
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d');
        if (!context) return null;
        const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find((type) => MediaRecorder.isTypeSupported(type));
        if (!mime) return null;
        const stream = canvas.captureStream(fps);
        const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
        const chunks: Blob[] = [];
        recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
        const stopped = new Promise<void>((resolve) => { recorder.onstop = () => resolve(); });
        recorder.start(200);
        for (const url of frames) {
            const frameImage = new Image();
            frameImage.src = url;
            await frameImage.decode();
            context.drawImage(frameImage, 0, 0);
            await new Promise((resolve) => window.setTimeout(resolve, Math.max(16, 1000 / fps)));
        }
        recorder.stop();
        await stopped;
        return { blob: new Blob(chunks, { type: mime }), extension: mime.includes('mp4') ? 'mp4' : 'webm' };
    };
    const exportFrames = async () => {
        if (exporting) return;
        setExporting(true);
        try {
            const frames = await captureWorkAreaFrames();
            if (frames.length === 0) {
                window.alert(tUi("没有捕获到帧，请确认机位和时间轴工作区域。"));
                return;
            }
            const JSZip = (await import('jszip')).default;
            const zip = new JSZip();
            frames.forEach((url, idx) => zip.file(`frame_${String(idx + 1).padStart(4, '0')}.png`, url.split(',')[1] ?? '', { base64: true }));
            const blob = await zip.generateAsync({ type: 'blob' });
            await saveExportBlob(blob, 'director3d_frames.zip', ['zip']);
        } catch (error) {
            console.error(error);
            window.alert(tUi("导出帧失败，请再试一次。"));
        } finally {
            setExporting(false);
        }
    };
    const exportVideo = async () => {
        if (exporting) return;
        setExporting(true);
        try {
            const frames = await captureWorkAreaFrames();
            if (frames.length === 0) {
                window.alert(tUi("没有捕获到帧，请确认机位和时间轴工作区域。"));
                return;
            }
            const { invoke } = await import('@tauri-apps/api/core');
            const dir = await invoke<string>('get_export_temp_dir');
            const slashDir = dir.replace(/\\/g, '/');
            for (let i = 0; i < frames.length; i += 1) {
                await invoke('write_base64_to_file', {
                    params: {
                        path: `${slashDir}/frame_${String(i + 1).padStart(4, '0')}.png`,
                        base64Data: frames[i],
                    },
                });
            }
            const fps = timeline.fps ?? 24;
            const { save } = await import('@tauri-apps/plugin-dialog');
            const dest = await save({
                defaultPath: 'director3d.mp4',
                filters: [{ name: 'MP4', extensions: ['mp4'] }],
            });
            if (!dest) return;
            const outputPath = dest.toLowerCase().endsWith('.mp4') ? dest : `${dest}.mp4`;
            await invoke('ffmpeg_encode_png_sequence_to_mp4', {
                framesDir: dir,
                fps,
                outputPath,
            });
        } catch (error) {
            console.error(error);
            const message = error instanceof Error ? error.message : String(error);
            window.alert(message.includes('FFmpeg') || message.includes('ffmpeg') ? tUi(message) : tUi("导出 MP4 失败，请确认已安装 FFmpeg（C:\\ffmpeg 或 PATH）。"));
        } finally {
            setExporting(false);
        }
    };
    const copyKeyframes = (items: Array<{ kind: 'camera' | 'object'; keyframe: CameraKeyframe | ObjectKeyframe }>) => {
        keyClipboardRef.current = items.map((item) => ({ kind: item.kind, keyframe: structuredClone(item.keyframe) }));
    };
    const pasteKeyframes = () => {
        const clip = keyClipboardRef.current;
        if (!clip.length) return;
        const dest = currentFrame();
        const minFrame = Math.min(...clip.map((item) => item.keyframe.frame));
        const selected = stateRef.current.objects.find((item) => item.id === stateRef.current.selectedId);
        clip.forEach((item, index) => {
            const frame = Math.max(0, Math.min(lastFrame, item.keyframe.frame - minFrame + dest));
            const id = `${Date.now().toString(36)}-${index}`;
            if (item.kind === 'camera') {
                const key = item.keyframe as CameraKeyframe;
                const cameraId = selected?.kind === 'camera' ? selected.id : key.cameraId;
                actions.recordCameraKeyframe({ ...key, id: `kf-${id}`, frame, cameraId });
                return;
            }
            const key = item.keyframe as ObjectKeyframe;
            const objectId = selected && selected.kind !== 'camera' && selected.kind !== 'crowd' ? selected.id : key.objectId;
            actions.recordObjectKeyframe({ ...key, id: `ok-${id}`, frame, objectId });
        });
    };
    /** 对准：让当前机位看向选中的人物/几何体 */
    const alignCameraToSelected = () => {
        const cam = previewCamera;
        const target = state.objects.find((o) => o.id === state.selectedId && (o.kind === 'character' || o.kind === 'geometry'));
        if (!cam || !target) return;
        actions.updateObject(cam.id, { lookAt: [...target.position], lookAtMode: 'coordinate' } as Partial<SceneObject>);
    };
    const applyDirectorViewToCamera = () => {
        const dir = viewportRef.current?.getDirectorCamera();
        const cam = previewCamera;
        if (!dir || !cam) return;
        updateObjectAndAutoKey(cam.id, {
            position: dir.position as Vec3,
            lookAt: dir.lookAt as Vec3,
            fov: dir.fov,
            lookAtMode: 'coordinate',
        } as Partial<SceneObject>);
    };
    /** 以当前导演视角新增一台机位：在当前帧“切一刀”，旧机位截止到当前帧，新机位从这里开始并记录起始关键帧 */
    const addCameraAtCurrentView = () => {
        const dir = viewportRef.current?.getDirectorCamera();
        if (!dir) return;
        const cur = Math.max(0, Math.round(frameRef.current));
        const total = Math.max(1, totalFrames);
        const active = cameraAtFrame(stateRef.current.objects, cur, total);
        if (active) {
            const inF = layerInFrame(active);
            const outF = layerOutFrame(active, total);
            if (cur > inF && cur < outF) {
                actions.updateObject(active.id, { outFrame: cur } as Partial<SceneObject>);
            }
        }
        const newId = `camera-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
        actions.addCamera({ id: newId, position: dir.position as Vec3, lookAt: dir.lookAt as Vec3, fov: dir.fov, inFrame: cur, outFrame: total } as Partial<CameraObject>);
        actions.recordCameraKeyframe({
            id: `kf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            frame: cur,
            cameraId: newId,
            position: dir.position as Vec3,
            lookAt: dir.lookAt as Vec3,
            fov: dir.fov,
            channels: ['position', 'lookAt', 'fov'],
        });
    };
    const startMonitorDrag = (e: React.PointerEvent) => {
        e.preventDefault();
        monitorDragRef.current = { startX: e.clientX, startY: e.clientY, baseX: monitorDrag.x, baseY: monitorDrag.y };
        const move = (ev: PointerEvent) => {
            const d = monitorDragRef.current; if (!d) return;
            setMonitorDrag({ x: d.baseX - (ev.clientX - d.startX), y: d.baseY - (ev.clientY - d.startY) });
        };
        const up = () => { monitorDragRef.current = null; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
        window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    };
    const startMonitorResize = (e: React.PointerEvent) => {
        e.preventDefault(); e.stopPropagation();
        monitorResizeRef.current = { startX: e.clientX, startY: e.clientY, w: monitorSize.w, h: monitorSize.h };
        const move = (ev: PointerEvent) => {
            const d = monitorResizeRef.current; if (!d) return;
            setMonitorSize({ w: Math.max(160, d.w + (ev.clientX - d.startX)), h: Math.max(120, d.h + (ev.clientY - d.startY)) });
        };
        const up = () => { monitorResizeRef.current = null; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
        window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    };
        const captureScreenshot = () => {
        const dataUrl = viewportRef.current?.capture();
        if (!dataUrl || !currentCamera) return;
        actions.addScreenshot(currentCamera.id, dataUrl);
        actions.select(currentCamera.id);
    };

    const cameras = state.objects.filter((item): item is CameraObject => item.kind === 'camera');
    const splitCamId = splitCameraId && cameras.some((item) => item.id === splitCameraId) ? splitCameraId : activeTimelineCamId;
    const startSplitResize = (event: React.PointerEvent<HTMLDivElement>) => {
        event.preventDefault();
        event.stopPropagation();
        const parentWidth = splitRowRef.current?.clientWidth || event.currentTarget.parentElement?.clientWidth || 800;
        const startX = event.clientX;
        const startRatio = splitRatio;
        event.currentTarget.setPointerCapture(event.pointerId);
        const move = (ev: PointerEvent) => {
            setSplitRatio(Math.max(0.28, Math.min(0.78, startRatio + (ev.clientX - startX) / parentWidth)));
        };
        const up = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
    };
    const overlayBottom = timelineHeight + 8;
    const pathChromeBottom = overlayBottom + 52;

    return (
        <div ref={rootRef} data-director3d-workbench data-smart-build-open={smartBuildOpen} className="fixed inset-0 z-[9999] flex min-h-0 flex-col overflow-hidden bg-[#060608] font-sans text-zinc-200">
            <div className="director-workspace flex min-h-0 flex-1 flex-col" {...(smartBuildOpen ? { inert: '' } : {})}>
            <DirectorWorkspaceHeader
                chrome={workspaceChrome}
                viewMode={state.viewMode}
                splitPreview={splitPreview}
                saveState={saveState}
                settings={state.settings}
                onChromeChange={setWorkspaceChrome}
                onViewModeChange={actions.setViewMode}
                onToggleSplit={() => setSplitPreview((value) => !value)}
                onSettingsChange={actions.updateSettings}
                planViewControls={state.viewMode === 'top' ? <PlanViewControls
                    getZoom={() => viewportRef.current?.getPlanViewZoom() ?? 1}
                    onRotate={(direction) => viewportRef.current?.rotatePlanView(direction)}
                    onZoom={(direction) => viewportRef.current?.zoomPlanView(direction)}
                    onReset={() => viewportRef.current?.resetPlanView()}
                /> : undefined}
                onHelp={() => setHelpOpen(true)}
                onSmartBuild={() => { setPlaying(false); setSmartBuildOpen(true); }}
                onClose={handleClose}
            />
            <div className="flex min-h-0 flex-1">
            <DirectorLeftSidebar
                objects={state.objects}
                selectedId={state.selectedId}
                aspectRatio={state.aspectRatio}
                panoramaImageUrl={state.settings.panoramaImageUrl}
                onSelect={(id) => { setSelectedAnimationClipId(null); actions.select(id); }}
                onRename={(id, name) => actions.updateObject(id, { name } as Partial<SceneObject>)}
                onToggleVisible={actions.toggleObjectVisible}
                onToggleLocked={actions.toggleObjectLocked}
                onDuplicate={actions.duplicateObject}
                onDelete={actions.deleteObject}
                onAddCharacter={actions.addCharacter}
                onAddCrowd={actions.addCrowd}
                onAddGeometry={actions.addGeometry}
                onAddProp={actions.addProp}
                onAddLight={actions.addLight}
                onImportCharacterFbx={async (file) => {
                    const buffer = await file.arrayBuffer();
                    const header = inspectFbxHeader(buffer);
                    if (!header.ok) { window.alert(tUi(header.message)); return; }
                    try {
                        const model = new FBXLoader().parse(buffer, '');
                        const names: string[] = [];
                        model.traverse((child) => { if ((child as { isBone?: boolean }).isBone) names.push(child.name); });
                        if (!hasMixamoBoneNames(names)) {
                            window.alert(tUi("角色骨架不兼容，请使用 Mixamo 骨架的 FBX"));
                            return;
                        }
                    } catch {
                        window.alert(tUi("无法导入该 FBX，请检查文件后重试"));
                        return;
                    }
                    const fbxUrl = await new Promise<string>((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onload = () => resolve(String(reader.result));
                        reader.onerror = () => reject(reader.error);
                        reader.readAsDataURL(file);
                    });
                    actions.addCharacter({ fbxUrl, name: file.name.replace(/\.fbx$/i, '') || '导入角色' });
                }}
                onAddCamera={(patch = {}) => {
                    const resolved = Object.keys(patch).length > 1 ? patch : { ...patch, ...viewportRef.current?.getDirectorCamera() };
                    actions.addCamera(resolved);
                }}
                onAspectRatioChange={actions.setAspectRatio}
                onPanoramaChange={(panoramaImageUrl) => actions.updateSettings({ panoramaImageUrl })}
                onApplyCameraMove={applyCameraMove}
                onStartCustomPath={(mode: CameraPathMode) => {
                    actions.setViewMode('director');
                    setObjectPathDraft(null);
                    setPathDraft(initialDraft(mode));
                    actions.select(null);
                }}
                onIsolate={(id) => setIsolatedId((current) => (current === id ? null : id))}
            />
            <div data-director-stage className="relative min-w-0 flex-1 overflow-hidden bg-[#060608]" style={{ paddingBottom: timelineHeight }}>
            <div ref={splitRowRef} data-director-viewports className="flex h-full min-h-0">
            <main className="relative min-h-0 min-w-0 overflow-hidden bg-[#060608]" style={{ flex: splitPreview && !smartBuildOpen ? `${splitRatio} 1 0` : '1 1 auto' }}>
                {viewportReady ? <Viewport3D ref={viewportRef} objects={state.objects} selectedId={state.selectedId} settings={viewSettings} viewMode={state.viewMode} tool={state.tool} aspectRatio={state.aspectRatio} playing={playing} playheadFrame={frame} totalFrames={totalFrames} timelineCameraId={shotCamera?.id ?? null} onSelect={(id) => { setSelectedAnimationClipId(null); actions.select(id); }} onObjectTransform={updateObjectAndAutoKey} onBlankClick={() => { setSelectedAnimationClipId(null); actions.select(null); }} onStandingReady={() => setStandingModelsReady(true)} livePreviewCameraId={splitCamId} pipPreviewCanvasRef={pipPreviewCanvasRef} panelPreviewCanvasRef={panelPreviewCanvasRef} lockCameraToView={Boolean(state.settings.lockCameraToView)} transformSpace={transformSpace} isolatedId={isolatedId} hideChrome={hideChrome} controlCharacterId={!smartBuildOpen && characterControlOn && selectedObject?.kind === 'character' ? selectedObject.id : null} characterAnimationId={!playing && characterControlOn ? characterAnimationId : null} onControlTick={onControlTick} cameraKeyframes={timeline.keyframes ?? []} objectKeyframes={timeline.objectKeyframes ?? []} pathDraft={pathDraft} onPathGesture={(gesture) => setPathDraft((draft) => draft ? applyPathGesture(draft, gesture) : draft)} objectPathDraft={objectPathDraft} onObjectPathGesture={(gesture) => setObjectPathDraft((draft) => draft ? applyObjectPathGesture(draft, gesture) : draft)} onPathFinish={() => { if (objectPathDraftRef.current && canConfirmObjectPath(objectPathDraftRef.current)) confirmObjectPathRef.current(); else if (pathDraftRef.current?.step === 'review') confirmCustomPathRef.current(); else setPathDraft((draft) => draft && canAdvance(draft) ? advanceDraft(draft) : draft); }} previewSize={splitPreview ? splitSize : { w: 320, h: 180 }} /> : <div className="grid h-full place-items-center bg-[#060608]"><div className="flex flex-col items-center gap-3 text-[11px] text-zinc-600"><Loader2 size={24} className="animate-spin text-cyan-400" />{tUi("正在初始化 3D 场景")}</div></div>}
                {viewportReady && !standingModelsReady && (
                    <div className="pointer-events-none absolute inset-0 z-40 grid place-items-center bg-[#060608]">
                        <div className="flex flex-col items-center gap-3 text-[11px] text-zinc-600">
                            <Loader2 size={24} className="animate-spin text-cyan-400" />{tUi("正在加载 3D 角色模型")}</div>
                    </div>
                )}
                {!smartBuildOpen && !playing && state.viewMode !== 'top' && !(state.viewMode === 'camera' && state.aspectRatio !== 'auto') && (
                    <AxisGizmo
                        activeAxis={null}
                        getCamera={() => viewportRef.current?.getViewCamera() ?? null}
                        onAlign={(axis: ViewAxis) => {
                            if (axis === 'y') {
                                actions.setViewMode('top');
                                return;
                            }
                            actions.setViewMode('director');
                            window.requestAnimationFrame(() => {
                                if (axis === 'perspective') viewportRef.current?.resetView();
                                else viewportRef.current?.alignViewAxis(axis);
                            });
                        }}
                        onReset={() => {
                            actions.setViewMode('director');
                            viewportRef.current?.resetView();
                        }}
                        onFrameAll={() => viewportRef.current?.frameAll()}
                    />
                )}
            </main>
            {splitPreview && !smartBuildOpen && (
                <>
                    <div
                        role="separator"
                        title={tUi("调整分屏比例")}
                        className="relative z-40 w-2 shrink-0 cursor-col-resize bg-white/[0.08] hover:bg-cyan-400/50"
                        onPointerDown={startSplitResize}
                    />
                    <aside className="flex min-h-0 min-w-[220px] flex-col bg-[#0a0a0c]" style={{ flex: `${1 - splitRatio} 1 0` }}>
                        <div className="flex h-8 shrink-0 items-center gap-1 overflow-x-auto border-b border-white/[0.06] px-2">
                            {cameras.length === 0 ? <span className="text-[10px] text-zinc-600">{tUi("还没有机位")}</span> : cameras.map((camera) => (
                                <button
                                    key={camera.id}
                                    type="button"
                                    onClick={() => { setSplitCameraId(camera.id); actions.select(camera.id); }}
                                    className={`h-6 shrink-0 rounded-md px-2 text-[10px] ${splitCamId === camera.id ? 'bg-white/[0.1] text-white' : 'text-zinc-500 hover:text-zinc-200'}`}
                                >
                                    {camera.name}
                                </button>
                            ))}
                        </div>
                        <div ref={splitPaneRef} className="min-h-0 flex-1 bg-[#050509]">
                            {previewCamera ? <canvas ref={pipPreviewCanvasRef} className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-[10px] text-zinc-600">{tUi("还没有机位")}</div>}
                        </div>
                    </aside>
                </>
            )}
            </div>
                {isolatedId && (
                    <div className="pointer-events-none absolute inset-x-0 top-2 z-20 flex justify-center">
                        <div className="pointer-events-auto rounded-full border border-white/10 bg-[#242424]/95 px-3 py-1 text-[10px] text-zinc-300">
                            {tUi("隔离显示中 · Alt+H 退出")}</div>
                    </div>
                )}
                {pathDraft && (
                    <div className="pointer-events-none absolute inset-x-0 z-30 flex justify-center" style={{ bottom: pathChromeBottom }}>
                        <div className="pointer-events-auto flex max-w-[720px] items-center gap-2 rounded-xl border border-cyan-400/25 bg-[#191919]/95 px-3 py-2 text-[11px] text-zinc-200 shadow-xl">
                            <span className="min-w-0 flex-1">{draftHint(pathDraft)}</span>
                            {pathDraft.step !== 'review' && (
                                <button type="button" disabled={!canAdvance(pathDraft)} onClick={() => setPathDraft((draft) => draft && canAdvance(draft) ? advanceDraft(draft) : draft)} className="h-7 rounded-md bg-white/[0.08] px-2 text-[10px] disabled:opacity-40">{tUi("下一步")}</button>
                            )}
                            {pathDraft.step === 'review' && (
                                <button type="button" onClick={confirmCustomPath} className="h-7 rounded-md bg-cyan-400/20 px-2 text-[10px] text-cyan-200">{tUi("确认写入")}</button>
                            )}
                            <button type="button" onClick={() => setPathDraft(null)} className="h-7 rounded-md px-2 text-[10px] text-zinc-500 hover:text-zinc-100">{tUi("取消")}</button>
                        </div>
                    </div>
                )}
                {objectPathDraft && (
                    <div className="pointer-events-none absolute inset-x-0 z-30 flex justify-center" style={{ bottom: pathChromeBottom }}>
                        <div className="pointer-events-auto flex max-w-[720px] items-center gap-2 rounded-xl border border-cyan-400/25 bg-[#191919]/95 px-3 py-2 text-[11px] text-zinc-200 shadow-xl">
                            <span className="min-w-0 flex-1">{objectDraftHint(objectPathDraft)}</span>
                            <button type="button" disabled={!canConfirmObjectPath(objectPathDraft)} onClick={confirmObjectPath} className="h-7 rounded-md bg-cyan-400/20 px-2 text-[10px] text-cyan-200 disabled:opacity-40">{tUi("确认写入")}</button>
                            <button type="button" onClick={() => setObjectPathDraft(null)} className="h-7 rounded-md px-2 text-[10px] text-zinc-500 hover:text-zinc-100">{tUi("取消")}</button>
                        </div>
                    </div>
                )}
                {!playing && !pathDraft && !objectPathDraft && selectedObject && selectedObject.kind !== 'camera' && selectedObject.kind !== 'crowd' && (
                    <div className="pointer-events-none absolute inset-x-0 z-20 flex justify-center" style={{ bottom: pathChromeBottom }}>
                        <button type="button" onClick={() => startObjectPath(selectedObject.id)} className="pointer-events-auto rounded-full border border-white/10 bg-[#242424]/95 px-3 py-1.5 text-[10px] text-zinc-200 shadow-lg hover:bg-[#2c2c2c]">
                            {tUi("绘制移动路径")}</button>
                    </div>
                )}
                <BottomToolbar
                    activeTool={state.tool}
                    onSetTool={(tool) => {
                        setCharacterControlOn(false);
                        actions.setTool(tool);
                    }}
                    onScreenshot={captureScreenshot}
                    bottom={overlayBottom}
                    hideChrome={hideChrome}
                    characterControlOn={characterControlOn}
                    canControlCharacter={state.objects.some((item) => item.kind === 'character')}
                    animations={DIRECTOR_CHARACTER_ANIMATIONS}
                    activeAnimationId={characterAnimationId}
                    onSelectAnimation={addCharacterAnimationClip}
                    onToggleCharacterControl={() => {
                        if (selectedObject?.kind === 'character') {
                            setCharacterControlOn((value) => {
                                if (!value) setPlaying(false);
                                return !value;
                            });
                            return;
                        }
                        const firstCharacter = state.objects.find((item) => item.kind === 'character');
                        if (firstCharacter) {
                            actions.select(firstCharacter.id);
                            setPlaying(false);
                            setCharacterControlOn(true);
                        }
                    }}
                />
                {viewportReady && standingModelsReady && (
                    <div className={`pointer-events-auto absolute left-4 z-30 flex items-center gap-0.5 rounded-lg bg-[#1c1c1e]/95 px-1 py-1 shadow-sm backdrop-blur-md ${hideChrome ? 'border border-transparent' : 'border border-white/[0.07]'}`} style={{ bottom: overlayBottom }}>
                        {(['auto', '16:9', '9:16', '4:3', '3:4', '2.39:1'] as const).map((ratio) => (
                            <button key={ratio} onClick={() => actions.setAspectRatio(ratio)} className={`rounded-md px-2 py-1 text-[9px] transition ${state.aspectRatio === ratio ? 'bg-white/[0.12] text-white' : 'text-zinc-500 hover:text-zinc-200'}`}>{ratio === 'auto' ? 'Auto' : ratio}</button>
                        ))}
                        <button
                            type="button"
                            title={tUi("构图辅助线：关 / 三分 / 中心")}
                            onClick={() => {
                                const current: CompositionGuide = state.settings.compositionGuides ?? 'off';
                                const next: CompositionGuide = current === 'off' ? 'thirds' : current === 'thirds' ? 'center' : 'off';
                                actions.updateSettings({ compositionGuides: next });
                            }}
                            className={`ml-1 rounded-md px-2 py-1 text-[9px] transition ${(state.settings.compositionGuides ?? 'off') !== 'off' ? 'bg-white/[0.12] text-white' : 'text-zinc-500 hover:text-zinc-200'}`}
                        >
                            {(state.settings.compositionGuides ?? 'off') === 'thirds' ? tUi("三分") : (state.settings.compositionGuides ?? 'off') === 'center' ? tUi("中心") : tUi("构图")}
                        </button>
                    </div>
                )}
                {viewportReady && standingModelsReady && !splitPreview && (
                    <div
                        data-director-monitor
                        className={`pointer-events-auto absolute right-4 z-30 flex flex-col rounded-xl bg-[#090909]/95 backdrop-blur-md ${hideChrome ? 'border border-transparent' : 'border border-white/[0.12]'}`}
                        style={{ right: 16 + monitorDrag.x, bottom: overlayBottom + monitorDrag.y, width: monitorSize.w, maxWidth: 'calc(100% - 32px)', height: monitorCollapsed ? 40 : monitorSize.h }}
                    >
                        <div
                            className="flex h-10 shrink-0 cursor-move select-none items-center justify-between px-2"
                            onPointerDown={startMonitorDrag}
                        >
                            <div className="flex h-7 items-center rounded-md border border-white/[0.08] bg-white/[0.045]">
                                <GripVertical size={12} className="ml-1.5 text-zinc-600" />
                                <details
                                    ref={monitorMenuRef}
                                    className="relative"
                                    onPointerDown={(event) => event.stopPropagation()}
                                    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) event.currentTarget.open = false; }}
                                    onKeyDown={(event) => {
                                        if (event.key === 'Escape') {
                                            event.stopPropagation();
                                            event.currentTarget.open = false;
                                            event.currentTarget.querySelector('summary')?.focus();
                                        }
                                    }}
                                >
                                    <summary aria-label={tUi("机位操作")} className="flex h-7 cursor-pointer list-none items-center gap-1.5 px-2 text-[10px] font-medium text-zinc-200 [&::-webkit-details-marker]:hidden">
                                        {tUi("机位")}<ChevronDown size={11} className="text-zinc-500" />
                                    </summary>
                                    <div className="absolute bottom-full left-0 z-50 mb-2 w-44 rounded-lg border border-white/[0.1] bg-[#171717] p-1 shadow-xl" onClick={() => monitorMenuRef.current?.removeAttribute('open')}>
                                        <div className="truncate px-2 py-2 text-[9px] text-zinc-500">{currentCamera?.name ?? tUi("机位预览")} · FOV {Math.round(currentCamera?.fov ?? 45)}° · {state.aspectRatio}</div>
                                        <button onClick={() => { if (state.selectedId) viewportRef.current?.focusObject(state.selectedId); }} className="flex h-8 w-full items-center rounded-md px-2 text-[11px] text-zinc-300 hover:bg-white/[0.06]">{tUi("聚焦选中")}</button>
                                        <button onClick={alignCameraToSelected} className="flex h-8 w-full items-center rounded-md px-2 text-[11px] text-zinc-300 hover:bg-white/[0.06]">{tUi("对准")}</button>
                                        <button onClick={applyDirectorViewToCamera} className="flex h-8 w-full items-center rounded-md px-2 text-[11px] text-zinc-300 hover:bg-white/[0.06]" title={tUi("用当前导演视角覆盖选中机位")}>{tUi("覆盖机位")}</button>
                                        <button onClick={addCameraAtCurrentView} className="flex h-8 w-full items-center rounded-md px-2 text-[11px] text-zinc-300 hover:bg-white/[0.06]" title={tUi("以当前导演视角新增一台机位")}>{tUi("加机位")}</button>
                                    </div>
                                </details>
                            </div>
                            <button type="button" aria-expanded={!monitorCollapsed} aria-label={monitorCollapsed ? tUi("展开机位预览") : tUi("收起机位预览")} onPointerDown={(event) => event.stopPropagation()} onClick={() => setMonitorCollapsed((value) => !value)} className="grid h-7 w-7 cursor-pointer place-items-center rounded-md border border-white/[0.08] bg-white/[0.045] text-zinc-500 hover:bg-white/[0.08] hover:text-zinc-200">
                                {monitorCollapsed ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
                            </button>
                        </div>
                        <div hidden={monitorCollapsed} className="relative min-h-0 flex-1 overflow-hidden rounded-b-[11px] bg-[#050509]">
                            {previewCamera ? <canvas ref={pipPreviewCanvasRef} className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-[9px] text-zinc-600">{tUi("无可用机位")}</div>}
                            <span className="pointer-events-none absolute bottom-1.5 left-1.5 h-2 w-2 border-b border-l border-white/40" />
                        </div>
                        <div
                            hidden={monitorCollapsed}
                            className="absolute bottom-0 right-0 h-4 w-4 cursor-se-resize"
                            onPointerDown={startMonitorResize}
                        />
                    </div>
                )}
                <TimelineBar collapsed={timelineCollapsed} onToggleCollapsed={() => setTimelineCollapsed(value => !value)} timeline={timeline} frame={frame} totalFrames={totalFrames} playing={playing} objects={state.objects} activeCameraId={activeTimelineCamId} selectedObjectId={selectedObject?.id ?? null} height={timelineHeight} onFrame={(f) => { setFrame(f); frameRef.current = f; applyFrame(f, activeTimelineCamId); }} onTogglePlay={() => { if (!playing) { if (frameRef.current >= workAreaEnd) frameRef.current = workAreaStart; setFrame(Math.floor(frameRef.current)); } setPlaying((p) => !p); }} onJumpKeyframe={jumpPlayhead} onMoveKeyframe={(kind, id, fr) => (kind === 'camera' ? actions.moveCameraKeyframe(id, fr) : actions.moveObjectKeyframe(id, fr))} onDeleteKeyframe={(kind, id) => (kind === 'camera' ? actions.deleteCameraKeyframe(id) : actions.deleteObjectKeyframe(id))} onDeleteKeyframes={(items) => items.forEach((item) => item.kind === 'camera' ? actions.deleteCameraKeyframe(item.id) : actions.deleteObjectKeyframe(item.id))} onToggleChannel={toggleChannel} onUpdateObject={updateObjectAndAutoKey} onSetParent={actions.setObjectParent} onUpdateAnimationClip={(id, clipPatch) => actions.setTimeline({ characterAnimationClips: (timeline.characterAnimationClips ?? []).map((clip) => clip.id === id ? { ...clip, ...clipPatch } : clip) })} onDeleteAnimationClip={(id) => { setSelectedAnimationClipId((current) => current === id ? null : current); actions.setTimeline({ characterAnimationClips: (timeline.characterAnimationClips ?? []).filter((clip) => clip.id !== id) }); }} selectedAnimationClipId={selectedAnimationClipId} onSelectAnimationClip={setSelectedAnimationClipId} onResizeHeight={setTimelineHeightUser} onSelectObject={actions.select} onToggleVisible={actions.toggleObjectVisible} onSetLayerSpan={(id, inFrame, outFrame, keyDelta = 0, clipId) => actions.setLayerSpan(id, inFrame, outFrame, totalFrames, keyDelta, clipId)} onExportFrames={exportFrames} onExportVideo={exportVideo} exporting={exporting} exportAbstractCharacters={state.settings.exportAbstractCharacters === true} onToggleExportAbstract={() => actions.updateSettings({ exportAbstractCharacters: state.settings.exportAbstractCharacters !== true })} onCopyKeyframes={copyKeyframes} onPasteKeyframes={pasteKeyframes} autoKeyframe={state.settings.autoKeyframe === true} onToggleAutoKeyframe={() => actions.updateSettings({ autoKeyframe: state.settings.autoKeyframe !== true })} onChange={(patch) => {
                    if (patch.durationSeconds != null || patch.fps != null) {
                        const fps = patch.fps ?? timeline.fps ?? 24;
                        const seconds = patch.durationSeconds ?? timeline.durationSeconds ?? 15;
                        const nextLast = Math.max(0, Math.round(seconds * fps) - 1);
                        patch.workAreaStart = Math.min(workAreaStart, nextLast);
                        patch.workAreaEnd = Math.min(Math.max(workAreaEnd, workAreaStart), nextLast);
                    }
                    actions.setTimeline(patch);
                }} />
            </div>
            <PropertiesPanel selectedObject={selectedObject} objects={state.objects} settings={state.settings} aspectRatio={state.aspectRatio} shots={state.shots ?? []} activeShotId={state.activeShotId ?? null} onSelectObject={(id) => { setSelectedAnimationClipId(null); actions.select(id); }} onUpdateObject={updateObjectAndAutoKey} onUpdateSettings={actions.updateSettings} onAddShot={actions.addShot} onDuplicateShot={actions.duplicateShot} onRenameShot={actions.renameShot} onDeleteShot={actions.deleteShot} onSelectShot={actions.selectShot} activeShot={activeShot} onUpdateShotReference={actions.updateShotReference} onDeleteScreenshot={actions.deleteScreenshot} onClearScreenshots={actions.clearScreenshots} onCaptureScreenshot={captureScreenshot} cameraPreviewCanvasRef={panelPreviewCanvasRef} onFocusObject={(id) => viewportRef.current?.focusObject(id)} onAlignCameraToSelected={alignCameraToSelected} onSendScreenshotToCanvas={onSendScreenshotToCanvas} onStartObjectPath={startObjectPath} />
            </div>
            </div>
            {smartBuildOpen && <SmartBuildPanel apiConfigs={apiConfigs} chatModel={chatModel} globalApiKey={globalApiKey}
                onSendImage={onSendScreenshotToCanvas} onSendMedia={onSendMediaToCanvas}
                scene={exportDirector3DPersistedState(state)} onClose={() => setSmartBuildOpen(false)}
                onApply={scene => {
                    setPlaying(false); setFrame(0); setIsolatedId(null); setPathDraft(null); setObjectPathDraft(null);
                    setCharacterControlOn(false); setSelectedAnimationClipId(null); setSplitPreview(false);
                    if (scene.timeline?.keyframes.length) setWorkspaceChrome('preview');
                    actions.replaceScene(scene);
                    onSceneChange?.(scene);
                }} />}
            <DirectorHelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
        </div>
    );
};

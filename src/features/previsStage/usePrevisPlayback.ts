import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { Viewport3DHandle } from '../director3d/components/Viewport3D';
import { isCameraChannelOn, sampleDirectedCamera, sampleObjectChannel } from '../director3d/timelineChannels';
import { sampleCharacterAnimation } from '../director3d/characterAnimationTimeline';
import { cameraAtFrame } from '../director3d/sceneVisibility';
import type { CameraObject, CharacterPoseAdjust, DirectorTimeline, SceneObject, Vec3 } from '../director3d/types';

type StateLike = { objects: SceneObject[]; selectedId: string | null; timeline?: DirectorTimeline };
type Options = {
    viewportRef: RefObject<Viewport3DHandle | null>;
    stateRef: RefObject<StateLike>;
    timeline: DirectorTimeline;
    totalFrames: number;
    /** 静止时把采样值写回场景（transient），让 gizmo 与面板看到的是当前帧 */
    writeBack: (id: string, patch: Partial<SceneObject>) => void;
};

const near = (a: Vec3, b: Vec3) => Math.abs(a[0] - b[0]) < 0.0008 && Math.abs(a[1] - b[1]) < 0.0008 && Math.abs(a[2] - b[2]) < 0.0008;
const round = (v: Vec3): Vec3 => [Number(v[0].toFixed(3)), Number(v[1].toFixed(3)), Number(v[2].toFixed(3))];

/** 时间线播放：按帧求镜头机位、物体路径与角色动作，并驱动视口。 */
export function usePrevisPlayback({ viewportRef, stateRef, timeline, totalFrames, writeBack }: Options) {
    const [frame, setFrameState] = useState(0);
    const [playing, setPlaying] = useState(false);
    const frameRef = useRef(0);
    const playingRef = useRef(false);
    const releaseRef = useRef(0);
    /** 正在播放走路循环的角色；停下或暂停时还原它们的静态姿势 */
    const walkingRef = useRef(new Set<string>());
    const lastFrame = Math.max(0, totalFrames - 1);
    /** 写回场景要等下一次渲染才生效；先用叠加姿态定住机位，两帧后（场景已更新）再撤掉。 */
    const releaseOverlaySoon = useCallback(() => {
        cancelAnimationFrame(releaseRef.current);
        releaseRef.current = requestAnimationFrame(() => {
            releaseRef.current = requestAnimationFrame(() => { if (!playingRef.current) viewportRef.current?.clearPlayback(); });
        });
    }, [viewportRef]);
    useEffect(() => () => cancelAnimationFrame(releaseRef.current), []);

    /** live=false 时只改视口显示（播放、截帧），不写回场景 */
    const applyFrame = useCallback((value: number, live = !playingRef.current) => {
        const viewport = viewportRef.current;
        const state = stateRef.current;
        if (!viewport || !state || viewport.isGizmoDragging()) return null;
        const objects = state.objects;
        const camera = cameraAtFrame(objects, value, totalFrames);
        let pose: { position: Vec3; lookAt: Vec3; fov: number } | null = null;
        if (camera) {
            pose = sampleDirectedCamera(timeline, camera, objects, value);
            const constrained = Boolean(camera.followTargetId || camera.lookAtMode === 'target');
            const keyed = isCameraChannelOn(timeline, camera.id, 'position') || isCameraChannelOn(timeline, camera.id, 'lookAt') || isCameraChannelOn(timeline, camera.id, 'fov');
            if (live && keyed && !constrained) {
                const patch: Partial<CameraObject> = {};
                if (!near(pose.position, camera.position)) patch.position = round(pose.position);
                if (!near(pose.lookAt, camera.lookAt)) patch.lookAt = round(pose.lookAt);
                if (Math.abs(pose.fov - camera.fov) > 0.05) patch.fov = Number(pose.fov.toFixed(1));
                if (Object.keys(patch).length) {
                    writeBack(camera.id, patch as Partial<SceneObject>);
                    // 直接 clearPlayback 会把机位同步到还没更新的旧位置，画面上就是“偏一下再还原”。
                    viewport.applyPlaybackFrame(camera.id, pose.position, pose.lookAt, pose.fov);
                    releaseOverlaySoon();
                } else {
                    cancelAnimationFrame(releaseRef.current);
                    viewport.clearPlayback();
                }
            } else if (!live || constrained) { cancelAnimationFrame(releaseRef.current); viewport.applyPlaybackFrame(camera.id, pose.position, pose.lookAt, pose.fov); }
            else viewport.clearPlayback();
        } else viewport.clearPlayback();
        const fps = timeline.fps || 24;
        const clips = timeline.characterAnimationClips ?? [];
        const walking = new Set<string>();
        for (const id of new Set((timeline.objectKeyframes ?? []).map(k => k.objectId))) {
            const sample = sampleObjectChannel(timeline, id, value);
            const object = objects.find(o => o.id === id);
            if (!sample || !object) { viewport.clearObjectPlayback(id); continue; }
            const scale = 'scale' in object && object.scale ? object.scale : [1, 1, 1] as Vec3;
            const position = sample.position ?? object.position;
            let rotation = sample.rotation ?? object.rotation;
            // 播放中角色沿路径移动时：没有手动 K 姿势、也没有动作库片段，就自动播走路/跑步循环并面朝前进方向。
            if (!live && object.kind === 'character' && sample.position && !sample.hasPose && !sampleCharacterAnimation(clips, id, value, fps)) {
                const ahead = sampleObjectChannel(timeline, id, value + 1)?.position ?? sample.position;
                const behind = sampleObjectChannel(timeline, id, Math.max(0, value - 1))?.position ?? sample.position;
                const dx = ahead[0] - behind[0];
                const dz = ahead[2] - behind[2];
                const span = (value + 1 - Math.max(0, value - 1)) / fps;
                const speed = Math.hypot(dx, dz) / Math.max(span, 1e-3);
                if (speed > 0.15) {
                    if (!sample.rotation) rotation = [object.rotation[0], Number((Math.atan2(dx, dz) * 180 / Math.PI).toFixed(2)), object.rotation[2]];
                    // 截缩略图也走 live=false，但只有真正在播放时才放走路循环，暂停后不会原地踏步。
                    if (playingRef.current) walking.add(id);
                    if (playingRef.current && !walkingRef.current.has(id)) viewport.applyCharacterPose(id, speed > 2.8 ? 'run' : 'walk', object.poseAdjust as CharacterPoseAdjust, object.bonePoses);
                }
            }
            const nextScale = sample.scale ?? scale;
            const opacity = sample.opacity ?? object.opacity ?? 1;
            if (live) {
                const patch: Partial<SceneObject> = {};
                if (sample.position && !near(sample.position, object.position)) (patch as { position: Vec3 }).position = round(sample.position);
                if (sample.rotation && !near(sample.rotation, object.rotation)) (patch as { rotation: Vec3 }).rotation = round(sample.rotation);
                if (sample.scale && !near(sample.scale, scale)) (patch as { scale: Vec3 }).scale = round(sample.scale);
                if (Object.keys(patch).length) writeBack(id, patch);
                viewport.applyAuthoredTransform(id, position, rotation, nextScale, opacity);
            } else viewport.applyObjectPlayback(id, position, rotation, nextScale, opacity);
            if (sample.hasPose && object.kind === 'character') {
                viewport.applyCharacterPose(id, sample.pose ?? object.pose, (sample.poseAdjust ?? object.poseAdjust) as CharacterPoseAdjust, sample.bonePoses ?? object.bonePoses);
            }
        }
        for (const id of walkingRef.current) if (!walking.has(id)) viewport.clearCharacterPose(id);
        walkingRef.current = walking;
        // 视口一次只驱动一个角色的动作库片段：优先选中角色，其次当前有片段的角色。
        const characters = objects.filter(o => o.kind === 'character');
        const preferred = [characters.find(o => o.id === state.selectedId), ...characters].find(o => o && sampleCharacterAnimation(clips, o.id, value, fps));
        const animation = preferred ? sampleCharacterAnimation(clips, preferred.id, value, fps) : null;
        if (preferred && animation) viewport.applyCharacterAnimationFrame(preferred.id, animation.clip.animationId, animation.timeSeconds, animation.clip.mode);
        else viewport.clearCharacterAnimation();
        return camera ? { cameraId: camera.id, pose } : null;
    }, [viewportRef, stateRef, timeline, totalFrames, writeBack, releaseOverlaySoon]);

    const setFrame = useCallback((value: number) => {
        const next = Math.max(0, Math.min(lastFrame, Math.round(value)));
        frameRef.current = next;
        setFrameState(next);
    }, [lastFrame]);

    useEffect(() => { playingRef.current = playing; }, [playing]);
    useEffect(() => { applyFrame(frame); }, [frame, applyFrame]);
    useEffect(() => {
        if (!playing) return;
        let raf = 0;
        let last = performance.now();
        const tick = (now: number) => {
            frameRef.current += ((now - last) / 1000) * (timeline.fps || 24);
            last = now;
            if (frameRef.current >= lastFrame) {
                if (timeline.loop) frameRef.current = 0;
                else { frameRef.current = lastFrame; setPlaying(false); }
            }
            setFrameState(Math.floor(frameRef.current));
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [playing, lastFrame, timeline.fps, timeline.loop]);

    const togglePlay = useCallback(() => {
        if (!playingRef.current && frameRef.current >= lastFrame) setFrame(0);
        setPlaying(value => !value);
    }, [lastFrame, setFrame]);

    return { frame, frameRef, playing, setPlaying, setFrame, togglePlay, applyFrame, playingRef };
}

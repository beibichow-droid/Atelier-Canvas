import type { CameraPathDraft, CameraPathMode, ObjectPathDraft, Vec3 } from './types';

export type PathDrawGesture = {
    type: 'down' | 'move' | 'up';
    ground: Vec3;
    clientY: number;
    startClientY: number;
};

export const liftY = (startClientY: number, clientY: number, pixelsPerMeter = 48) =>
    Math.max(0.05, (startClientY - clientY) / pixelsPerMeter);

export const liftedPoint = (ground: Vec3, startClientY: number, clientY: number): Vec3 =>
    [ground[0], liftY(startClientY, clientY), ground[2]];

export const initialDraft = (mode: CameraPathMode): CameraPathDraft => ({
    mode,
    step: mode === 'free' ? 'draw_target' : 'place',
    targetPoints: [],
    cameraPoints: [],
    hoverPoint: null,
});

const drawingPoints = (draft: CameraPathDraft) => (
    draft.step === 'draw_target' ? draft.targetPoints : draft.cameraPoints
);

export const canAdvance = (draft: CameraPathDraft) => {
    if (draft.step === 'place') return Boolean(draft.hoverPoint) || (draft.mode === 'fixed_camera' ? draft.cameraPoints.length === 1 : draft.targetPoints.length === 1);
    if (draft.step === 'draw_target' || draft.step === 'draw_camera') return drawingPoints(draft).length >= 2;
    return draft.step === 'review';
};

export const advanceDraft = (draft: CameraPathDraft): CameraPathDraft => {
    if (draft.step === 'place') {
        const placed = draft.hoverPoint
            ?? (draft.mode === 'fixed_camera' ? draft.cameraPoints[0] : draft.targetPoints[0]);
        if (!placed) return draft;
        if (draft.mode === 'fixed_camera') {
            return { ...draft, step: 'draw_target', cameraPoints: [placed], hoverPoint: null };
        }
        return { ...draft, step: 'draw_camera', targetPoints: [placed], hoverPoint: null };
    }
    if (draft.step === 'draw_target') {
        if (draft.targetPoints.length < 2) return draft;
        return { ...draft, step: draft.mode === 'fixed_camera' ? 'review' : 'draw_camera', hoverPoint: null };
    }
    if (draft.step === 'draw_camera') {
        if (draft.cameraPoints.length < 2) return draft;
        return { ...draft, step: 'review', hoverPoint: null };
    }
    return draft;
};

export const applyPathGesture = (draft: CameraPathDraft, gesture: PathDrawGesture): CameraPathDraft => {
    const point = liftedPoint(gesture.ground, gesture.startClientY, gesture.clientY);
    if (draft.step === 'place') {
        if (gesture.type === 'down' || gesture.type === 'move') return { ...draft, hoverPoint: point };
        if (gesture.type === 'up') {
            if (draft.mode === 'fixed_camera') return { ...draft, cameraPoints: [point], hoverPoint: point };
            return { ...draft, targetPoints: [point], hoverPoint: point };
        }
        return draft;
    }
    if (draft.step !== 'draw_target' && draft.step !== 'draw_camera') return draft;
    const key = draft.step === 'draw_target' ? 'targetPoints' : 'cameraPoints';
    if (gesture.type === 'down' || gesture.type === 'move') return { ...draft, hoverPoint: point };
    if (gesture.type === 'up') {
        const current = draft[key];
        const last = current[current.length - 1];
        const nextPoints = last && Math.hypot(point[0] - last[0], point[1] - last[1], point[2] - last[2]) < 0.05
            ? current
            : [...current, point];
        return { ...draft, [key]: nextPoints, hoverPoint: null };
    }
    return draft;
};

export const initialObjectDraft = (objectId: string): ObjectPathDraft => ({
    objectId,
    points: [],
    hoverPoint: null,
});

export const applyObjectPathGesture = (draft: ObjectPathDraft, gesture: PathDrawGesture): ObjectPathDraft => {
    const point = liftedPoint(gesture.ground, gesture.startClientY, gesture.clientY);
    if (gesture.type === 'down' || gesture.type === 'move') return { ...draft, hoverPoint: point };
    if (gesture.type === 'up') {
        const last = draft.points[draft.points.length - 1];
        const nextPoints = last && Math.hypot(point[0] - last[0], point[1] - last[1], point[2] - last[2]) < 0.05
            ? draft.points
            : [...draft.points, point];
        return { ...draft, points: nextPoints, hoverPoint: null };
    }
    return draft;
};

export const canConfirmObjectPath = (draft: ObjectPathDraft) => draft.points.length >= 2;

export const objectDraftHint = (draft: ObjectPathDraft) => (
    draft.points.length < 2
        ? `已添加 ${draft.points.length} 个点 · 在地面点击加点，按住上拖改高度`
        : `已添加 ${draft.points.length} 个点 · 双击或点确认写入时间轴`
);

export const draftHint = (draft: CameraPathDraft) => {
    const count = draft.step === 'draw_target'
        ? draft.targetPoints.length
        : draft.step === 'draw_camera'
            ? draft.cameraPoints.length
            : draft.hoverPoint ? 1 : 0;
    if (draft.step === 'place') {
        return draft.mode === 'fixed_camera'
            ? '在地面点击放置固定机位，按住上拖可抬高'
            : '在地面点击放置固定注视点，按住上拖可抬高';
    }
    if (draft.step === 'draw_target') return `已添加 ${count} 个点 · 在地面点击画注视点，两点后点下一步`;
    if (draft.step === 'draw_camera') {
        return draft.mode === 'free'
            ? `已添加 ${count} 个点 · 在地面点击画机位路径，两点后点下一步`
            : `已添加 ${count} 个点 · 在地面点击画机位路径，两点后点下一步`;
    }
    return '检查导演视角和机位视角。确认后才会写入时间轴。';
};

/** 把逐帧烘焙的轨迹抽成少量可拖动的控制点：去掉重复点，按弧长均匀取样，首尾必留。 */
export const controlPointsFrom = (points: Vec3[], max = 8): Vec3[] => {
    const unique: Vec3[] = [];
    for (const point of points) {
        const last = unique[unique.length - 1];
        if (!last || Math.hypot(point[0] - last[0], point[1] - last[1], point[2] - last[2]) > 0.01) unique.push(point);
    }
    if (unique.length <= max) return unique.map(p => [...p] as Vec3);
    const lengths = [0];
    for (let i = 1; i < unique.length; i += 1) {
        const [a, b] = [unique[i - 1], unique[i]];
        lengths.push(lengths[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
    }
    const total = lengths[lengths.length - 1];
    const picked: Vec3[] = [];
    let cursor = 0;
    for (let k = 0; k < max; k += 1) {
        const target = total * k / (max - 1);
        while (cursor < lengths.length - 1 && lengths[cursor] < target) cursor += 1;
        const best = cursor > 0 && target - lengths[cursor - 1] < lengths[cursor] - target ? cursor - 1 : cursor;
        const point = [...unique[best]] as Vec3;
        const prev = picked[picked.length - 1];
        if (!prev || prev.some((v, i) => v !== point[i])) picked.push(point);
    }
    return picked;
};

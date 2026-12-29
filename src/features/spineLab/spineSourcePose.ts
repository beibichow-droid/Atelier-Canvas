import { MixBlend, MixDirection, Physics, type Skeleton } from '@esotericsoftware/spine-webgl';
import { spineKeyAt, type SpineClip, type SpineKey } from './spineLab';

/** Imported curves, meshes and constraints remain intact; editor tracks adjust local bone transforms. */
export function applySpineSourcePose(rig: Skeleton, name: string | undefined, time: number, tracks?: SpineClip['tracks']) {
    rig.setToSetupPose();
    if (name) rig.data.findAnimation(name)?.apply(rig, -1, time, false, [], 1, MixBlend.replace, MixDirection.mixIn);
    for (const [id, keys] of Object.entries(tracks || {})) {
        const bone = rig.bones[Number(id.replace(/^source-bone-/, ''))]; if (!bone || !keys.length) continue;
        const key = spineKeyAt(keys, time); bone.x += key.x; bone.y += key.y; bone.rotation += key.angle;
    }
    rig.updateWorldTransform(Physics.reset);
}

export function spineSourceDragKey(key: SpineKey, matrix: { a: number; b: number; c: number; d: number }, dx: number, dy: number): SpineKey {
    const det = matrix.a * matrix.d - matrix.b * matrix.c;
    if (Math.abs(det) < 1e-8) return key;
    return { ...key, x: key.x + (dx * matrix.d - dy * matrix.b) / det, y: key.y + (dy * matrix.a - dx * matrix.c) / det };
}

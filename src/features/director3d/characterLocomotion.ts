import * as THREE from 'three';

export type CharacterGait = 'idle' | 'walk' | 'run' | 'crouch';

export interface CharacterLocomotion {
    mixer: THREE.AnimationMixer;
    idle: THREE.AnimationAction | null;
    walk: THREE.AnimationAction;
    run: THREE.AnimationAction;
    crouch: THREE.AnimationAction | null;
    crouchHoldTime: number;
    current: CharacterGait;
}

const HIP_POSITION = /hips\.position$/i;

export const stripRootMotion = (clip: THREE.AnimationClip) => {
    const next = clip.clone();
    next.tracks = next.tracks.map((track) => {
        if (!HIP_POSITION.test(track.name)) return track;
        const cloned = track.clone();
        const values = cloned.values;
        for (let i = 0; i < values.length; i += 3) {
            values[i] = 0;
            values[i + 2] = 0;
        }
        return cloned;
    });
    return next;
};

const firstClip = (root: THREE.Object3D | null | undefined) => (
    (root?.animations ?? []).find((clip) => clip.tracks.length > 0 && clip.duration > 0.05) ?? null
);

export const createCharacterLocomotion = (
    model: THREE.Object3D,
    runSource: THREE.Object3D,
    idleSource?: THREE.Object3D | null,
): CharacterLocomotion | null => {
    const runRaw = firstClip(runSource);
    if (!runRaw) return null;
    const inPlace = stripRootMotion(runRaw);
    const walkClip = inPlace.clone();
    walkClip.name = 'locomotion-walk';
    const runClip = inPlace.clone();
    runClip.name = 'locomotion-run';
    const mixer = new THREE.AnimationMixer(model);
    const walk = mixer.clipAction(walkClip);
    const run = mixer.clipAction(runClip);
    walk.setLoop(THREE.LoopRepeat, Infinity);
    run.setLoop(THREE.LoopRepeat, Infinity);
    walk.timeScale = 0.58;
    run.timeScale = 1.12;
    walk.enabled = true;
    run.enabled = true;
    const idleRaw = firstClip(idleSource ?? null);
    const idle = idleRaw && idleRaw.duration > 0.35
        ? mixer.clipAction(stripRootMotion(idleRaw))
        : null;
    if (idle) {
        idle.setLoop(THREE.LoopRepeat, Infinity);
        idle.enabled = true;
        idle.play();
    }
    return { mixer, idle, walk, run, crouch: null, crouchHoldTime: 0, current: 'idle' };
};

export const attachCrouchClip = (locomotion: CharacterLocomotion, crouchSource: THREE.Object3D, holdFraction = 0.68) => {
    if (locomotion.crouch) return true;
    const raw = (crouchSource.animations ?? []).find((clip) => clip.tracks.length > 0 && clip.duration > 0) ?? null;
    if (!raw) return false;
    const clip = stripRootMotion(raw);
    clip.name = 'locomotion-crouch';
    const action = locomotion.mixer.clipAction(clip);
    action.enabled = true;
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.paused = true;
    locomotion.crouch = action;
    locomotion.crouchHoldTime = clip.duration * holdFraction;
    return true;
};

export const attachIdleClip = (locomotion: CharacterLocomotion, idleSource: THREE.Object3D) => {
    if (locomotion.idle) return true;
    const raw = firstClip(idleSource);
    if (!raw || raw.duration <= 0.35) return false;
    const action = locomotion.mixer.clipAction(stripRootMotion(raw));
    action.enabled = true;
    action.setLoop(THREE.LoopRepeat, Infinity);
    locomotion.idle = action;
    return true;
};

export const holdCrouchPose = (locomotion: CharacterLocomotion) => {
    const action = locomotion.crouch;
    if (!action) return false;
    if (locomotion.current !== 'crouch') {
        locomotion.walk.stop();
        locomotion.run.stop();
        locomotion.idle?.stop();
        action.enabled = true;
        action.reset();
        action.paused = true;
        action.setEffectiveWeight(1);
        action.time = locomotion.crouchHoldTime;
        action.play();
        locomotion.current = 'crouch';
    }
    locomotion.mixer.update(0);
    return true;
};

export const fadeCharacterGait = (locomotion: CharacterLocomotion, gait: CharacterGait, duration = 0.16) => {
    const actionOf = (value: CharacterGait) => (
        value === 'idle'
            ? locomotion.idle
            : value === 'walk'
                ? locomotion.walk
                : value === 'run'
                    ? locomotion.run
                    : locomotion.crouch
    );
    const next = actionOf(gait);
    if (locomotion.current === gait && next?.isRunning()) return;
    const previous = actionOf(locomotion.current);
    if (previous && previous !== next) previous.fadeOut(duration);
    if (next) {
        if (!next.isRunning()) next.reset();
        next.paused = false;
        next.fadeIn(duration).play();
    }
    locomotion.current = gait;
};

export const stopCharacterLocomotion = (locomotion: CharacterLocomotion | null | undefined) => {
    if (!locomotion) return;
    locomotion.mixer.stopAllAction();
    locomotion.current = 'idle';
};

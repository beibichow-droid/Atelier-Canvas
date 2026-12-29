import type { CharacterPoseAdjust, PosePreset } from './types';

export const POSE_PRESET_LABELS: Record<PosePreset, string> = {
    stand: '站立',
    t: 'T型',
    walk: '行走',
    run: '跑步',
    sit: '坐姿',
    squat: '蹲下',
    'single-knee': '单膝跪',
    'double-knee': '双膝跪',
    akimbo: '叉腰',
    think: '思考',
    wave: '招手',
    reach: '伸手',
};

export const POSE_PRESETS = Object.keys(POSE_PRESET_LABELS) as PosePreset[];

export const isLocomotionPose = (pose?: string | null): pose is 'walk' | 'run' | 'squat' => (
    pose === 'walk' || pose === 'run' || pose === 'squat'
);

export interface LimbPose {
    leftArm: [number, number, number];
    rightArm: [number, number, number];
    leftForearm: [number, number, number];
    rightForearm: [number, number, number];
    leftLeg: [number, number, number];
    rightLeg: [number, number, number];
    leftShin: [number, number, number];
    rightShin: [number, number, number];
    body: [number, number, number];
    head: [number, number, number];
}

const d = (x = 0, y = 0, z = 0): [number, number, number] => [
    (x * Math.PI) / 180,
    (y * Math.PI) / 180,
    (z * Math.PI) / 180,
];

export const POSE_LIMBS: Record<PosePreset, LimbPose> = {
    stand: { leftArm: d(8, 0, 12), rightArm: d(8, 0, -12), leftForearm: d(), rightForearm: d(), leftLeg: d(), rightLeg: d(), leftShin: d(), rightShin: d(), body: d(), head: d() },
    t: { leftArm: d(0, 0, 86), rightArm: d(0, 0, -86), leftForearm: d(), rightForearm: d(), leftLeg: d(), rightLeg: d(), leftShin: d(), rightShin: d(), body: d(), head: d() },
    walk: { leftArm: d(-32, 0, 10), rightArm: d(34, 0, -10), leftForearm: d(18), rightForearm: d(8), leftLeg: d(28), rightLeg: d(-22), leftShin: d(-18), rightShin: d(24), body: d(4), head: d(-3) },
    run: { leftArm: d(-58, 0, 18), rightArm: d(55, 0, -18), leftForearm: d(72), rightForearm: d(68), leftLeg: d(46), rightLeg: d(-42), leftShin: d(-34), rightShin: d(58), body: d(10), head: d(-7) },
    sit: { leftArm: d(10, 0, 14), rightArm: d(10, 0, -14), leftForearm: d(8), rightForearm: d(8), leftLeg: d(76), rightLeg: d(76), leftShin: d(-72), rightShin: d(-72), body: d(-6), head: d() },
    squat: { leftArm: d(28, 0, 18), rightArm: d(28, 0, -18), leftForearm: d(20), rightForearm: d(20), leftLeg: d(66), rightLeg: d(66), leftShin: d(-92), rightShin: d(-92), body: d(18), head: d(-10) },
    'single-knee': { leftArm: d(16, 0, 14), rightArm: d(16, 0, -14), leftForearm: d(24), rightForearm: d(24), leftLeg: d(75), rightLeg: d(25), leftShin: d(-105), rightShin: d(-30), body: d(7), head: d(-5) },
    'double-knee': { leftArm: d(16, 0, 12), rightArm: d(16, 0, -12), leftForearm: d(18), rightForearm: d(18), leftLeg: d(82), rightLeg: d(82), leftShin: d(-112), rightShin: d(-112), body: d(4), head: d(-4) },
    akimbo: { leftArm: d(8, 0, 48), rightArm: d(8, 0, -48), leftForearm: d(0, 0, -62), rightForearm: d(0, 0, 62), leftLeg: d(), rightLeg: d(), leftShin: d(), rightShin: d(), body: d(), head: d() },
    think: { leftArm: d(8, 0, 16), rightArm: d(-42, 0, -28), leftForearm: d(98, 0, 8), rightForearm: d(118, 0, 18), leftLeg: d(), rightLeg: d(), leftShin: d(), rightShin: d(), body: d(0, -8), head: d(8, -12) },
    wave: { leftArm: d(12, 0, 12), rightArm: d(-110, 0, -62), leftForearm: d(5), rightForearm: d(92, 0, 18), leftLeg: d(), rightLeg: d(), leftShin: d(), rightShin: d(), body: d(), head: d(0, -8) },
    reach: { leftArm: d(8, 0, 12), rightArm: d(-82, 0, -34), leftForearm: d(5), rightForearm: d(10), leftLeg: d(8), rightLeg: d(-6), leftShin: d(), rightShin: d(), body: d(0, -8), head: d(0, -8) },
};

const zero = (): CharacterPoseAdjust => ({
    body: [0, 0, 0], torso: [0, 0, 0], head: [0, 0, 0],
    leftArm: [0, 0, 0], rightArm: [0, 0, 0], leftForearm: [0, 0, 0], rightForearm: [0, 0, 0],
    leftLeg: [0, 0, 0], rightLeg: [0, 0, 0], leftShin: [0, 0, 0], rightShin: [0, 0, 0],
});

/** Reference-like slider values shown after a preset is applied. */
export const poseAdjustForPreset = (preset: PosePreset): CharacterPoseAdjust => {
    const value = zero();
    return value;
};

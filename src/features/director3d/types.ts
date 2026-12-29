export type Vec3 = [number, number, number];

export type DirectorViewMode = 'director' | 'camera' | 'top';
export type DirectorTool = 'select' | 'move' | 'rotate' | 'scale' | 'pose';
export type TransformSpace = 'world' | 'local';
export type CompositionGuide = 'off' | 'thirds' | 'center';
export type GeometryKind = 'box' | 'sphere' | 'cylinder' | 'ring' | 'cone' | 'prism' | 'empty';
export type AspectRatio = 'auto' | '16:9' | '9:16' | '1:1' | '4:3' | '3:4' | '2.39:1';

export interface CharacterPoseAdjust {
    body: Vec3;
    torso?: Vec3;
    head: Vec3;
    leftArm: Vec3;
    rightArm: Vec3;
    leftForearm: Vec3;
    rightForearm: Vec3;
    leftLeg: Vec3;
    rightLeg: Vec3;
    leftShin: Vec3;
    rightShin: Vec3;
}

export type PosePreset =
    | 'stand'
    | 't'
    | 'walk'
    | 'run'
    | 'sit'
    | 'squat'
    | 'single-knee'
    | 'double-knee'
    | 'akimbo'
    | 'think'
    | 'wave'
    | 'reach';

export type CameraLookAtMode = 'coordinate' | 'rotation' | 'target';

export interface DirectorSceneSettings {
    scale: number;
    position: Vec3;
    rotation: Vec3;
    skyColor: string;
    showLabels: boolean;
    gridSnap: boolean;
    gaussianGroundSnap: boolean;
    showGround: boolean;
    /** 地面网格线，默认显示 */
    showGrid?: boolean;
    opacity: number;
    groundHeight: number;
    panoramaRotation: number;
    panoramaRadius: number;
    panoramaImageUrl?: string;
    // —— 参考图叠层（导演台内部图层，不进画布）——
    referenceImageUrl?: string;
    referenceOpacity?: number;
    referenceScale?: number;
    referenceRotation?: number;
    referenceInExport?: boolean;
    // —— 灯光 / 曝光 ——
    ambientIntensity?: number;
    keyIntensity?: number;
    fillIntensity?: number;
    keyAzimuth?: number;
    keyElevation?: number;
    exposure?: number;
    ambientColor?: string;
    keyColor?: string;
    fillColor?: string;
    /** IK 脚底锁定（脚部目标保持地面高度） */
    footLock?: boolean;
    /** 机位视角中旋转/推拉即改该摄像机（Lock Camera to View） */
    lockCameraToView?: boolean;
    /** 机位/物体变换松手后按当前通道逻辑自动打 K */
    autoKeyframe?: boolean;
    /** 画幅内构图辅助线 */
    compositionGuides?: CompositionGuide;
    /** 运动路径（机位/注视点/物体关键帧折线） */
    showMotionPaths?: boolean;
    /** 选中物体到地面的高度参考线 */
    showHeightLines?: boolean;
    /** 机位画幅遮罩 */
    showCanvasMask?: boolean;
    /** 导出/预览用简化人体（胶囊+头，无四肢） */
    exportAbstractCharacters?: boolean;
}

export type WorkspaceChrome = 'compose' | 'preview';
export type CameraMoveKind = 'dolly_in' | 'dolly_out' | 'crane_up' | 'crane_down' | 'arc';
export type CameraMoveDirection = 'forward' | 'backward' | 'left' | 'right' | 'up' | 'down' | 'clockwise' | 'counterclockwise';
export type CameraPathMode = 'free' | 'fixed_camera' | 'fixed_target';
export type CameraPathStep = 'place' | 'draw_target' | 'draw_camera' | 'review';

export interface CameraPathDraft {
    mode: CameraPathMode;
    step: CameraPathStep;
    targetPoints: Vec3[];
    cameraPoints: Vec3[];
    hoverPoint?: Vec3 | null;
}

export interface ObjectPathDraft {
    objectId: string;
    points: Vec3[];
    hoverPoint?: Vec3 | null;
}

export interface DirectorScreenshot {
    id: string;
    createdAt: number;
    dataUrl: string;
    cameraName: string;
}

export interface SceneObjectBase {
    id: string;
    name: string;
    kind: 'character' | 'crowd' | 'geometry' | 'camera' | 'prop' | 'light';
    /** AE 式父级：有父级时 position / rotation / scale 均为相对父级的局部变换。 */
    parentId?: string | null;
    position: Vec3;
    rotation: Vec3;
    color: string;
    opacity?: number;
    locked?: boolean;
    /** 侧边栏眼睛：false 时在 3D 视口隐藏 */
    visible?: boolean;
    /** 图层入点（含），缺省 0 */
    inFrame?: number;
    /** 图层出点（不含），缺省为时间轴总帧 */
    outFrame?: number;
    /** 时间轴图层标签色；缺省用物体 color */
    labelColor?: string;
    /** 同一物体上的时间轴片段（切断后仍是一个物体） */
    clips?: LayerClip[];
    /** 等比缩放：XYZ 联动 */
    uniformScale?: boolean;
}

export interface LayerClip {
    id: string;
    inFrame: number;
    outFrame: number;
}

export interface CharacterObject extends SceneObjectBase {
    kind: 'character';
    pose: PosePreset;
    poseAdjust?: CharacterPoseAdjust;
    /** 角色模型整体缩放（相对默认身高） */
    scale: Vec3;
    parentCrowdId?: string;
    /** 骨骼级姿态（IK 结果）：骨骼名 -> 局部四元数 [x,y,z,w] */
    bonePoses?: Record<string, number[]>;
    /** 姿势重置版本：递增会强制重建该角色模型（用于“恢复默认动作”） */
    poseRevision?: number;
    /** Mixamo 二进制 FBX（data URL）；缺省用内置站立模板 */
    fbxUrl?: string;
}

export interface CrowdObject extends SceneObjectBase {
    kind: 'crowd';
    childrenIds: string[];
}

export interface GeometryObject extends SceneObjectBase {
    kind: 'geometry';
    geometry: GeometryKind;
    scale: Vec3;
    jimengPrimitive?: import('./jimengPrimitive').JimengPrimitive;
    /** 白模分档；缺省按 color 亮度归档 */
    clayTone?: import('./clayTone').ClayTone;
}

export type PropKind = 'chair' | 'table' | 'sofa' | 'arch' | 'stairs' | 'door' | 'window' | 'tree' | 'car' | 'plant' | 'building' | 'road';

export interface PropObject extends SceneObjectBase {
    kind: 'prop';
    prop: PropKind;
    scale: Vec3;
    /** Kenney 白模 id；缺省为程序几何体 */
    modelId?: string;
    /** 外部导入的 GLB（完整材质贴图） */
    modelUrl?: string;
    /** 白模分档：主体部件用这一档，缺省 body */
    clayTone?: import('./clayTone').ClayTone;
}

export interface CameraObject extends SceneObjectBase {
    kind: 'camera';
    lookAt: Vec3;
    fov: number;
    screenshots: DirectorScreenshot[];
    followTargetId?: string | null;
    lookAtMode?: CameraLookAtMode;
    lookAtTargetId?: string | null;
}

export type LightKind = 'directional' | 'point' | 'spot';

export interface LightObject extends SceneObjectBase {
    kind: 'light';
    light: LightKind;
    intensity: number;
    distance?: number;
    decay?: number;
    angle?: number;
    penumbra?: number;
}

export type SceneObject = CharacterObject | CrowdObject | GeometryObject | CameraObject | PropObject | LightObject;

/** 单个机位条目：与场景里的一台摄像机一一对应 + 画幅（同一布景，不复制场景快照） */
export interface DirectorShot {
    id: string;
    name: string;
    cameraId: string;
    aspectRatio: AspectRatio;
    // —— 每镜头独立参考图叠层（缺省回退到场景级 settings.referenceImageUrl）——
    referenceImageUrl?: string;
    referenceOpacity?: number;
    referenceScale?: number;
    referenceRotation?: number;
    referenceInExport?: boolean;
}

export type CameraKeyframeChannel = 'position' | 'lookAt' | 'fov';
export type ObjectKeyframeChannel = 'position' | 'rotation' | 'scale' | 'opacity' | 'pose';

export interface CameraKeyframe {
    id: string;
    frame: number;
    cameraId: string;
    position: Vec3;
    lookAt: Vec3;
    fov: number;
    /** 该帧参与插值的通道；缺省表示全部（兼容旧工程） */
    channels?: CameraKeyframeChannel[];
}

export interface ObjectKeyframe {
    id: string;
    frame: number;
    objectId: string;
    position: Vec3;
    rotation: Vec3;
    scale: Vec3;
    opacity?: number;
    pose?: PosePreset;
    poseAdjust?: CharacterPoseAdjust;
    bonePoses?: Record<string, number[]>;
    /** 该帧参与插值的通道；缺省表示位移/旋转/缩放（有姿势数据时含 pose） */
    channels?: ObjectKeyframeChannel[];
}

export type CharacterAnimationPlaybackMode = 'loop' | 'once';

/** 角色动画库片段：拖动 durationFrames 会做时间伸缩；剪切后用 sourceStartSeconds 裁切源时间。 */
export interface CharacterAnimationClip {
    id: string;
    objectId: string;
    animationId: string;
    name: string;
    startFrame: number;
    durationFrames: number;
    sourceDurationSeconds: number;
    /** 源动画起点（秒），缺省 0；Ctrl+Shift+D 剪切后右半段从切开处继续。 */
    sourceStartSeconds?: number;
    mode: CharacterAnimationPlaybackMode;
}

export type TimelineInterpolation = 'linear' | 'smooth' | 'hold';

export interface DirectorTimeline {
    fps: number;
    durationSeconds: number;
    loop: boolean;
    interpolation?: TimelineInterpolation;
    keyframes: CameraKeyframe[];
    objectKeyframes?: ObjectKeyframe[];
    characterAnimationClips?: CharacterAnimationClip[];
    /** 工作区域入点（含），缺省 0 */
    workAreaStart?: number;
    /** 工作区域出点（含），缺省最后一帧 */
    workAreaEnd?: number;
}

export interface DirectorSceneDocument {
    version: 1;
    settings: DirectorSceneSettings;
    objects: SceneObject[];
    selectedId: string | null;
    viewMode: DirectorViewMode;
    aspectRatio: AspectRatio;
    /** 机位列表（与场景摄像机一一对应） */
    shots?: DirectorShot[];
    activeShotId?: string | null;
    /** 关键帧时间轴（简化版：镜头关键帧，按机位存储） */
    timeline?: DirectorTimeline;
    jimengDirector?: JimengDirectorSource;
}

export interface JimengDirectorSource {
    projectId: string;
    nodeId: string;
    versionId: string;
    savedDraftVersion: number;
    workspace: 'staging' | 'performance';
    webUrl?: string;
}

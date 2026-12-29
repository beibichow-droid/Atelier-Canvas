import { applyClayTones, clayToneFromColor } from '../clayTone';
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { createJimengPrimitive } from '../jimengPrimitive';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { enableUniversalGizmo, type UniversalGizmoHandle } from '../combinedTransformGizmo';
import { createStageGrid, STAGE_FADE_NEAR, STAGE_FADE_FAR } from '../stageGrid';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { getPropModel, getPropModelUrl } from '../propCatalog';
import { attachCrouchClip, attachIdleClip, createCharacterLocomotion, fadeCharacterGait, holdCrouchPose, stopCharacterLocomotion, stripRootMotion, type CharacterGait, type CharacterLocomotion } from '../characterLocomotion';
import { getDirectorCharacterAnimation } from '../characterAnimationLibrary';
import { POSE_LIMBS, isLocomotionPose } from '../posePresets';
import { isObjectActiveAtFrame, isObjectInIsolateSet, isObjectVisibleInScene } from '../sceneVisibility';
import type { AspectRatio, CameraKeyframe, CameraObject, CameraPathDraft, CharacterAnimationPlaybackMode, CharacterObject, CharacterPoseAdjust, CompositionGuide, DirectorSceneSettings, DirectorTool, DirectorViewMode, GeometryObject, LightObject, ObjectKeyframe, ObjectPathDraft, PosePreset, PropObject, SceneObject, TransformSpace, Vec3 } from '../types';
import { cameraRotationFromPose, sanitizeViewRollDeg } from '../cameraAim';
import { getEffectiveCanvasDpr } from '../../../utils/canvasRenderScale';
import type { PathDrawGesture } from '../pathDrawing';
import { collectScenePaths } from '../spatialPaths';
import { PATH_LAYER, applyViewLayers, scalePathMarkers, syncHeightLine, syncPathOverlay } from '../spatialPathOverlay';
import { applyPlanViewVisuals, collectPlanViewMarkers } from '../planViewPresentation';
import { PlanViewOverlay } from './PlanViewOverlay';
import type { PlanViewSnapshot } from './PlanViewOverlay';

export interface Viewport3DHandle {
    capture: () => string | null;
    /** Framed render of one camera without changing the UI's view mode or selection. */
    captureCamera: (cameraId: string, aspectRatio?: AspectRatio, pose?: { position: Vec3; lookAt: Vec3; fov: number }) => string | null;
    captureCameraPreview: (cameraId: string) => string | null;
    resetView: () => void;
    /** 当前主视图使用的相机（轴向小部件跟随它转动） */
    getViewCamera: () => THREE.Camera | null;
    getPlanViewZoom: () => number;
    rotatePlanView: (direction: 1 | -1) => void;
    zoomPlanView: (direction: 1 | -1) => void;
    resetPlanView: () => void;
    focusObject: (objectId: string) => void;
    getDirectorCamera: () => { position: Vec3; lookAt: Vec3; fov: number } | null;
    applyPlaybackFrame: (cameraId: string, position: Vec3, lookAt: Vec3, fov: number) => void;
    clearPlayback: () => void;
    applyObjectPlayback: (objectId: string, position: Vec3, rotation: Vec3, scale: Vec3, opacity?: number) => void;
    clearObjectPlayback: (objectId: string) => void;
    applyAuthoredTransform: (objectId: string, position: Vec3, rotation: Vec3, scale: Vec3, opacity?: number) => void;
    applyCharacterPose: (objectId: string, pose: string, poseAdjust: CharacterPoseAdjust, bonePoses?: Record<string, number[]>) => void;
    clearCharacterPose: (objectId: string) => void;
    applyCharacterAnimationFrame: (objectId: string, animationId: string, timeSeconds: number, mode: CharacterAnimationPlaybackMode) => void;
    clearCharacterAnimation: (objectId?: string) => void;
    isGizmoDragging: () => boolean;
    getCanvas: () => HTMLCanvasElement | null;
    frameAll: () => void;
    alignViewAxis: (axis: 'x' | 'z') => void;
    setMovementKey: (key: string, down: boolean) => void;
}

interface Viewport3DProps {
    objects: SceneObject[];
    selectedId: string | null;
    settings: DirectorSceneSettings;
    viewMode: DirectorViewMode;
    tool: DirectorTool;
    aspectRatio: AspectRatio;
    playing?: boolean;
    playheadFrame?: number;
    totalFrames?: number;
    /** 当前时间轴覆盖的机位（播放/机位视角按这段切镜头） */
    timelineCameraId?: string | null;
    onSelect: (id: string | null) => void;
    onObjectTransform: (id: string, patch: Partial<SceneObject>, transient?: boolean) => void;
    /** 点击视口空白区域时回调（用于取消选中，右侧栏展示截图记录） */
    onBlankClick?: () => void;
    /** 站立模型模板就绪且场景已重建为真实模型时回调（用于提前收起加载遮罩） */
    onStandingReady?: () => void;
    /** 视口小窗 / 右侧栏实时监看的机位 */
    livePreviewCameraId?: string | null;
    pipPreviewCanvasRef?: React.RefObject<HTMLCanvasElement | null>;
    panelPreviewCanvasRef?: React.RefObject<HTMLCanvasElement | null>;
    lockCameraToView?: boolean;
    transformSpace?: TransformSpace;
    isolatedId?: string | null;
    hideChrome?: boolean;
    controlCharacterId?: string | null;
    /** 操作模式中选中的动画库动作；仅作用于当前操控角色。 */
    characterAnimationId?: string | null;
    onControlTick?: (deltaSeconds: number, recording: boolean) => void;
    cameraKeyframes?: CameraKeyframe[];
    objectKeyframes?: ObjectKeyframe[];
    pathDraft?: CameraPathDraft | null;
    onPathGesture?: (gesture: PathDrawGesture) => void;
    objectPathDraft?: ObjectPathDraft | null;
    onObjectPathGesture?: (gesture: PathDrawGesture) => void;
    onPathFinish?: () => void;
    previewSize?: { w: number; h: number };
    /** 浮层遮住的边距；给了就让取景框避开它们居中。 */
    frameInsets?: ViewportFrameInsets | null;
    /** 分档白模：道具/几何体只保留 4 档灰，角色不受影响；灯光换成天光 + 主光 + 补光。 */
    clayMode?: boolean;
    /** 只显示这些对象的运动轨迹；null/缺省显示全部，空数组全部隐藏（草稿路径始终显示）。 */
    pathSubjectIds?: string[] | null;
    /** 路径编辑时可拖动的控制点（场景坐标）；按住拖动沿水平面移动。 */
    pathHandles?: Array<{ key: string; point: Vec3 }> | null;
    onPathHandleDrag?: (key: string, point: Vec3, done: boolean) => void;
}

interface CharacterLibraryPlayback {
    characterId: string;
    animationId: string;
    model: THREE.Object3D;
    mixer: THREE.AnimationMixer;
    action: THREE.AnimationAction;
    mode: CharacterAnimationPlaybackMode;
    timelineDriven: boolean;
}

interface TopViewObjectDrag {
    pointerId: number;
    id: string;
    mesh: THREE.Object3D;
    plane: THREE.Plane;
    offset: THREE.Vector3;
    startPosition: Vec3;
    startLookAt?: Vec3;
    lastPatch: Partial<SceneObject> | null;
}

interface TopViewCameraControlDrag {
    pointerId: number;
    id: string;
    kind: 'rotate' | 'fov-left' | 'fov-right';
    plane: THREE.Plane;
    startCamera: CameraObject;
    lastPatch: Partial<CameraObject> | null;
}

const toRad = (vec: Vec3): Vec3 => vec.map((value) => THREE.MathUtils.degToRad(value)) as Vec3;
const toDeg = (vec: Vec3): Vec3 => vec.map((value) => Number(THREE.MathUtils.radToDeg(value).toFixed(2))) as Vec3;
const snap = (value: number, step: number) => Math.round(value / step) * step;
const vecFromObject = (object: THREE.Object3D): Vec3 => [Number(object.position.x.toFixed(2)), Number(object.position.y.toFixed(2)), Number(object.position.z.toFixed(2))];
// 连续暗灰场地：1m 细线 / 10m 主线，远处柔和渐隐。
// 这些常量只影响导演视角的进入构图和地面外观，不改变对象/机位/变换交互。
const ENTRY_CAMERA_POSITION: Vec3 = [5.2, 6.6, 12];
const ENTRY_ORBIT_TARGET: Vec3 = [0, 0.8, 0];
const STAGE_GRID_SIZE = 2000;
const STAGE_GROUND_SINK = 0.001;
const TOP_VIEW_HALF_HEIGHT = 11.5;
const TOP_VIEW_CAMERA_HEIGHT = 30;
const syncTopCameraProjection = (camera: THREE.OrthographicCamera, width: number, height: number) => {
    const aspect = width / Math.max(height, 1);
    camera.left = -TOP_VIEW_HALF_HEIGHT * aspect;
    camera.right = TOP_VIEW_HALF_HEIGHT * aspect;
    camera.top = TOP_VIEW_HALF_HEIGHT;
    camera.bottom = -TOP_VIEW_HALF_HEIGHT;
    camera.updateProjectionMatrix();
};
const FEMALE_STANDING_FBX_URL = '/models/director3d/female-standing-pose.fbx';
const FEMALE_STANDING_POSE_1_FBX_URL = '/models/director3d/female-standing-pose-1.fbx';
const DRUNK_RUN_FBX_URL = '/models/director3d/drunk-run-forward.fbx';
const UNARMED_IDLE_FBX_URL = '/models/director3d/unarmed-idle-looking.fbx';
const FEMALE_CROUCH_FBX_URL = '/models/director3d/female-crouch-pose.fbx';
const FEMALE_SITTING_FBX_URL = '/models/director3d/female-sitting-pose.fbx';
const FEMALE_ACTION_FBX_URL = '/models/director3d/female-action-pose.fbx';
const MILITARY_SIGNALING_FBX_URL = '/models/director3d/military-signaling.fbx';
const KNEELING_IDLE_FBX_URL = '/models/director3d/kneeling-idle.fbx';
const THINKING_FBX_URL = '/models/director3d/thinking.fbx';
const FEMALE_AKIMBO_FBX_URL = '/models/director3d/female-akimbo-pose.fbx';
const HAND_RAISING_FBX_URL = '/models/director3d/hand-raising.fbx';
const X_BOT_FBX_URL = '/models/director3d/x-bot.fbx';
const CHARACTER_TARGET_HEIGHT = 1.35;
const CHARACTER_WALK_SPEED = 1.85;
const CHARACTER_RUN_SPEED = 4.6;
const CHARACTER_CROUCH_SPEED = 0.95;
const CHARACTER_JUMP_SPEED = 4.55;
const CHARACTER_JUMP_GRAVITY = 14.5;
const CHARACTER_LONG_JUMP_BOOST = 1.28;
const ASPECT_RATIO_VALUES: Record<Exclude<AspectRatio, 'auto'>, number> = {
    '16:9': 16 / 9,
    '9:16': 9 / 16,
    '1:1': 1,
    '4:3': 4 / 3,
    '3:4': 3 / 4,
    '2.39:1': 2.39,
};

const disposeMarkedObject = (object: THREE.Object3D) => {
    if (!object.userData.disposeOnRemove) return;
    const preserveTexture = Boolean(object.userData.preserveTexture);
    object.traverse((child) => {
        const mesh = child as THREE.Mesh;
        mesh.geometry?.dispose?.();
        const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        materials.forEach((material) => {
            const textured = material as THREE.Material & { map?: THREE.Texture };
            if (!preserveTexture) textured.map?.dispose?.();
            material.dispose();
        });
    });
};

/** 释放单个对象根节点：FBX clone 只释放克隆材质（几何体/纹理与模板共享），
 *  胶囊占位/几何体/相机等自建资源通过 ownsGeometries/ownsTextures 标记释放 */
const disposeSceneObjectRoot = (root: THREE.Object3D) => {
    root.traverse((child) => {
        const mesh = child as THREE.Mesh & THREE.LineSegments & THREE.Line;
        if (mesh.isMesh || mesh.isLineSegments || mesh.isLine) {
            const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
            materials.forEach((material) => {
                if (material.userData.sharedClay) return;
                if (root.userData.ownsTextures) {
                    const textured = material as THREE.Material & { map?: THREE.Texture };
                    textured.map?.dispose?.();
                }
                material.dispose();
            });
            if (root.userData.ownsGeometries) {
                mesh.geometry?.dispose?.();
            }
        } else if ((child as THREE.Sprite).isSprite) {
            const sprite = child as THREE.Sprite;
            const material = sprite.material as THREE.SpriteMaterial | undefined;
            material?.map?.dispose?.();
            material?.dispose?.();
        }
    });
};

/** 物体“内容”签名：内容变化（颜色/姿势/名称/模板/标签开关等）才重建网格；变换不在此列 */
const getSceneObjectSignature = (
    object: SceneObject,
    selectedId: string | null,
    showLabels: boolean,
    poseTemplateUuid: string | undefined,
    genericTemplateUuid: string | null,
    viewMode: DirectorViewMode,
): string => {
    const base = `${object.kind}:${object.id}`;
    switch (object.kind) {
        case 'character':
            return `${base}:ch:${object.name}:${object.fbxUrl ? 'custom' : genericTemplateUuid ?? 'none'}:${showLabels ? 1 : 0}:${object.fbxUrl ?? ''}`;
        case 'geometry':
            return `${base}:geo:${object.geometry}:${object.color}:${object.clayTone ?? ''}:${JSON.stringify(object.jimengPrimitive ?? null)}`;
        case 'prop':
            return `${base}:prop:${object.prop}:${object.modelId ?? 'proc'}:${object.modelUrl ?? ''}:${object.color}:${object.clayTone ?? ''}:${poseTemplateUuid ?? 'none'}`;
        case 'camera':
            return `${base}:cam:${object.name}:${object.color}:${object.id === selectedId ? 1 : 0}:${object.fov}:${viewMode}`;
        case 'light':
            return `${base}:lit:${object.light}`;
        default:
            return '';
    }
};

const applyLookAtWithRoll = (target: THREE.Object3D, object: CameraObject) => {
    const align = new THREE.PerspectiveCamera();
    align.position.set(...object.position);
    align.lookAt(new THREE.Vector3(...object.lookAt));
    target.position.copy(align.position);
    target.quaternion.copy(align.quaternion);
    const roll = THREE.MathUtils.degToRad(sanitizeViewRollDeg(object.rotation[2] ?? 0));
    if (Math.abs(roll) > 1e-4) target.rotateZ(roll);
};

const applyCameraOrientation = (target: THREE.Object3D, object: CameraObject) => {
    applyLookAtWithRoll(target, object);
};

/** 变换原地同步（位置/旋转/缩放；相机优先用手势旋转，避免 lookAt 把朝向拧回去） */
const syncObjectTransform = (mesh: THREE.Object3D, object: SceneObject) => {
    if (object.kind === 'camera') {
        if (mesh.userData.isTopViewCameraRepresentation) {
            applyTopCameraOrientation(mesh, object);
        } else {
            applyCameraOrientation(mesh, object);
        }
        return;
    }
    mesh.position.set(...object.position);
    mesh.rotation.set(...toRad(object.rotation));
    if (object.kind === 'geometry' || object.kind === 'prop') {
        mesh.scale.set(...object.scale);
    } else if (object.kind === 'character') {
        const scale = object.scale ?? [1, 1, 1];
        mesh.scale.set(scale[0], scale[1], scale[2]);
    }
};

/** 画幅取景框区域（CSS 像素，左上原点） */
interface DirectorFrameRect {
    x: number;
    y: number;
    width: number;
    height: number;
    aspect: number;
}

/** 视口里被浮层盖住的边距（CSS 像素）；取景框只在剩下的区域里居中。 */
export interface ViewportFrameInsets { top: number; right: number; bottom: number; left: number }

const computeDirectorFrameRect = (
    viewportWidth: number,
    viewportHeight: number,
    aspectRatio: AspectRatio,
    insets?: ViewportFrameInsets | null,
): DirectorFrameRect | null => {
    if (aspectRatio === 'auto' || viewportWidth <= 0 || viewportHeight <= 0) return null;
    const ratio = ASPECT_RATIO_VALUES[aspectRatio];
    const left = insets?.left ?? 0;
    const top = insets?.top ?? 0;
    const areaWidth = Math.max(120, viewportWidth - left - (insets?.right ?? 0));
    const areaHeight = Math.max(80, viewportHeight - top - (insets?.bottom ?? 0));
    const fill = insets ? 0.94 : 0.82;
    const width = Math.min(areaWidth * fill, areaHeight * (insets ? 0.94 : 0.78) * ratio);
    const height = Math.min(areaHeight * (insets ? 0.94 : 0.78), width / ratio);
    const x = Math.min(viewportWidth - width, left + (areaWidth - width) / 2);
    const y = Math.min(viewportHeight - height, top + (areaHeight - height) / 2);
    return { x, y, width, height, aspect: width / height };
};

const toGlViewport = (frame: DirectorFrameRect, viewportHeight: number) => ({
    x: Math.round(frame.x),
    y: Math.round(viewportHeight - frame.y - frame.height),
    width: Math.round(frame.width),
    height: Math.round(frame.height),
});

const syncSceneCameraFromObject = (
    sceneCamera: THREE.PerspectiveCamera,
    object: CameraObject,
    aspect: number,
) => {
    sceneCamera.fov = object.fov;
    sceneCamera.aspect = aspect;
    sceneCamera.near = 0.1;
    sceneCamera.far = 80;
    applyLookAtWithRoll(sceneCamera, object);
    sceneCamera.updateProjectionMatrix();
    sceneCamera.updateMatrixWorld(true);
};

const cropCanvasToFrame = (canvas: HTMLCanvasElement, frame: DirectorFrameRect, pixelRatio: number) => {
    const sx = Math.round(frame.x * pixelRatio);
    const sy = Math.round(frame.y * pixelRatio);
    const sw = Math.round(frame.width * pixelRatio);
    const sh = Math.round(frame.height * pixelRatio);
    const output = document.createElement('canvas');
    output.width = sw;
    output.height = sh;
    const ctx = output.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    return output.toDataURL('image/png');
};

const syncOverlayCanvasSize = (
    overlayCanvas: HTMLCanvasElement,
    viewportWidth: number,
    viewportHeight: number,
    pixelRatio: number,
) => {
    const bufferWidth = Math.round(viewportWidth * pixelRatio);
    const bufferHeight = Math.round(viewportHeight * pixelRatio);
    if (overlayCanvas.width !== bufferWidth || overlayCanvas.height !== bufferHeight) {
        overlayCanvas.width = bufferWidth;
        overlayCanvas.height = bufferHeight;
    }
    overlayCanvas.style.width = `${viewportWidth}px`;
    overlayCanvas.style.height = `${viewportHeight}px`;
};

const clearAspectFrameOverlay = (overlayCanvas: HTMLCanvasElement) => {
    const ctx = overlayCanvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
};

const drawCompositionGuides = (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    guides: CompositionGuide,
    pixelRatio: number,
) => {
    if (guides === 'off') return;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = pixelRatio;
    ctx.beginPath();
    if (guides === 'thirds') {
        ctx.moveTo(x + width / 3, y);
        ctx.lineTo(x + width / 3, y + height);
        ctx.moveTo(x + (2 * width) / 3, y);
        ctx.lineTo(x + (2 * width) / 3, y + height);
        ctx.moveTo(x, y + height / 3);
        ctx.lineTo(x + width, y + height / 3);
        ctx.moveTo(x, y + (2 * height) / 3);
        ctx.lineTo(x + width, y + (2 * height) / 3);
    } else {
        ctx.moveTo(x + width / 2, y);
        ctx.lineTo(x + width / 2, y + height);
        ctx.moveTo(x, y + height / 2);
        ctx.lineTo(x + width, y + height / 2);
    }
    ctx.stroke();
    ctx.restore();
};

const drawAspectFrameOverlay = (
    sourceCanvas: HTMLCanvasElement,
    overlayCanvas: HTMLCanvasElement,
    frame: DirectorFrameRect,
    pixelRatio: number,
    guides: CompositionGuide = 'off',
    showBorder = true,
) => {
    const ctx = overlayCanvas.getContext('2d');
    if (!ctx) return;

    const bufferWidth = overlayCanvas.width;
    const bufferHeight = overlayCanvas.height;
    ctx.clearRect(0, 0, bufferWidth, bufferHeight);

    const frameX = frame.x * pixelRatio;
    const frameY = frame.y * pixelRatio;
    const frameWidth = frame.width * pixelRatio;
    const frameHeight = frame.height * pixelRatio;
    const frameBottom = frameY + frameHeight;
    const frameRight = frameX + frameWidth;
    const borderRadius = 12 * pixelRatio;
    const blurPx = Math.max(10, 16 * pixelRatio);

    ctx.filter = `blur(${blurPx}px)`;
    ctx.drawImage(sourceCanvas, 0, 0, bufferWidth, bufferHeight);
    ctx.filter = 'none';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    if (frameY > 0) ctx.fillRect(0, 0, bufferWidth, frameY);
    if (frameBottom < bufferHeight) ctx.fillRect(0, frameBottom, bufferWidth, bufferHeight - frameBottom);
    if (frameX > 0) ctx.fillRect(0, frameY, frameX, frameHeight);
    if (frameRight < bufferWidth) ctx.fillRect(frameRight, frameY, bufferWidth - frameRight, frameHeight);
    ctx.drawImage(sourceCanvas, frameX, frameY, frameWidth, frameHeight, frameX, frameY, frameWidth, frameHeight);

    if (showBorder) {
        ctx.strokeStyle = 'rgba(77, 196, 232, 0.58)';
        ctx.lineWidth = pixelRatio;
        ctx.shadowColor = 'rgba(32, 188, 230, 0.18)';
        ctx.shadowBlur = 10 * pixelRatio;
        ctx.beginPath();
        ctx.roundRect(frameX, frameY, frameWidth, frameHeight, borderRadius);
        ctx.stroke();
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.lineWidth = pixelRatio;
        ctx.beginPath();
        ctx.roundRect(frameX, frameY, frameWidth, frameHeight, borderRadius);
        ctx.stroke();
    }
    drawCompositionGuides(ctx, frameX, frameY, frameWidth, frameHeight, guides, pixelRatio);
};

const applySceneCameraProjection = (
    sceneCamera: THREE.PerspectiveCamera,
    object: CameraObject,
    aspect: number,
) => {
    sceneCamera.fov = object.fov;
    sceneCamera.aspect = aspect;
    sceneCamera.near = 0.1;
    sceneCamera.far = 80;
    sceneCamera.updateProjectionMatrix();
};

const renderCameraSceneDualPass = (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    sceneCamera: THREE.PerspectiveCamera,
    cameraObject: CameraObject,
    frame: DirectorFrameRect,
    viewportWidth: number,
    viewportHeight: number,
    world: THREE.Group | null,
    showLabels: boolean,
    skipPositionSync = false,
) => {
    if (skipPositionSync) applySceneCameraProjection(sceneCamera, cameraObject, viewportWidth / viewportHeight);
    else syncSceneCameraFromObject(sceneCamera, cameraObject, viewportWidth / viewportHeight);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, viewportWidth, viewportHeight);
    const labels = world?.userData.characterLabels as THREE.Sprite[] | undefined;
    if (labels) labels.forEach((label) => { label.visible = false; });
    renderer.render(scene, sceneCamera);

    if (skipPositionSync) applySceneCameraProjection(sceneCamera, cameraObject, frame.aspect);
    else syncSceneCameraFromObject(sceneCamera, cameraObject, frame.aspect);
    const glViewport = toGlViewport(frame, viewportHeight);
    renderer.setScissorTest(true);
    renderer.setScissor(glViewport.x, glViewport.y, glViewport.width, glViewport.height);
    renderer.setViewport(glViewport.x, glViewport.y, glViewport.width, glViewport.height);
    if (showLabels && world) {
        updateCharacterLabels(world, sceneCamera, true);
    }
    renderer.render(scene, sceneCamera);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, viewportWidth, viewportHeight);
};
const POSE_SAMPLE_FRACTIONS: Partial<Record<PosePreset, number>> = {
    walk: 0.16,
    run: 0.34,
    sit: 0.58,
    squat: 0.68,
    'single-knee': 0.76,
    'double-knee': 0.82,
    akimbo: 0.08,
    think: 0.22,
    wave: 0.42,
    reach: 0.48,
};
/** 姿势 FBX 懒加载表：仅当场景中实际出现该姿势时才拉取，避免首次打开一次下载 ~20MB */
const POSE_FBX_URLS: Partial<Record<PosePreset, string>> = {
    run: DRUNK_RUN_FBX_URL,
    squat: FEMALE_CROUCH_FBX_URL,
    sit: FEMALE_SITTING_FBX_URL,
    reach: FEMALE_ACTION_FBX_URL,
    'single-knee': MILITARY_SIGNALING_FBX_URL,
    'double-knee': KNEELING_IDLE_FBX_URL,
    think: THINKING_FBX_URL,
    akimbo: FEMALE_AKIMBO_FBX_URL,
    wave: HAND_RAISING_FBX_URL,
    t: X_BOT_FBX_URL,
};

const POSE_SAMPLE_FRAMES: Partial<Record<PosePreset, number>> = {
    'single-knee': 4,
    'double-knee': 1,
    think: 81,
    wave: 58,
};

const loadFbxModel = (
    url: string,
    onLoaded: (model: THREE.Object3D) => void,
    onError?: () => void,
) => {
    new FBXLoader().load(url, onLoaded, undefined, onError);
};

const CLAY_COLOR = 0xd8d4cc;
const WHITE_PIXEL =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO5W+aUAAAAASUVORK5CYII=';

/** 白膜材质：无贴图、哑光浅灰 */
const makeClayMaterial = (color: string | number = CLAY_COLOR) =>
    new THREE.MeshStandardMaterial({
        color,
        roughness: 0.88,
        metalness: 0.02,
        flatShading: false,
    });

/** 去掉贴图引用，整网换成白膜材质（避免 GLB 自带 colormap 等贴图） */
const applyClayMaterials = (root: THREE.Object3D, color: string | number = CLAY_COLOR) => {
    root.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const old = mesh.material;
        const first = (Array.isArray(old) ? old[0] : old) as THREE.MeshStandardMaterial | undefined;
        // 贴图上色的部件无法判断明暗，按主体处理；纯色部件按亮度归档。
        if (first?.color && !first.map && mesh.userData.clayTone === undefined) mesh.userData.clayTone = clayToneFromColor(first.color);
        const disposeOne = (mat: THREE.Material) => {
            const textured = mat as THREE.MeshStandardMaterial;
            textured.map?.dispose?.();
            textured.normalMap?.dispose?.();
            textured.roughnessMap?.dispose?.();
            textured.metalnessMap?.dispose?.();
            textured.aoMap?.dispose?.();
            textured.emissiveMap?.dispose?.();
            mat.dispose();
        };
        if (Array.isArray(old)) old.forEach(disposeOne);
        else if (old) disposeOne(old);
        const clay = makeClayMaterial(color);
        clay.userData.tinted = true;
        mesh.material = clay;
    });
};

const loadGltfModel = (
    url: string,
    onLoaded: (model: THREE.Object3D) => void,
    onError?: () => void,
) => {
    // Kenney GLB 常引用同目录 Textures/*.png；我们不带贴图，把贴图请求重定向到 1×1 像素以免报错
    const manager = new THREE.LoadingManager();
    manager.setURLModifier((resourceUrl) => {
        if (
            !resourceUrl.startsWith('data:') &&
            !resourceUrl.startsWith('blob:') &&
            /\.(png|jpe?g|webp|gif|tga|ktx2|basis)(\?|#|$)/i.test(resourceUrl)
        ) {
            return WHITE_PIXEL;
        }
        return resourceUrl;
    });
    new GLTFLoader(manager).load(
        url,
        (gltf) => {
            applyClayMaterials(gltf.scene, CLAY_COLOR);
            onLoaded(gltf.scene);
        },
        undefined,
        onError,
    );
};

const loadImportedGltfModel = (
    url: string,
    onLoaded: (model: THREE.Object3D) => void,
    onError?: () => void,
) => {
    const loader = new GLTFLoader();
    loader.setCrossOrigin('anonymous');
    loader.load(url, (gltf) => onLoaded(gltf.scene), undefined, onError);
};

const getCharacterScale = (object: CharacterObject): Vec3 => object.scale ?? [1, 1, 1];

const applyCharacterGroupTransform = (group: THREE.Object3D, object: CharacterObject) => {
    group.userData.gizmoPivotAtOrigin = true;
    group.position.set(...object.position);
    group.rotation.set(...toRad(object.rotation));
    const scale = getCharacterScale(object);
    group.scale.set(scale[0], scale[1], scale[2]);
};

const setObjectId = (object: THREE.Object3D, objectId: string) => {
    object.userData.objectId = objectId;
    object.traverse((child) => {
        child.userData.objectId = objectId;
    });
};

const ZERO_POSE_ADJUST: CharacterPoseAdjust = {
    body: [0, 0, 0],
    torso: [0, 0, 0],
    head: [0, 0, 0],
    leftArm: [0, 0, 0],
    rightArm: [0, 0, 0],
    leftForearm: [0, 0, 0],
    rightForearm: [0, 0, 0],
    leftLeg: [0, 0, 0],
    rightLeg: [0, 0, 0],
    leftShin: [0, 0, 0],
    rightShin: [0, 0, 0],
};

const addVec3 = (base: Vec3, extra?: Vec3): Vec3 => [
    base[0] + (extra?.[0] ?? 0),
    base[1] + (extra?.[1] ?? 0),
    base[2] + (extra?.[2] ?? 0),
];

const getPoseWithAdjust = (object: CharacterObject) => {
    const pose = POSE_LIMBS[object.pose];
    const adjust = object.poseAdjust ?? ZERO_POSE_ADJUST;
    return {
        body: addVec3(addVec3(pose.body, toRad(adjust.body)), toRad(adjust.torso ?? [0, 0, 0])),
        head: addVec3(pose.head, toRad(adjust.head)),
        leftArm: addVec3(pose.leftArm, toRad(adjust.leftArm)),
        rightArm: addVec3(pose.rightArm, toRad(adjust.rightArm)),
        leftForearm: addVec3(pose.leftForearm, toRad(adjust.leftForearm)),
        rightForearm: addVec3(pose.rightForearm, toRad(adjust.rightForearm)),
        leftLeg: addVec3(pose.leftLeg, toRad(adjust.leftLeg)),
        rightLeg: addVec3(pose.rightLeg, toRad(adjust.rightLeg)),
        leftShin: addVec3(pose.leftShin, toRad(adjust.leftShin)),
        rightShin: addVec3(pose.rightShin, toRad(adjust.rightShin)),
    };
};

const makeMaterial = (color: string, opacity = 1) =>
    new THREE.MeshStandardMaterial({
        color,
        roughness: 0.58,
        metalness: 0.08,
        transparent: opacity < 1,
        opacity,
    });

const CHARACTER_LABEL_BASE_SCALE: [number, number] = [1.12, 0.32];
const CHARACTER_LABEL_REF_DISTANCE = 8.5;
const CHARACTER_LABEL_GAP = 0.12;
const CHARACTER_LABEL_FALLBACK_Y = CHARACTER_TARGET_HEIGHT + 0.34;

/** 角色模型局部空间顶部 Y，用于把标签固定在头顶上方 */
const computeCharacterModelTopY = (group: THREE.Object3D): number => {
    group.updateMatrixWorld(true);
    const worldBox = new THREE.Box3();
    for (const child of group.children) {
        if (child.userData.isCharacterLabel) continue;
        const childBox = new THREE.Box3().setFromObject(child);
        if (!childBox.isEmpty()) worldBox.union(childBox);
    }
    if (worldBox.isEmpty()) return CHARACTER_LABEL_FALLBACK_Y;

    const topWorld = new THREE.Vector3(worldBox.max.x, worldBox.max.y, worldBox.max.z);
    const topLocal = topWorld.applyMatrix4(group.matrixWorld.clone().invert());
    const localY = topLocal.y + CHARACTER_LABEL_GAP;
    return Number.isFinite(localY) ? localY : CHARACTER_LABEL_FALLBACK_Y;
};

const createLabel = (text: string, offsetY: number) => {
    const canvas = document.createElement('canvas');
    // 角色标签仍跟随 3D 物体，但使用 3x 纹理绘制，避免俯视缩放时中文笔画发糊。
    const textureScale = 3;
    canvas.width = 256 * textureScale;
    canvas.height = 72 * textureScale;
    const ctx = canvas.getContext('2d');
    if (ctx) {
        ctx.font = `600 ${24 * textureScale}px ui-sans-serif, system-ui, sans-serif`;
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, 128 * textureScale, 32 * textureScale, 220 * textureScale);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
            map: texture,
            transparent: true,
            toneMapped: false,
            depthTest: false,
            depthWrite: false,
        }),
    );
    sprite.userData.isCharacterLabel = true;
    sprite.userData.baseScale = [...CHARACTER_LABEL_BASE_SCALE];
    const safeY = Number.isFinite(offsetY) ? offsetY : CHARACTER_LABEL_FALLBACK_Y;
    sprite.userData.baseY = safeY;
    sprite.scale.set(CHARACTER_LABEL_BASE_SCALE[0], CHARACTER_LABEL_BASE_SCALE[1], 1);
    sprite.position.set(0, safeY, 0);
    sprite.renderOrder = 10;
    return sprite;
};

const createTopViewPickTarget = (objectId: string) => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        transparent: true,
        opacity: 0,
        depthTest: false,
        depthWrite: false,
    }));
    sprite.name = 'top-view-pick-target';
    sprite.scale.set(1.6, 1.6, 1);
    sprite.userData.objectId = objectId;
    sprite.userData.isTopViewPickTarget = true;
    // 只让俯视模式的 Raycaster 命中，不改变导演视角原有的点选范围。
    sprite.layers.set(2);
    return sprite;
};

const collectCharacterLabels = (world: THREE.Group) => {
    const labels: THREE.Sprite[] = [];
    world.traverse((child) => {
        if ((child as THREE.Sprite).isSprite && child.userData.isCharacterLabel) {
            labels.push(child as THREE.Sprite);
        }
    });
    return labels;
};

const updateCharacterLabels = (
    world: THREE.Group,
    camera: THREE.Camera,
    visible = true,
) => {
    // 优先使用重建时缓存的标签列表，避免每帧 traverse 全场景收集 Sprite
    const cached = world.userData.characterLabels as THREE.Sprite[] | undefined;
    const labels = cached ?? collectCharacterLabels(world);
    if (labels.length === 0) return;

    const worldPos = new THREE.Vector3();
    labels.forEach((sprite) => {
        sprite.visible = visible;
        if (!sprite.visible) return;
        const baseY = (sprite.userData.baseY as number) ?? sprite.position.y;
        sprite.position.y = baseY;

        sprite.getWorldPosition(worldPos);
        const dist = camera.position.distanceTo(worldPos);
        const zoomScale = THREE.MathUtils.clamp(dist / CHARACTER_LABEL_REF_DISTANCE, 0.38, 2.4);
        const baseScale = (sprite.userData.baseScale as [number, number]) ?? CHARACTER_LABEL_BASE_SCALE;
        sprite.scale.set(baseScale[0] * zoomScale, baseScale[1] * zoomScale, 1);
    });
};

const limb = (radius: number, height: number, material: THREE.Material, position: Vec3, rotation: Vec3) => {
    const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, height, 8, 16), material);
    mesh.position.set(...position);
    mesh.rotation.set(...rotation);
    mesh.castShadow = true;
    return mesh;
};

const createCharacterMesh = (object: CharacterObject, opacity: number, showLabels: boolean) => {
    const group = new THREE.Group();
    const material = makeMaterial(object.color, opacity);
    material.userData.tinted = true;
    const darkMaterial = makeMaterial('#2a1717', opacity);
    darkMaterial.userData.tinted = false;
    const poseWithAdjust = getPoseWithAdjust(object);

    // 后续接 Mixamo / GLTF 骨骼动画时，可在这里替换为 GLTFLoader + AnimationMixer。
    const hips = new THREE.Mesh(new THREE.SphereGeometry(0.36, 24, 16), darkMaterial);
    hips.scale.set(1, 0.72, 0.85);
    hips.position.set(0, 0.9, 0);
    hips.castShadow = true;

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 0.55, 12, 24), material);
    body.position.set(0, 1.45, 0);
    body.rotation.set(...poseWithAdjust.body);
    body.scale.set(1.08, 1, 0.72);
    body.castShadow = true;

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 32, 24), material);
    head.position.set(0, 2.1, 0);
    head.scale.set(0.86, 1.16, 0.9);
    head.rotation.set(...poseWithAdjust.head);
    head.castShadow = true;

    const neck = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.08, 8, 8), darkMaterial);
    neck.position.set(0, 1.83, 0);

    group.add(hips, body, neck, head);
    group.add(limb(0.105, 0.45, material, [-0.42, 1.55, 0], poseWithAdjust.leftArm));
    group.add(limb(0.105, 0.45, material, [0.42, 1.55, 0], poseWithAdjust.rightArm));
    group.add(limb(0.085, 0.42, material, [-0.58, 1.18, 0], poseWithAdjust.leftForearm));
    group.add(limb(0.085, 0.42, material, [0.58, 1.18, 0], poseWithAdjust.rightForearm));
    group.add(limb(0.13, 0.5, material, [-0.18, 0.62, 0], poseWithAdjust.leftLeg));
    group.add(limb(0.13, 0.5, material, [0.18, 0.62, 0], poseWithAdjust.rightLeg));
    group.add(limb(0.11, 0.5, material, [-0.18, 0.18, 0], poseWithAdjust.leftShin));
    group.add(limb(0.11, 0.5, material, [0.18, 0.18, 0], poseWithAdjust.rightShin));

    if (showLabels) group.add(createLabel(object.name, computeCharacterModelTopY(group)));
    applyCharacterGroupTransform(group, object);
    setObjectId(group, object.id);
    return group;
};

const createAbstractCharacterMesh = (object: CharacterObject, showLabels: boolean) => {
    const group = new THREE.Group();
    const material = makeMaterial(object.color, 1);
    material.userData.tinted = true;
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 1.05, 8, 16), material);
    body.position.set(0, 1.05, 0);
    body.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 20, 16), material);
    head.position.set(0, 1.82, 0);
    head.castShadow = true;
    group.add(body, head);
    if (showLabels) group.add(createLabel(object.name, computeCharacterModelTopY(group)));
    applyCharacterGroupTransform(group, object);
    setObjectId(group, object.id);
    return group;
};

const normalizeBoneName = (name: string) => name.toLowerCase().replace(/^mixamorig[:_]?/i, '').replace(/[^a-z0-9]/g, '');

const collectBonesByName = (model: THREE.Object3D) => {
    const bones = new Map<string, THREE.Bone[]>();
    model.traverse((child) => {
        if ((child as THREE.Bone).isBone) {
            const key = normalizeBoneName(child.name);
            const list = bones.get(key) ?? [];
            list.push(child as THREE.Bone);
            bones.set(key, list);
        }
    });
    return bones;
};

const applyBoneRotation = (bones: Map<string, THREE.Bone[]>, names: string[], rotation: Vec3, weight = 1) => {
    const targets = names.flatMap((name) => bones.get(name) ?? []);
    if (targets.length === 0) return;
    const delta = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(rotation[0] * weight, rotation[1] * weight, rotation[2] * weight, 'XYZ'),
    );
    targets.forEach((bone) => {
        bone.quaternion.multiply(delta);
        bone.updateMatrixWorld(true);
    });
};

const refreshSkinnedMeshes = (model: THREE.Object3D) => {
    model.updateMatrixWorld(true);
    model.traverse((child) => {
        const mesh = child as THREE.SkinnedMesh;
        if (mesh.isSkinnedMesh) {
            mesh.skeleton.update();
        }
    });
};

const IK_HANDLE_COLOR = '#f5c400';

/** IK 链条定义：骨骼为从近端到远端可旋转的关节，effector 为末端骨骼（世界位置作为控制点） */
const IK_CHAINS: Record<'handL' | 'handR' | 'footL' | 'footR', { bones: string[]; effector: string; color: string }> = {
    handL: { bones: ['leftshoulder', 'leftarm', 'leftforearm'], effector: 'lefthand', color: IK_HANDLE_COLOR },
    handR: { bones: ['rightshoulder', 'rightarm', 'rightforearm'], effector: 'righthand', color: IK_HANDLE_COLOR },
    footL: { bones: ['leftupleg', 'leftleg'], effector: 'leftfoot', color: IK_HANDLE_COLOR },
    footR: { bones: ['rightupleg', 'rightleg'], effector: 'rightfoot', color: IK_HANDLE_COLOR },
};

/** 骨骼旋转手柄：头、腰、左右胯、左右膝。手/脚由 IK 控制点带动整条肢 */
const BONE_HANDLES: Array<{ id: string; bones: string[]; color: string; displayBone?: string }> = [
    { id: 'head', bones: ['head'], color: IK_HANDLE_COLOR },
    { id: 'waist', bones: ['spine2', 'spine1', 'spine', 'chest', 'upperchest'], color: IK_HANDLE_COLOR },
    { id: 'elbowL', bones: ['leftforearm', 'leftlowerarm', 'leftelbow'], color: IK_HANDLE_COLOR },
    { id: 'elbowR', bones: ['rightforearm', 'rightlowerarm', 'rightelbow'], color: IK_HANDLE_COLOR },
    { id: 'hipL', bones: ['leftupleg', 'leftupperleg', 'leftthigh'], color: IK_HANDLE_COLOR },
    { id: 'hipR', bones: ['rightupleg', 'rightupperleg', 'rightthigh'], color: IK_HANDLE_COLOR },
    { id: 'kneeL', bones: ['leftleg', 'leftlowerleg', 'leftcalf', 'leftshin'], color: IK_HANDLE_COLOR },
    { id: 'kneeR', bones: ['rightleg', 'rightlowerleg', 'rightcalf', 'rightshin'], color: IK_HANDLE_COLOR },
    { id: 'wristL', bones: ['lefthand'], displayBone: 'lefthandindex1', color: IK_HANDLE_COLOR },
    { id: 'wristR', bones: ['righthand'], displayBone: 'righthandindex1', color: IK_HANDLE_COLOR },
    { id: 'ankleL', bones: ['leftfoot'], displayBone: 'lefttoeend', color: IK_HANDLE_COLOR },
    { id: 'ankleR', bones: ['rightfoot'], displayBone: 'righttoeend', color: IK_HANDLE_COLOR },
];

const findBone = (bones: Map<string, THREE.Bone[]>, name: string): THREE.Bone | undefined => bones.get(name)?.[0];

/** 把全部 IK/骨骼手柄按当前骨骼世界位置刷新（转一根骨骼带动其它关节时所有点都实时跟） */
const syncAllHandlePositions = (handles: THREE.Group | null, bones: Map<string, THREE.Bone[]>) => {
    if (!handles) return;
    handles.children.forEach((child) => {
        const ikId = child.userData.ikHandle as string | undefined;
        const boneId = child.userData.ikBone as string | undefined;
        if (ikId) {
            const effector = findBone(bones, IK_CHAINS[ikId as 'handL' | 'handR' | 'footL' | 'footR'].effector);
            if (effector) child.position.copy(effector.getWorldPosition(new THREE.Vector3()));
        } else if (boneId) {
            const def = BONE_HANDLES.find((d) => d.id === boneId);
            const poseBone = def?.displayBone ? findBone(bones, def.displayBone) : undefined;
            const b = poseBone ?? def?.bones.map((n) => findBone(bones, n)).find((x): x is THREE.Bone => !!x);
            if (b) child.position.copy(b.getWorldPosition(new THREE.Vector3()));
        }
    });
};

/** 把整个模型某根骨骼的世界坐标取出（含 world 变换） */
const getBoneWorldPos = (bone: THREE.Bone, out: THREE.Vector3) => bone.getWorldPosition(out);

/** CCD 求解：从远端向近端逐关节旋转，使 effector 逼近 target */
const ccdSolve = (chain: THREE.Bone[], effector: THREE.Bone, target: THREE.Vector3, model: THREE.Object3D, iterations = 14) => {
    const jointPos = new THREE.Vector3();
    const effectorPos = new THREE.Vector3();
    const toEffector = new THREE.Vector3();
    const toTarget = new THREE.Vector3();
    const worldQ = new THREE.Quaternion();
    const parentInvQ = new THREE.Quaternion();
    const localQ = new THREE.Quaternion();
    for (let it = 0; it < iterations; it++) {
        for (let i = chain.length - 1; i >= 0; i--) {
            const bone = chain[i];
            bone.updateWorldMatrix(true, false);
            jointPos.setFromMatrixPosition(bone.matrixWorld);
            effector.getWorldPosition(effectorPos);
            if (jointPos.distanceTo(effectorPos) < 1e-4) continue;
            toEffector.copy(effectorPos).sub(jointPos);
            toTarget.copy(target).sub(jointPos);
            if (toEffector.lengthSq() < 1e-6 || toTarget.lengthSq() < 1e-6) continue;
            toEffector.normalize();
            toTarget.normalize();
            const q = new THREE.Quaternion().setFromUnitVectors(toEffector, toTarget);
            bone.getWorldQuaternion(worldQ);
            if (bone.parent) bone.parent.getWorldQuaternion(parentInvQ);
            parentInvQ.invert();
            localQ.copy(parentInvQ).multiply(q).multiply(worldQ);
            bone.quaternion.copy(localQ);
            bone.updateWorldMatrix(true, false);
        }
    }
    refreshSkinnedMeshes(model);
};

/** 绕世界轴旋转单根骨骼（用于头/颈/手臂等单关节旋转） */
const applyWorldRotation = (bone: THREE.Bone, axis: THREE.Vector3, angle: number) => {
    if (Math.abs(angle) < 1e-4) return;
    const worldQ = bone.getWorldQuaternion(new THREE.Quaternion());
    const newWorld = new THREE.Quaternion().setFromAxisAngle(axis, angle).multiply(worldQ);
    const parentInv = bone.parent ? bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert() : new THREE.Quaternion();
    bone.quaternion.copy(parentInv.multiply(newWorld));
    bone.updateWorldMatrix(true, false);
};

const saveRestBonePose = (model: THREE.Object3D) => {
    const rest: Record<string, { quaternion: number[]; position: number[] }> = {};
    model.traverse((child) => {
        if (!(child as THREE.Bone).isBone) return;
        rest[child.uuid] = {
            quaternion: (child as THREE.Bone).quaternion.toArray(),
            position: child.position.toArray(),
        };
    });
    model.userData.restBonePose = rest;
};

const restoreRestBonePose = (model: THREE.Object3D) => {
    const rest = model.userData.restBonePose as Record<string, { quaternion: number[]; position: number[] }> | undefined;
    if (!rest) return;
    model.traverse((child) => {
        if (!(child as THREE.Bone).isBone) return;
        const saved = rest[child.uuid];
        if (!saved) return;
        (child as THREE.Bone).quaternion.fromArray(saved.quaternion);
        child.position.fromArray(saved.position);
    });
};

/** 应用骨骼级姿态覆盖（IK 结果）：骨骼名 -> 局部四元数 [x,y,z,w] */
const applyBonePoseOverrides = (model: THREE.Object3D, bonePoses?: Record<string, number[]>) => {
    if (!bonePoses) return;
    const bones = collectBonesByName(model);
    let applied = false;
    Object.entries(bonePoses).forEach(([name, quat]) => {
        const bone = findBone(bones, name);
        if (!bone) return;
        bone.quaternion.fromArray(quat);
        applied = true;
    });
    if (applied) refreshSkinnedMeshes(model);
};

const applyFbxPosePreset = (model: THREE.Object3D, object: CharacterObject) => {
    restoreRestBonePose(model);
    const pose = getPoseWithAdjust(object);
    const bones = collectBonesByName(model);
    if (bones.size === 0) return false;

    applyBoneRotation(bones, ['spine2', 'spine1', 'spine', 'chest', 'upperchest'], pose.body, 0.8);
    applyBoneRotation(bones, ['head', 'neck'], pose.head, 1);
    applyBoneRotation(bones, ['leftarm', 'leftuparm', 'leftupperarm', 'leftshoulder'], pose.leftArm, 1.15);
    applyBoneRotation(bones, ['rightarm', 'rightuparm', 'rightupperarm', 'rightshoulder'], pose.rightArm, 1.15);
    applyBoneRotation(bones, ['leftforearm', 'leftlowerarm', 'leftelbow'], pose.leftForearm, 1.2);
    applyBoneRotation(bones, ['rightforearm', 'rightlowerarm', 'rightelbow'], pose.rightForearm, 1.2);
    applyBoneRotation(bones, ['leftupleg', 'leftupperleg', 'leftthigh'], pose.leftLeg, 1.05);
    applyBoneRotation(bones, ['rightupleg', 'rightupperleg', 'rightthigh'], pose.rightLeg, 1.05);
    applyBoneRotation(bones, ['leftleg', 'leftlowerleg', 'leftcalf', 'leftshin'], pose.leftShin, 1.1);
    applyBoneRotation(bones, ['rightleg', 'rightlowerleg', 'rightcalf', 'rightshin'], pose.rightShin, 1.1);
    refreshSkinnedMeshes(model);
    return true;
};

interface PoseBlendState {
    bones: THREE.Bone[];
    from: THREE.Quaternion[];
    to: THREE.Quaternion[];
    elapsed: number;
    duration: number;
}

const easePoseBlend = (t: number) => 1 - (1 - t) ** 3;

const beginPoseBlend = (model: THREE.Object3D, applyTarget: () => void, duration = 0.2) => {
    if (duration <= 0) {
        applyTarget();
        model.userData.poseBlend = undefined;
        return;
    }
    const bones: THREE.Bone[] = [];
    model.traverse((child) => {
        if ((child as THREE.Bone).isBone) bones.push(child as THREE.Bone);
    });
    if (bones.length === 0) {
        applyTarget();
        return;
    }
    const from = bones.map((bone) => bone.quaternion.clone());
    applyTarget();
    const to = bones.map((bone) => bone.quaternion.clone());
    bones.forEach((bone, index) => bone.quaternion.copy(from[index]));
    model.userData.poseBlend = { bones, from, to, elapsed: 0, duration } as PoseBlendState;
};

const tickPoseBlend = (model: THREE.Object3D, dt: number) => {
    const blend = model.userData.poseBlend as PoseBlendState | undefined;
    if (!blend) return false;
    blend.elapsed += dt;
    const t = easePoseBlend(Math.min(1, blend.elapsed / Math.max(0.001, blend.duration)));
    blend.bones.forEach((bone, index) => {
        bone.quaternion.slerpQuaternions(blend.from[index], blend.to[index], t);
    });
    refreshSkinnedMeshes(model);
    if (t >= 1) {
        model.userData.poseBlend = undefined;
        return false;
    }
    return true;
};

const applyFbxManualAdjust = (model: THREE.Object3D, object: CharacterObject) => {
    restoreRestBonePose(model);
    const adjust = object.poseAdjust ?? ZERO_POSE_ADJUST;
    const bones = collectBonesByName(model);
    if (bones.size === 0) return false;

    applyBoneRotation(bones, ['spine2', 'spine1', 'spine', 'chest', 'upperchest'], addVec3(toRad(adjust.body), toRad(adjust.torso ?? [0, 0, 0])), 0.8);
    applyBoneRotation(bones, ['head', 'neck'], toRad(adjust.head), 1);
    applyBoneRotation(bones, ['leftarm', 'leftuparm', 'leftupperarm', 'leftshoulder'], toRad(adjust.leftArm), 1.15);
    applyBoneRotation(bones, ['rightarm', 'rightuparm', 'rightupperarm', 'rightshoulder'], toRad(adjust.rightArm), 1.15);
    applyBoneRotation(bones, ['leftforearm', 'leftlowerarm', 'leftelbow'], toRad(adjust.leftForearm), 1.2);
    applyBoneRotation(bones, ['rightforearm', 'rightlowerarm', 'rightelbow'], toRad(adjust.rightForearm), 1.2);
    applyBoneRotation(bones, ['leftupleg', 'leftupperleg', 'leftthigh'], toRad(adjust.leftLeg), 1.05);
    applyBoneRotation(bones, ['rightupleg', 'rightupperleg', 'rightthigh'], toRad(adjust.rightLeg), 1.05);
    applyBoneRotation(bones, ['leftleg', 'leftlowerleg', 'leftcalf', 'leftshin'], toRad(adjust.leftShin), 1.1);
    applyBoneRotation(bones, ['rightleg', 'rightlowerleg', 'rightcalf', 'rightshin'], toRad(adjust.rightShin), 1.1);
    refreshSkinnedMeshes(model);
    return true;
};

const createFbxCharacterMesh = (object: CharacterObject, source: THREE.Object3D, showLabels: boolean) => {
    const group = new THREE.Group();
    const model = cloneSkeleton(source) as THREE.Object3D;
    const bindClip = (source.animations ?? []).find((item) => item.tracks.length > 0 && item.duration > 0);
    if (bindClip) {
        const mixer = new THREE.AnimationMixer(model);
        const action = mixer.clipAction(bindClip);
        action.reset();
        action.play();
        mixer.setTime(0);
        mixer.update(0);
        action.paused = true;
    }
    saveRestBonePose(model);
    const initialPose: CharacterObject = isLocomotionPose(object.pose)
        ? { ...object, pose: 'stand' }
        : object;
    applyFbxPosePreset(model, initialPose);
    model.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const tintMaterial = (mat: THREE.Material) => {
            if ('color' in mat) {
                (mat as THREE.MeshStandardMaterial).color = new THREE.Color(object.color);
            }
            mat.transparent = false;
            mat.opacity = 1;
        };
        if (Array.isArray(mesh.material)) {
            mesh.material = mesh.material.map((mat) => mat.clone());
            mesh.material.forEach(tintMaterial);
        } else if (mesh.material) {
            mesh.material = mesh.material.clone();
            tintMaterial(mesh.material);
        }
    });

    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const height = Math.max(size.y, 0.001);
    const scale = CHARACTER_TARGET_HEIGHT / height;
    model.scale.setScalar(scale);
    model.position.sub(center.multiplyScalar(scale));
    model.position.y += CHARACTER_TARGET_HEIGHT / 2;
    group.add(model);
    if (showLabels) group.add(createLabel(object.name, computeCharacterModelTopY(group)));
    applyBonePoseOverrides(model, object.bonePoses);
    group.userData.characterModel = model;
    applyCharacterGroupTransform(group, object);
    setObjectId(group, object.id);
    return group;
};

const fitModelToCharacter = (model: THREE.Object3D) => {
    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const height = Math.max(size.y, 0.001);
    const scale = CHARACTER_TARGET_HEIGHT / height;
    model.scale.setScalar(scale);
    model.position.sub(center.multiplyScalar(scale));
    model.position.y += CHARACTER_TARGET_HEIGHT / 2;
};

const tintModel = (model: THREE.Object3D, color: string) => {
    model.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const tintMaterial = (mat: THREE.Material) => {
            if ('color' in mat) {
                (mat as THREE.MeshStandardMaterial).color.set(color);
            }
            mat.userData.tinted = true;
            mat.transparent = false;
            mat.opacity = 1;
        };
        if (Array.isArray(mesh.material)) {
            mesh.material = mesh.material.map((mat) => mat.clone());
            mesh.material.forEach(tintMaterial);
        } else if (mesh.material) {
            mesh.material = mesh.material.clone();
            tintMaterial(mesh.material);
        }
    });
};

const applyTintInPlace = (root: THREE.Object3D, color: string) => {
    const next = new THREE.Color(color);
    root.traverse((child) => {
        if (child.userData.isOutline) return;
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        for (const mat of materials) {
            if (!mat || !('color' in mat)) continue;
            if (mat.userData.tinted) {
                (mat as THREE.MeshStandardMaterial).color.copy(next);
            }
        }
    });
    root.userData.appliedColor = color;
};

/** 图层透明度按材质原始透明度做乘法，避免破坏视锥、贴图和拾取热区自身的透明设置。 */
const applyOpacityInPlace = (root: THREE.Object3D, value: number) => {
    const opacity = THREE.MathUtils.clamp(value, 0, 1);
    root.traverse((child) => {
        if (child.userData.isOutline) return;
        const renderable = child as THREE.Mesh | THREE.Line | THREE.Sprite;
        const material = renderable.material;
        const materials = Array.isArray(material) ? material : material ? [material] : [];
        materials.forEach((mat) => {
            if (mat.userData.directorBaseOpacity == null) {
                mat.userData.directorBaseOpacity = mat.opacity;
                mat.userData.directorBaseTransparent = mat.transparent;
                mat.userData.directorBaseDepthWrite = mat.depthWrite;
            }
            const baseOpacity = Number(mat.userData.directorBaseOpacity ?? 1);
            const nextTransparent = Boolean(mat.userData.directorBaseTransparent) || opacity < 0.999 || baseOpacity < 0.999;
            if (mat.transparent !== nextTransparent) mat.needsUpdate = true;
            mat.transparent = nextTransparent;
            mat.opacity = baseOpacity * opacity;
            mat.depthWrite = opacity < 0.999 ? false : Boolean(mat.userData.directorBaseDepthWrite);
        });
    });
    root.userData.appliedOpacity = opacity;
};

const OUTLINE_SELECTED = 0xff7a2e;
const OUTLINE_HOVER = 0xffc14d;

const makeOutlineMaterial = (color: number) => {
    // MeshStandardMaterial 才有 objectNormal；MeshBasicMaterial 会报 undeclared identifier
    const mat = new THREE.MeshStandardMaterial({
        color,
        side: THREE.BackSide,
        depthWrite: false,
        transparent: true,
        opacity: 0.92,
        toneMapped: false,
        roughness: 1,
        metalness: 0,
    });
    mat.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader.replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\ntransformed += normalize(objectNormal) * 0.028;',
        );
    };
    return mat;
};

const canOutlineMesh = (object: THREE.Object3D) => {
    if (object.userData.isOutline || object.userData.isCharacterLabel) return false;
    if ((object as THREE.Sprite).isSprite) return false;
    const mesh = object as THREE.Mesh;
    return Boolean(mesh.isMesh && mesh.geometry);
};

const detachMeshOutline = (root: THREE.Object3D | null | undefined) => {
    if (!root) return;
    const remove: THREE.Object3D[] = [];
    root.traverse((child) => {
        if (child.userData.isOutline) remove.push(child);
    });
    for (const child of remove) {
        child.parent?.remove(child);
        const mesh = child as THREE.Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        mats.forEach((mat) => mat.dispose());
    }
};

const attachMeshOutline = (root: THREE.Object3D, color: number) => {
    detachMeshOutline(root);
    const meshes: THREE.Mesh[] = [];
    root.traverse((child) => {
        if (canOutlineMesh(child)) meshes.push(child as THREE.Mesh);
    });
    for (const mesh of meshes) {
        const skinned = mesh as THREE.SkinnedMesh;
        const outline = skinned.isSkinnedMesh
            ? new THREE.SkinnedMesh(mesh.geometry, makeOutlineMaterial(color))
            : new THREE.Mesh(mesh.geometry, makeOutlineMaterial(color));
        outline.userData.isOutline = true;
        outline.renderOrder = (mesh.renderOrder || 0) + 2;
        outline.frustumCulled = false;
        if (skinned.isSkinnedMesh) {
            (outline as unknown as THREE.SkinnedMesh).bind(skinned.skeleton, skinned.bindMatrix);
        }
        mesh.add(outline);
    }
};

const createSampledFbxCharacterMesh = (
    object: CharacterObject,
    source: THREE.Object3D,
    showLabels: boolean,
) => {
    const group = new THREE.Group();
    const model = cloneSkeleton(source) as THREE.Object3D;
    const clips = source.animations ?? [];
    const clip = clips.find((item) => item.tracks.length > 0 && item.duration > 0) ?? clips[0];
    if (clip) {
        const mixer = new THREE.AnimationMixer(model);
        const action = mixer.clipAction(clip);
        action.reset();
        action.play();
        const sampleFrame = POSE_SAMPLE_FRAMES[object.pose];
        const sampleTime = sampleFrame != null
            ? Math.max(0, (sampleFrame - 1) / 30)
            : clip.duration * (POSE_SAMPLE_FRACTIONS[object.pose] ?? 0.25);
        mixer.setTime(Math.max(0, Math.min(sampleTime, clip.duration)));
        mixer.update(0);
        action.paused = true;
    }
    saveRestBonePose(model);
    applyFbxManualAdjust(model, object);
    model.userData.sampledPose = true;
    tintModel(model, object.color);
    fitModelToCharacter(model);
    group.add(model);

    if (showLabels) group.add(createLabel(object.name, computeCharacterModelTopY(group)));
    applyBonePoseOverrides(model, object.bonePoses);
    group.userData.characterModel = model;
    applyCharacterGroupTransform(group, object);
    setObjectId(group, object.id);
    return group;
};

const createGeometryMesh = (object: GeometryObject) => {
    const geometry = object.jimengPrimitive ? createJimengPrimitive(object.jimengPrimitive) :
        object.geometry === 'sphere'
            ? new THREE.SphereGeometry(0.55, 32, 24)
            : object.geometry === 'cylinder'
              ? new THREE.CylinderGeometry(0.5, 0.5, 1, 32)
              : object.geometry === 'ring'
                ? new THREE.TorusGeometry(0.5, 0.16, 16, 48)
                : object.geometry === 'cone'
                  ? new THREE.ConeGeometry(0.55, 1.15, 32)
                  : object.geometry === 'prism'
                    ? new THREE.ConeGeometry(0.58, 1.15, 5)
                    : object.geometry === 'empty'
                      ? new THREE.OctahedronGeometry(0.18, 0)
              : new THREE.BoxGeometry(1, 1, 1);
    const mesh = new THREE.Mesh(geometry, makeMaterial(object.color, object.opacity ?? 1));
    mesh.userData.clayTone = 'body';
    mesh.position.set(...object.position);
    mesh.rotation.set(...toRad(object.rotation));
    mesh.scale.set(...object.scale);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    setObjectId(mesh, object.id);
    return mesh;
};

const createLightMesh = (object: LightObject) => {
    const group = new THREE.Group();
    const color = new THREE.Color(object.color);
    let lamp: THREE.Light;
    if (object.light === 'point') {
        lamp = new THREE.PointLight(color, object.intensity, object.distance ?? 14, object.decay ?? 2);
    } else if (object.light === 'spot') {
        const spot = new THREE.SpotLight(
            color,
            object.intensity,
            object.distance ?? 16,
            THREE.MathUtils.degToRad(object.angle ?? 35),
            object.penumbra ?? 0.25,
            object.decay ?? 2,
        );
        const target = new THREE.Object3D();
        target.position.set(0, 0, -1);
        group.add(target);
        spot.target = target;
        lamp = spot;
    } else {
        const dir = new THREE.DirectionalLight(color, object.intensity);
        const target = new THREE.Object3D();
        target.position.set(0, 0, -1);
        group.add(target);
        dir.target = target;
        lamp = dir;
    }
    lamp.userData.isDirectorLight = true;
    group.add(lamp);
    const helper = new THREE.Group();
    helper.userData.isDirectorGizmo = true;
    helper.userData.isLightHelper = true;
    const helperMat = new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.92 });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), helperMat);
    helper.add(ball);
    if (object.light !== 'point') {
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.72, 8), helperMat);
        shaft.rotation.x = Math.PI / 2;
        shaft.position.z = -0.36;
        helper.add(shaft);
    }
    if (object.light === 'spot') {
        const cone = new THREE.Mesh(
            new THREE.ConeGeometry(0.28, 0.55, 16, 1, true),
            new THREE.MeshBasicMaterial({ color, wireframe: true, depthTest: false }),
        );
        cone.rotation.x = Math.PI / 2;
        cone.position.z = -0.62;
        helper.add(cone);
    }
    group.add(helper);
    group.position.set(...object.position);
    group.rotation.set(...toRad(object.rotation));
    setObjectId(group, object.id);
    return group;
};

const syncLightParams = (mesh: THREE.Object3D, object: LightObject) => {
    mesh.traverse((child) => {
        const light = child as THREE.Light;
        if (light.userData.isDirectorLight) {
            light.color.set(object.color);
            light.intensity = object.intensity;
            if ((light as THREE.PointLight).isPointLight) {
                (light as THREE.PointLight).distance = object.distance ?? 14;
                (light as THREE.PointLight).decay = object.decay ?? 2;
            }
            if ((light as THREE.SpotLight).isSpotLight) {
                const spot = light as THREE.SpotLight;
                spot.distance = object.distance ?? 16;
                spot.decay = object.decay ?? 2;
                spot.angle = THREE.MathUtils.degToRad(object.angle ?? 35);
                spot.penumbra = object.penumbra ?? 0.25;
            }
        }
        const childMesh = child as THREE.Mesh;
        if (childMesh.isMesh && (child.userData.isLightHelper || child.parent?.userData.isLightHelper)) {
            const mat = childMesh.material as THREE.MeshBasicMaterial;
            mat.color?.set(object.color);
        }
    });
};

const createImportedGltfPropMesh = (object: PropObject, source: THREE.Object3D) => {
    const group = new THREE.Group();
    const model = cloneSkeleton(source) as THREE.Object3D;
    model.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
    });
    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const scale = 1.6 / maxDim;
    model.scale.setScalar(scale);
    model.position.x -= center.x * scale;
    model.position.z -= center.z * scale;
    model.position.y -= box.min.y * scale;
    group.add(model);
    group.position.set(...object.position);
    group.rotation.set(...toRad(object.rotation));
    group.scale.set(...object.scale);
    setObjectId(group, object.id);
    return group;
};

const createGltfPropMesh = (object: PropObject, source: THREE.Object3D) => {
    const group = new THREE.Group();
    const model = cloneSkeleton(source) as THREE.Object3D;
    // 模板已是白膜；实例只克隆材质并上色，避免 dispose 掉共享模板
    const tint = object.color || '#d8d4cc';
    model.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const paint = (mat: THREE.Material) => {
            const next = mat.clone();
            if ('color' in next) (next as THREE.MeshStandardMaterial).color.set(tint);
            if ('map' in next) (next as THREE.MeshStandardMaterial).map = null;
            if ('vertexColors' in next) (next as THREE.MeshStandardMaterial).vertexColors = false;
            next.userData.tinted = true;
            return next;
        };
        if (Array.isArray(mesh.material)) {
            mesh.material = mesh.material.map(paint);
        } else if (mesh.material) {
            mesh.material = paint(mesh.material);
        } else {
            mesh.material = makeClayMaterial(tint);
            (mesh.material as THREE.Material).userData.tinted = true;
        }
    });
    const def = getPropModel(object.modelId);
    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const targetWidth = def?.targetWidth;
    const scale = targetWidth
        ? targetWidth / Math.max(size.x, size.z, 0.001)
        : (def?.targetHeight ?? 1) / Math.max(size.y, 0.001);
    model.scale.setScalar(scale);
    model.position.x -= center.x * scale;
    model.position.z -= center.z * scale;
    model.position.y -= box.min.y * scale;
    group.add(model);
    group.position.set(...object.position);
    group.rotation.set(...toRad(object.rotation));
    group.scale.set(...object.scale);
    setObjectId(group, object.id);
    return group;
};

const createPropMesh = (object: PropObject, gltfTemplate?: THREE.Object3D | null) => {
    if (gltfTemplate && object.modelUrl) return createImportedGltfPropMesh(object, gltfTemplate);
    if (gltfTemplate) return createGltfPropMesh(object, gltfTemplate);
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: object.color, roughness: 0.7, metalness: 0.1 });
    const darkMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(object.color).multiplyScalar(0.55), roughness: 0.75, metalness: 0.05 });
    mat.userData.clayTone = 'body';
    darkMat.userData.clayTone = 'detail';
    const add = (geometry: THREE.BufferGeometry, position: Vec3, material: THREE.Material = mat) => {
        const m = new THREE.Mesh(geometry, material);
        m.position.set(...position);
        m.castShadow = true;
        m.receiveShadow = true;
        group.add(m);
        return m;
    };
    switch (object.prop) {
        case 'chair':
            add(new THREE.BoxGeometry(0.5, 0.08, 0.5), [0, 0.45, 0]);
            add(new THREE.BoxGeometry(0.5, 0.6, 0.08), [0, 0.8, -0.22]);
            [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.22], [0.2, 0.22]].forEach(([x, z]) => add(new THREE.BoxGeometry(0.06, 0.45, 0.06), [x, 0.22, z], darkMat));
            break;
        case 'table':
            add(new THREE.BoxGeometry(1.2, 0.08, 0.8), [0, 0.72, 0]);
            [[-0.52, -0.32], [0.52, -0.32], [-0.52, 0.32], [0.52, 0.32]].forEach(([x, z]) => add(new THREE.BoxGeometry(0.08, 0.7, 0.08), [x, 0.35, z], darkMat));
            break;
        case 'sofa':
            add(new THREE.BoxGeometry(1.4, 0.3, 0.7), [0, 0.35, 0]);
            add(new THREE.BoxGeometry(1.4, 0.55, 0.18), [0, 0.62, -0.35]);
            add(new THREE.BoxGeometry(0.2, 0.5, 0.7), [-0.72, 0.42, 0]);
            add(new THREE.BoxGeometry(0.2, 0.5, 0.7), [0.72, 0.42, 0]);
            break;
        case 'arch':
            add(new THREE.BoxGeometry(0.3, 2.2, 0.3), [-0.9, 1.1, 0]);
            add(new THREE.BoxGeometry(0.3, 2.2, 0.3), [0.9, 1.1, 0]);
            add(new THREE.BoxGeometry(2.1, 0.3, 0.3), [0, 2.2, 0]);
            break;
        case 'stairs':
            for (let i = 0; i < 5; i++) add(new THREE.BoxGeometry(0.9, 0.2, 0.35), [0, 0.1 + i * 0.2, 0.8 - i * 0.35]);
            break;
        case 'door':
            add(new THREE.BoxGeometry(0.12, 2, 0.9), [0, 1, 0]);
            add(new THREE.BoxGeometry(0.2, 0.1, 1.0), [0, 2.05, 0]);
            break;
        case 'window':
            add(new THREE.BoxGeometry(0.1, 1.1, 1.4), [0, 1.4, 0]);
            add(new THREE.BoxGeometry(0.06, 1.0, 1.3), [0, 1.4, 0], new THREE.MeshStandardMaterial({ color: '#bfe3f0', transparent: true, opacity: 0.45, roughness: 0.2, metalness: 0.1 })).userData.clayTone = 'secondary';
            break;
        case 'tree':
            add(new THREE.CylinderGeometry(0.14, 0.2, 1.2, 12), [0, 0.6, 0], darkMat);
            add(new THREE.SphereGeometry(0.75, 18, 14), [0, 1.6, 0]);
            add(new THREE.SphereGeometry(0.5, 16, 12), [0.35, 2.1, 0.1]);
            break;
        case 'car':
            add(new THREE.BoxGeometry(1.9, 0.5, 0.9), [0, 0.55, 0]);
            add(new THREE.BoxGeometry(0.9, 0.4, 0.8), [-0.2, 0.95, 0], new THREE.MeshStandardMaterial({ color: '#2c3e50', roughness: 0.35, metalness: 0.4 })).userData.clayTone = 'secondary';
            [[-0.6, -0.42], [0.6, -0.42], [-0.6, 0.42], [0.6, 0.42]].forEach(([x, z]) => add(new THREE.CylinderGeometry(0.22, 0.22, 0.12, 18), [x, 0.22, z], darkMat).rotation.x = Math.PI / 2);
            break;
        case 'plant':
            add(new THREE.CylinderGeometry(0.22, 0.16, 0.4, 14), [0, 0.2, 0], darkMat);
            add(new THREE.SphereGeometry(0.45, 16, 12), [0, 0.75, 0]);
            add(new THREE.ConeGeometry(0.3, 0.6, 12), [0.2, 1.15, 0.1]);
            break;
        case 'building':
            add(new THREE.BoxGeometry(2.2, 3.2, 1.8), [0, 1.6, 0]);
            add(new THREE.BoxGeometry(2.4, 0.2, 2.0), [0, 3.3, 0], darkMat);
            break;
        case 'road':
            add(new THREE.BoxGeometry(4.0, 0.08, 2.0), [0, 0.04, 0], darkMat);
            add(new THREE.BoxGeometry(0.12, 0.02, 1.6), [0, 0.09, 0]);
            break;
    }
    group.position.set(...object.position);
    group.rotation.set(...toRad(object.rotation));
    group.scale.set(...object.scale);
    setObjectId(group, object.id);
    return group;
};

const CAMERA_FRUSTUM_NEAR = 0.1;
const CAMERA_FRUSTUM_FAR = 0.85;
const CAMERA_FRUSTUM_ASPECT = 16 / 9;
const CAMERA_SPATIAL_LINE_SELECTED = '#EFD77A';
const CAMERA_SPATIAL_LINE_IDLE = '#B7A66A';
const CAMERA_SPATIAL_LINE_WIDTH = 2.5;

/** 与场景机位 PerspectiveCamera 一致：-Z 为取景方向（区别于 Group.lookAt 的 +Z） */
const alignObjectToCameraView = (object: THREE.Object3D, position: Vec3, lookAt: Vec3) => {
    const align = new THREE.PerspectiveCamera();
    align.position.set(...position);
    align.lookAt(new THREE.Vector3(...lookAt));
    object.position.copy(align.position);
    object.quaternion.copy(align.quaternion);
};

const createCameraFrustumWireframe = (fov: number, selected: boolean) => {
    const fovRad = THREE.MathUtils.degToRad(fov);
    const slope = Math.tan(fovRad * 0.5);
    const nearH = CAMERA_FRUSTUM_NEAR * slope;
    const nearW = nearH * CAMERA_FRUSTUM_ASPECT;
    const farH = CAMERA_FRUSTUM_FAR * slope;
    const farW = farH * CAMERA_FRUSTUM_ASPECT;

    const near = [
        new THREE.Vector3(-nearW, nearH, -CAMERA_FRUSTUM_NEAR),
        new THREE.Vector3(nearW, nearH, -CAMERA_FRUSTUM_NEAR),
        new THREE.Vector3(nearW, -nearH, -CAMERA_FRUSTUM_NEAR),
        new THREE.Vector3(-nearW, -nearH, -CAMERA_FRUSTUM_NEAR),
    ];
    const far = [
        new THREE.Vector3(-farW, farH, -CAMERA_FRUSTUM_FAR),
        new THREE.Vector3(farW, farH, -CAMERA_FRUSTUM_FAR),
        new THREE.Vector3(farW, -farH, -CAMERA_FRUSTUM_FAR),
        new THREE.Vector3(-farW, -farH, -CAMERA_FRUSTUM_FAR),
    ];
    const apex = new THREE.Vector3(0, 0, 0);
    const points = [
        near[0], near[1], near[1], near[2], near[2], near[3], near[3], near[0],
        far[0], far[1], far[1], far[2], far[2], far[3], far[3], far[0],
        near[0], far[0], near[1], far[1], near[2], far[2], near[3], far[3],
        apex, far[0], apex, far[1], apex, far[2], apex, far[3],
    ];
    const geometry = new LineSegmentsGeometry();
    geometry.setPositions(points.flatMap((point) => point.toArray()));
    const material = new LineMaterial({
        color: selected ? CAMERA_SPATIAL_LINE_SELECTED : CAMERA_SPATIAL_LINE_IDLE,
        // 选中仅改变透明度，不再加粗，避免与变换轴争夺视觉焦点。
        linewidth: CAMERA_SPATIAL_LINE_WIDTH,
        transparent: true,
        opacity: selected ? 0.1 : 0.62,
        depthTest: true,
        depthWrite: false,
        toneMapped: false,
    });
    return new LineSegments2(geometry, material);
};

const TOP_CAMERA_FRUSTUM_LENGTH = 9.2;
const TOP_CAMERA_COMPACT_FRUSTUM_LENGTH = 1.25;
/** 俯视摄像机 UI 贴在地面网格上，不跟随真实机位高度 */
const TOP_CAMERA_GROUND_Y = 0.04;

/** 俯视旋转热区光标：环形双向箭头 */
const TOP_CAMERA_ROTATE_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">`
    + `<g fill="none" stroke="#f4f4f5" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">`
    + `<path d="M24.5 16a8.5 8.5 0 1 0-2.4 5.9"/>`
    + `<path d="M24.5 11.2V16h-4.8"/>`
    + `<path d="M7.5 16a8.5 8.5 0 0 0 2.4 5.9"/>`
    + `<path d="M7.5 20.8V16H12.3"/>`
    + `</g>`
    + `<circle cx="16" cy="16" r="1.6" fill="#f4f4f5"/>`
    + `</svg>`,
)}") 16 16, grab`;

const topCameraControlCursor = (kind: TopViewCameraControlDrag['kind']) => (
    kind === 'rotate' ? TOP_CAMERA_ROTATE_CURSOR : 'ew-resize'
);

const getTopCameraYaw = (object: CameraObject) => {
    const dx = object.lookAt[0] - object.position[0];
    const dz = object.lookAt[2] - object.position[2];
    if (Math.hypot(dx, dz) < 0.001) return 0;
    return Math.atan2(-dx, -dz);
};

const applyTopCameraOrientation = (target: THREE.Object3D, object: CameraObject) => {
    target.position.set(object.position[0], TOP_CAMERA_GROUND_Y, object.position[2]);
    target.rotation.set(0, getTopCameraYaw(object), 0);
};

const topCameraLocalToWorld = (object: CameraObject, x: number, z: number) => {
    const yaw = getTopCameraYaw(object);
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    return new THREE.Vector3(
        object.position[0] + cos * x + sin * z,
        TOP_CAMERA_GROUND_Y + 0.04,
        object.position[2] - sin * x + cos * z,
    );
};

const getTopCameraControlPoints = (object: CameraObject) => {
    const halfWidth = Math.tan(THREE.MathUtils.degToRad(object.fov * 0.5)) * TOP_CAMERA_FRUSTUM_LENGTH;
    const handleT = 0.38;
    return {
        // qiaodomayi 的旋转热区位于机身正前方的小三角，而不是机身侧面的额外圆环。
        rotate: topCameraLocalToWorld(object, 0, -0.33),
        left: topCameraLocalToWorld(object, -halfWidth * handleT, -TOP_CAMERA_FRUSTUM_LENGTH * handleT),
        right: topCameraLocalToWorld(object, halfWidth * handleT, -TOP_CAMERA_FRUSTUM_LENGTH * handleT),
    };
};

const createTopCameraTrapezoidGeometry = (
    backWidth: number,
    frontWidth: number,
    backZ: number,
    frontZ: number,
    y = 0.09,
) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([
        -backWidth * 0.5, y, backZ,
        backWidth * 0.5, y, backZ,
        frontWidth * 0.5, y, frontZ,
        -frontWidth * 0.5, y, frontZ,
    ], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.computeVertexNormals();
    return geometry;
};

const createTopCameraTriangleGeometry = (width: number, backZ: number, tipZ: number, y = 0.095) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([
        -width * 0.5, y, backZ,
        width * 0.5, y, backZ,
        0, y, tipZ,
    ], 3));
    geometry.setIndex([0, 1, 2]);
    geometry.computeVertexNormals();
    return geometry;
};

const createTopCameraRoundedRectGeometry = (width: number, depth: number, radius: number, y = 0.02) => {
    const shape = new THREE.Shape();
    const hw = width * 0.5;
    const hd = depth * 0.5;
    const r = Math.min(radius, hw, hd);
    shape.moveTo(-hw + r, -hd);
    shape.lineTo(hw - r, -hd);
    shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
    shape.lineTo(hw, hd - r);
    shape.quadraticCurveTo(hw, hd, hw - r, hd);
    shape.lineTo(-hw + r, hd);
    shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
    shape.lineTo(-hw, -hd + r);
    shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
    const geometry = new THREE.ShapeGeometry(shape);
    // Shape 在 XY，转到 XZ 贴地：绕 X -90°
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, y, 0);
    return geometry;
};

const createTopCameraMesh = (object: CameraObject, selected: boolean) => {
    const group = new THREE.Group();
    group.userData.isTopViewCameraRepresentation = true;

    const bodyColor = new THREE.Color(selected ? '#EFD77A' : '#B7A66A');
    const lensColor = new THREE.Color(selected ? '#F6E4A2' : '#C4B07A');
    const markerColor = new THREE.Color(selected ? '#EFD77A' : '#A8945C');
    const bodyMaterial = new THREE.MeshBasicMaterial({
        color: bodyColor,
        transparent: true,
        opacity: selected ? 0.92 : 0.78,
        depthWrite: false,
        side: THREE.DoubleSide,
    });
    const lensMaterial = new THREE.MeshBasicMaterial({
        color: lensColor,
        transparent: true,
        opacity: selected ? 0.95 : 0.82,
        depthWrite: false,
        side: THREE.DoubleSide,
    });

    // 机身：圆角矩形贴在网格上（-Z 为镜头朝向）
    const body = new THREE.Mesh(
        createTopCameraRoundedRectGeometry(0.52, 0.4, 0.08, 0.02),
        bodyMaterial,
    );
    body.position.set(0, 0, 0.28);
    body.renderOrder = 21;
    group.add(body);

    // 镜头：前侧梯形，略微外扩
    const lens = new THREE.Mesh(
        createTopCameraTrapezoidGeometry(0.34, 0.42, 0.08, -0.16, 0.022),
        lensMaterial,
    );
    lens.renderOrder = 22;
    group.add(lens);

    // 方向三角：落在视锥近端，指示朝向
    const directionMarker = new THREE.Mesh(
        createTopCameraTriangleGeometry(0.28, -0.18, -0.48, 0.028),
        new THREE.MeshBasicMaterial({
            color: markerColor,
            transparent: true,
            opacity: selected ? 0.98 : 0.9,
            depthTest: false,
            depthWrite: false,
            side: THREE.DoubleSide,
        }),
    );
    directionMarker.renderOrder = 23;
    directionMarker.userData.topCameraControl = 'rotate';
    group.add(directionMarker);

    const frustumLength = selected ? TOP_CAMERA_FRUSTUM_LENGTH : TOP_CAMERA_COMPACT_FRUSTUM_LENGTH;
    const halfWidth = Math.tan(THREE.MathUtils.degToRad(object.fov * 0.5)) * frustumLength;
    const apexZ = -0.48;
    const fillGeometry = new THREE.BufferGeometry();
    fillGeometry.setAttribute('position', new THREE.Float32BufferAttribute([
        0, 0.018, apexZ,
        -halfWidth, 0.018, -frustumLength,
        halfWidth, 0.018, -frustumLength,
    ], 3));
    fillGeometry.setIndex([0, 1, 2]);
    fillGeometry.computeVertexNormals();
    // 暖黄色空间范围与蓝色摄像机机身形成清晰的冷暖区分。
    const frustumColor = new THREE.Color(selected ? CAMERA_SPATIAL_LINE_SELECTED : CAMERA_SPATIAL_LINE_IDLE);
    const fill = new THREE.Mesh(fillGeometry, new THREE.ShaderMaterial({
        uniforms: {
            tint: { value: frustumColor },
            nearOpacity: { value: selected ? 0.22 : 0.12 },
            farOpacity: { value: selected ? 0.04 : 0.02 },
            apexZ: { value: apexZ },
            endZ: { value: -frustumLength },
        },
        vertexShader: `
            varying float vFade;
            uniform float apexZ;
            uniform float endZ;
            void main() {
                vFade = clamp((position.z - apexZ) / (endZ - apexZ), 0.0, 1.0);
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
        fragmentShader: `
            varying float vFade;
            uniform vec3 tint;
            uniform float nearOpacity;
            uniform float farOpacity;
            void main() {
                float eased = smoothstep(0.0, 1.0, vFade);
                gl_FragColor = vec4(tint, mix(nearOpacity, farOpacity, eased));
            }
        `,
        transparent: true,
        side: THREE.DoubleSide,
        depthTest: true,
        depthWrite: false,
        toneMapped: false,
    }));
    fill.renderOrder = 8;
    group.add(fill);

    const edgePoints = [
        new THREE.Vector3(0, 0.03, apexZ), new THREE.Vector3(-halfWidth, 0.03, -frustumLength),
        new THREE.Vector3(0, 0.03, apexZ), new THREE.Vector3(halfWidth, 0.03, -frustumLength),
    ];
    const edgeGeometry = new LineSegmentsGeometry();
    edgeGeometry.setPositions(edgePoints.flatMap((point) => point.toArray()));
    const edgeNearColor = frustumColor.clone().offsetHSL(0, 0, 0.1);
    const edgeFarColor = frustumColor.clone().multiplyScalar(0.45);
    edgeGeometry.setColors([
        edgeNearColor.r, edgeNearColor.g, edgeNearColor.b,
        edgeFarColor.r, edgeFarColor.g, edgeFarColor.b,
        edgeNearColor.r, edgeNearColor.g, edgeNearColor.b,
        edgeFarColor.r, edgeFarColor.g, edgeFarColor.b,
    ]);
    const edges = new LineSegments2(
        edgeGeometry,
        new LineMaterial({
            vertexColors: true,
            linewidth: CAMERA_SPATIAL_LINE_WIDTH,
            transparent: true,
            opacity: selected ? 0.72 : 0.42,
            depthTest: true,
            depthWrite: false,
            toneMapped: false,
        }),
    );
    edges.renderOrder = 12;
    group.add(edges);

    if (selected) {
        const handleOuterMaterial = new THREE.MeshBasicMaterial({ color: CAMERA_SPATIAL_LINE_SELECTED, depthTest: false, depthWrite: false });
        const handleInnerMaterial = new THREE.MeshBasicMaterial({ color: '#2a2618', depthTest: false, depthWrite: false });
        const handleT = 0.38;
        const yAxis = new THREE.Vector3(0, 1, 0);
        const addFovHandle = (side: 'left' | 'right', x: number) => {
            const handle = new THREE.Group();
            handle.position.set(x * handleT, 0.06, -frustumLength * handleT);
            // Capsule 默认沿 Y；对齐到视锥边线方向，使拉杆与边线平行
            const edgeDir = new THREE.Vector3(x, 0, -frustumLength).normalize();
            handle.quaternion.setFromUnitVectors(yAxis, edgeDir);
            const outer = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.25, 5, 10), handleOuterMaterial);
            outer.renderOrder = 25;
            const inner = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.19, 5, 10), handleInnerMaterial);
            inner.position.y = -0.006;
            inner.renderOrder = 26;
            handle.userData.topCameraControl = side === 'left' ? 'fov-left' : 'fov-right';
            handle.add(outer, inner);
            group.add(handle);
        };
        addFovHandle('left', -halfWidth);
        addFovHandle('right', halfWidth);
    }

    applyTopCameraOrientation(group, object);
    setObjectId(group, object.id);
    return group;
};

const createCameraMesh = (object: CameraObject, selected: boolean, topView = false) => {
    if (topView) return createTopCameraMesh(object, selected);
    const group = new THREE.Group();
    const bodyColor = selected ? '#38bdf8' : object.color;
    const bodyMaterial = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.5, metalness: 0.25 });
    const trimMaterial = new THREE.MeshStandardMaterial({ color: '#23272f', roughness: 0.4, metalness: 0.6 });
    const lensMaterial = new THREE.MeshStandardMaterial({ color: '#0b0e13', roughness: 0.25, metalness: 0.7 });
    const CAMERA_BODY_SCALE = 0.6;
    const cameraBody = new THREE.Group();
    // 机身（-Z 为镜头朝向，与视锥一致）
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.28, 0.52), bodyMaterial);
    body.position.set(0, 0.05, 0.2);
    body.castShadow = true;
    cameraBody.add(body);
    // 镜头筒
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.115, 0.3, 20), lensMaterial);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0, 0.05, -0.12);
    lens.castShadow = true;
    cameraBody.add(lens);
    // 镜头前圈
    const lensRing = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.018, 12, 24), trimMaterial);
    lensRing.position.set(0, 0.05, -0.27);
    cameraBody.add(lensRing);
    // 取景器棱镜
    const prism = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.16), trimMaterial);
    prism.position.set(0, 0.24, 0.16);
    prism.castShadow = true;
    cameraBody.add(prism);
    // 顶部提手
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.07, 0.28), bodyMaterial);
    handle.position.set(0, 0.33, 0.02);
    cameraBody.add(handle);
    // 相机模型整体缩小（视锥保持不变）
    cameraBody.scale.setScalar(CAMERA_BODY_SCALE);
    cameraBody.userData.gizmoPivotRoot = true;
    const frustum = createCameraFrustumWireframe(object.fov, selected);
    frustum.userData.isHelper = true;
    group.add(cameraBody, frustum);
    applyCameraOrientation(group, object);
    setObjectId(group, object.id);
    return group;
};

const makeSceneCamera = (object: CameraObject, aspect = 16 / 9) => {
    const camera = new THREE.PerspectiveCamera(object.fov, aspect, 0.1, 80);
    applyLookAtWithRoll(camera, object);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    return camera;
};

export const Viewport3D = forwardRef<Viewport3DHandle, Viewport3DProps>(({
    objects,
    selectedId,
    settings,
    viewMode,
    tool,
    aspectRatio,
    playing = false,
    playheadFrame = 0,
    totalFrames = 1,
    timelineCameraId = null,
    onSelect,
    onObjectTransform,
    onBlankClick,
    onStandingReady,
    livePreviewCameraId = null,
    pipPreviewCanvasRef,
    panelPreviewCanvasRef,
    lockCameraToView = false,
    transformSpace = 'world',
    isolatedId = null,
    hideChrome = false,
    controlCharacterId = null,
    characterAnimationId = null,
    onControlTick,
    cameraKeyframes = [],
    objectKeyframes = [],
    pathDraft = null,
    onPathGesture,
    objectPathDraft = null,
    onObjectPathGesture,
    onPathFinish,
    frameInsets = null,
    clayMode = false,
    pathSubjectIds = null,
    pathHandles = null,
    onPathHandleDrag,
    previewSize,
}, ref) => {
    const mountRef = useRef<HTMLDivElement>(null);
    const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
    const topCameraNameRef = useRef<HTMLDivElement>(null);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const sceneRef = useRef<THREE.Scene | null>(null);
    const directorCameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    const topCameraRef = useRef<THREE.OrthographicCamera | null>(null);
    const sceneCameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    const frameRectRef = useRef<DirectorFrameRect | null>(null);
    const orbitRef = useRef<OrbitControls | null>(null);
    const cameraOrbitRef = useRef<OrbitControls | null>(null);
    const cameraOrbitDraggingRef = useRef(false);
    const lastLockedCameraIdRef = useRef<string | null>(null);
    const topOrbitRef = useRef<OrbitControls | null>(null);
    const transformRef = useRef<TransformControls | null>(null);
    const universalGizmoRef = useRef<UniversalGizmoHandle | null>(null);
    const worldRef = useRef<THREE.Group | null>(null);
    const selectableRef = useRef<THREE.Object3D[]>([]);
    const fbxTemplateRef = useRef<THREE.Object3D | null>(null);
    const poseFbxTemplatesRef = useRef<Partial<Record<PosePreset, THREE.Object3D>>>({});
    const propTemplatesRef = useRef(new Map<string, THREE.Object3D>());
    const propLoadInFlightRef = useRef(new Set<string>());
    const importedPropTemplatesRef = useRef(new Map<string, THREE.Object3D>());
    const importedPropLoadInFlightRef = useRef(new Set<string>());
    const customFbxTemplatesRef = useRef(new Map<string, THREE.Object3D>());
    const customFbxInFlightRef = useRef(new Set<string>());
    const panoramaTextureRef = useRef<THREE.Texture | null>(null);
    const movementKeysRef = useRef(new Set<string>());
    const cameraMovePatchRef = useRef<{ id: string; patch: Partial<CameraObject> } | null>(null);
    const sprintHeldRef = useRef(false);
    const crouchHeldRef = useRef(false);
    const crouchBlendRef = useRef(0);
    const controlBurstRef = useRef(false);
    const characterJumpRef = useRef<{ vy: number; groundY: number } | null>(null);
    const locomotionSourceRef = useRef<THREE.Object3D | null>(null);
    const locomotionLoadRef = useRef(false);
    const idleSourceRef = useRef<THREE.Object3D | null>(null);
    const idleLoadRef = useRef(false);
    const animationSourceRef = useRef(new Map<string, THREE.Object3D>());
    const animationLoadInFlightRef = useRef(new Set<string>());
    const characterAnimationPlaybackRef = useRef<CharacterLibraryPlayback | null>(null);
    const timelineAnimationRequestRef = useRef<{
        characterId: string;
        animationId: string;
        timeSeconds: number;
        mode: CharacterAnimationPlaybackMode;
    } | null>(null);
    const prevControlRef = useRef<string | null>(null);
    const ensureCharacterLocomotionRef = useRef<(mesh: THREE.Object3D) => CharacterLocomotion | null>(() => null);
    const disposedRef = useRef(false);
    const modelRefreshTimerRef = useRef<number | null>(null);
    const poseLoadInFlightRef = useRef(new Set<PosePreset>());
    const standingReadyReportedRef = useRef(false);
    const objectMeshesRef = useRef(new Map<string, THREE.Object3D>());
    const topViewYawRef = useRef(0);
    const objectSignaturesRef = useRef(new Map<string, string>());
    const selectedOutlineRootRef = useRef<THREE.Object3D | null>(null);
    const hoverOutlineRootRef = useRef<THREE.Object3D | null>(null);
    const hoverIdRef = useRef<string | null>(null);
    const backgroundKeyRef = useRef<string | null>(null);
    const gridRef = useRef<THREE.Object3D | null>(null);
    const panoramaRef = useRef<THREE.Mesh | null>(null);
    const groundRef = useRef<THREE.Object3D | null>(null);
    const referenceTextureRef = useRef<THREE.Texture | null>(null);
    const referencePlaneRef = useRef<THREE.Mesh | null>(null);
    const ambientLightRef = useRef<THREE.AmbientLight | null>(null);
    const keyLightRef = useRef<THREE.DirectionalLight | null>(null);
    const fillLightRef = useRef<THREE.DirectionalLight | null>(null);
    const toolRef = useRef<DirectorTool>(tool);
    const ikHandlesRef = useRef<THREE.Group | null>(null);
    const ikDragRef = useRef<{ id: string; kind: 'ik' | 'bone'; characterId: string } | null>(null);
    const ikCharacterIdRef = useRef<string | null>(null);
    const ikDragPlaneRef = useRef<THREE.Plane | null>(null);
    const ikFootYRef = useRef(0);
    const ikLastPointerRef = useRef({ x: 0, y: 0 });
    const lastGizmoPatchRef = useRef<{ id: string; patch: Partial<SceneObject> } | null>(null);
    const scaleDragStartRef = useRef<Vec3 | null>(null);
    const cameraAimDragRef = useRef<{ pivot: THREE.Vector3; offset: THREE.Vector3; startQuat: THREE.Quaternion } | null>(null);
    const playbackCameraRef = useRef<{ cameraId: string; position: Vec3; lookAt: Vec3; fov: number } | null>(null);
    const objectPlaybackRef = useRef(new Map<string, { position: Vec3; rotation: Vec3; scale: Vec3; opacity: number }>());
    const [modelRevision, setModelRevision] = useState(0);
    const [sceneLayoutRevision, setSceneLayoutRevision] = useState(0);
    const selectedIdRef = useRef<string | null>(selectedId);
    const objectsRef = useRef<SceneObject[]>(objects);
    const viewModeRef = useRef<DirectorViewMode>(viewMode);
    const aspectRatioRef = useRef<AspectRatio>(aspectRatio);
    const settingsRef = useRef<DirectorSceneSettings>(settings);

    const timelineCameraIdRef = useRef<string | null>(timelineCameraId);
    const captureCameraIdRef = useRef<string | null>(null);
    const captureCameraPoseRef = useRef<{ position: Vec3; lookAt: Vec3; fov: number } | null>(null);
    const playingRef = useRef(playing);
    const lockCameraToViewRef = useRef(lockCameraToView);
    const isolatedIdRef = useRef<string | null>(isolatedId);
    const hideChromeRef = useRef(hideChrome);
    const controlCharacterIdRef = useRef<string | null>(controlCharacterId);
    const characterAnimationIdRef = useRef<string | null>(characterAnimationId);
    const onObjectTransformRef = useRef(onObjectTransform);
    const onControlTickRef = useRef(onControlTick);
    const characterMovePatchRef = useRef<{ id: string; position: Vec3; rotation?: Vec3; pose?: PosePreset } | null>(null);
    const lastControlPoseRef = useRef<PosePreset | null>(null);
    const livePreviewCameraIdRef = useRef<string | null>(livePreviewCameraId);
    const pathDraftRef = useRef<CameraPathDraft | null>(pathDraft);
    const onPathGestureRef = useRef(onPathGesture);
    const objectPathDraftRef = useRef<ObjectPathDraft | null>(objectPathDraft);
    const onObjectPathGestureRef = useRef(onObjectPathGesture);
    const onPathFinishRef = useRef(onPathFinish);
    const frameInsetsRef = useRef<ViewportFrameInsets | null>(frameInsets);
    const gizmoModeRef = useRef<'translate' | 'rotate' | 'scale' | 'all'>('all');
    frameInsetsRef.current = frameInsets;
    const clayModeRef = useRef(clayMode);
    clayModeRef.current = clayMode;
    const pathHandlesRef = useRef(pathHandles);
    pathHandlesRef.current = pathHandles;
    const onPathHandleDragRef = useRef(onPathHandleDrag);
    onPathHandleDragRef.current = onPathHandleDrag;
    const hemisphereLightRef = useRef<THREE.HemisphereLight | null>(null);
    const pathOverlayRef = useRef<THREE.Group | null>(null);
    const heightLineRef = useRef<THREE.Group | null>(null);
    const previewSizeRef = useRef({ w: 320, h: 180 });
    selectedIdRef.current = selectedId;
    objectsRef.current = objects;
    viewModeRef.current = viewMode;
    aspectRatioRef.current = aspectRatio;
    toolRef.current = tool;
    settingsRef.current = settings;
    timelineCameraIdRef.current = timelineCameraId;
    playingRef.current = playing;
    lockCameraToViewRef.current = lockCameraToView;
    isolatedIdRef.current = isolatedId;
    hideChromeRef.current = hideChrome;
    controlCharacterIdRef.current = controlCharacterId;
    characterAnimationIdRef.current = characterAnimationId;
    onObjectTransformRef.current = onObjectTransform;
    onControlTickRef.current = onControlTick;
    const characterLabelsVisible = () => Boolean(settingsRef.current.showLabels);
    const pipPreviewCanvasFromPropsRef = useRef(pipPreviewCanvasRef);
    const panelPreviewCanvasFromPropsRef = useRef(panelPreviewCanvasRef);
    livePreviewCameraIdRef.current = livePreviewCameraId;
    pathDraftRef.current = pathDraft;
    onPathGestureRef.current = onPathGesture;
    objectPathDraftRef.current = objectPathDraft;
    onObjectPathGestureRef.current = onObjectPathGesture;
    onPathFinishRef.current = onPathFinish;
    previewSizeRef.current = previewSize ?? { w: 320, h: 180 };
    pipPreviewCanvasFromPropsRef.current = pipPreviewCanvasRef;
    panelPreviewCanvasFromPropsRef.current = panelPreviewCanvasRef;

    useEffect(() => {
        const canvas = rendererRef.current?.domElement;
        if (canvas) canvas.style.cursor = viewMode === 'top' ? 'grab' : '';
    }, [viewMode]);

    useEffect(() => {
        let cancelled = false;
        panoramaTextureRef.current?.dispose();
        panoramaTextureRef.current = null;
        if (!settings.panoramaImageUrl) {
            setSceneLayoutRevision((value) => value + 1);
            return () => { cancelled = true; };
        }
        new THREE.TextureLoader().load(
            settings.panoramaImageUrl,
            (texture) => {
                if (cancelled) {
                    texture.dispose();
                    return;
                }
                texture.colorSpace = THREE.SRGBColorSpace;
                panoramaTextureRef.current = texture;
                setSceneLayoutRevision((value) => value + 1);
            },
            undefined,
            () => {
                if (!cancelled) setSceneLayoutRevision((value) => value + 1);
            },
        );
        return () => { cancelled = true; };
    }, [settings.panoramaImageUrl]);

    useEffect(() => {
        let cancelled = false;
        referenceTextureRef.current?.dispose();
        referenceTextureRef.current = null;
        if (!settings.referenceImageUrl) {
            setSceneLayoutRevision((value) => value + 1);
            return () => { cancelled = true; };
        }
        new THREE.TextureLoader().load(
            settings.referenceImageUrl,
            (texture) => {
                if (cancelled) { texture.dispose(); return; }
                texture.colorSpace = THREE.SRGBColorSpace;
                referenceTextureRef.current = texture;
                setSceneLayoutRevision((value) => value + 1);
            },
            undefined,
            () => { if (!cancelled) setSceneLayoutRevision((value) => value + 1); },
        );
        return () => { cancelled = true; };
    }, [settings.referenceImageUrl]);

    /** 灯光 / 曝光设置（可复用），在建模灯后立即调用，设置变化时再调用 */
    const applyLighting = () => {
        const s = settingsRef.current;
        const ambient = ambientLightRef.current;
        const key = keyLightRef.current;
        const fill = fillLightRef.current;
        const renderer = rendererRef.current;
        if (!ambient || !renderer) return;
        const clay = clayModeRef.current;
        const hemisphere = hemisphereLightRef.current;
        ambient.color.set(s.ambientColor ?? '#ffffff');
        ambient.intensity = clay ? 0 : s.ambientIntensity ?? 0.58;
        // 白模布光：天空白 / 地面冷灰的半球光代替环境光，默认档位对应参考实现的 1.4 / 2.5 / 0.25。
        if (hemisphere) hemisphere.intensity = clay ? (s.ambientIntensity ?? 0.58) * (1.4 / 0.58) : 0;
        if (key) {
            key.color.set(s.keyColor ?? '#ffffff');
            key.intensity = (s.keyIntensity ?? 1.4) * (clay ? 2.5 / 1.4 : 1);
            const az = THREE.MathUtils.degToRad(s.keyAzimuth ?? 39);
            const el = THREE.MathUtils.degToRad(s.keyElevation ?? 51);
            key.position.set(Math.cos(az) * Math.cos(el) * 10, Math.sin(el) * 10, Math.sin(az) * Math.cos(el) * 10);
        }
        if (fill) {
            fill.color.set(clay ? '#edf1f7' : s.fillColor ?? '#a9c2c6');
            fill.intensity = (s.fillIntensity ?? 0.5) * (clay ? 0.5 : 1);
        }
        renderer.toneMappingExposure = s.exposure ?? 1;
    };

    useEffect(() => () => {
        panoramaTextureRef.current?.dispose();
        panoramaTextureRef.current = null;
        referenceTextureRef.current?.dispose();
        referenceTextureRef.current = null;
        referencePlaneRef.current = null;
    }, []);

    const flushCameraMove = () => {
        const pending = cameraMovePatchRef.current;
        if (!pending) return;
        cameraMovePatchRef.current = null;
        onObjectTransformRef.current(pending.id, pending.patch, false);
    };

    const getActiveCameraObject = (): CameraObject | undefined => {
        const forced = captureCameraIdRef.current;
        if (forced) {
            const camera = objectsRef.current.find((object): object is CameraObject => object.kind === 'camera' && object.id === forced);
            const pose = captureCameraPoseRef.current;
            return camera && pose ? { ...camera, position: [...pose.position], lookAt: [...pose.lookAt], fov: pose.fov } : camera;
        }
        const byId = new Map(objectsRef.current.map((object) => [object.id, object]));
        const isVisibleCamera = (object: SceneObject): object is CameraObject =>
            object.kind === 'camera' && isObjectVisibleInScene(object, byId);
        const pb = playbackCameraRef.current;
        if (pb) {
            const playingCam = objectsRef.current.find(
                (object) => object.id === pb.cameraId && isVisibleCamera(object),
            ) as CameraObject | undefined;
            if (playingCam) {
                return { ...playingCam, position: [...pb.position], lookAt: [...pb.lookAt], fov: pb.fov };
            }
        }
        const shotId = timelineCameraIdRef.current;
        if (shotId) {
            const shotCam = objectsRef.current.find(
                (object) => object.id === shotId && isVisibleCamera(object),
            ) as CameraObject | undefined;
            if (shotCam) return shotCam;
        }
        if (playingRef.current) return objectsRef.current.find(isVisibleCamera) as CameraObject | undefined;
        const selected = objectsRef.current.find(
            (object) => object.id === selectedIdRef.current && isVisibleCamera(object),
        ) as CameraObject | undefined;
        return selected ?? (objectsRef.current.find(isVisibleCamera) as CameraObject | undefined);
    };

    /** 模板加载完成后的场景刷新：短窗口合并多次加载，避免每个 FBX 到达都整树重建 */
    const scheduleModelRefresh = () => {
        if (disposedRef.current) return;
        if (modelRefreshTimerRef.current !== null) return;
        modelRefreshTimerRef.current = window.setTimeout(() => {
            modelRefreshTimerRef.current = null;
            if (disposedRef.current) return;
            setModelRevision((value) => value + 1);
        }, 100);
    };

    /** 懒加载姿势模型：仅当场景中实际用到该姿势时才拉取（stand 由常驻模板覆盖） */
    const ensurePoseTemplate = (pose: PosePreset) => {
        if (pose === 'stand') return;
        if (poseFbxTemplatesRef.current[pose] || poseLoadInFlightRef.current.has(pose)) return;
        const url = POSE_FBX_URLS[pose];
        if (!url) return;
        poseLoadInFlightRef.current.add(pose);
        loadFbxModel(
            url,
            (model) => {
                poseFbxTemplatesRef.current[pose] = model;
                poseLoadInFlightRef.current.delete(pose);
                scheduleModelRefresh();
            },
            () => {
                poseLoadInFlightRef.current.delete(pose);
            },
        );
    };

    const ensureLocomotionSource = () => {
        if (locomotionSourceRef.current || locomotionLoadRef.current) return;
        locomotionLoadRef.current = true;
        loadFbxModel(
            DRUNK_RUN_FBX_URL,
            (model) => {
                locomotionSourceRef.current = model;
            },
            () => {
                locomotionLoadRef.current = false;
            },
        );
    };

    const ensureIdleSource = () => {
        if (idleSourceRef.current || idleLoadRef.current) return;
        idleLoadRef.current = true;
        loadFbxModel(
            UNARMED_IDLE_FBX_URL,
            (model) => {
                idleSourceRef.current = model;
            },
            () => {
                idleLoadRef.current = false;
            },
        );
    };

    const ensureCharacterLocomotion = (mesh: THREE.Object3D): CharacterLocomotion | null => {
        const existing = mesh.userData.locomotion as CharacterLocomotion | undefined;
        const idleSource = idleSourceRef.current;
        if (existing) {
            if (!existing.idle && idleSource && attachIdleClip(existing, idleSource) && existing.current === 'idle') {
                fadeCharacterGait(existing, 'idle');
            }
            return existing;
        }
        const model = mesh.userData.characterModel as THREE.Object3D | undefined;
        const source = locomotionSourceRef.current;
        if (!model || !source) {
            ensureLocomotionSource();
            ensureIdleSource();
            return null;
        }
        ensureIdleSource();
        const created = createCharacterLocomotion(model, source, idleSource);
        if (created) {
            const squat = poseFbxTemplatesRef.current.squat;
            if (squat) attachCrouchClip(created, squat, 0.92);
            mesh.userData.locomotion = created;
        }
        return created;
    };
    ensureCharacterLocomotionRef.current = ensureCharacterLocomotion;

    const stopCharacterLibraryPlayback = (restorePose = true) => {
        const playback = characterAnimationPlaybackRef.current;
        if (!playback) return;
        playback.action.stop();
        playback.mixer.stopAllAction();
        playback.mixer.uncacheRoot(playback.model);
        characterAnimationPlaybackRef.current = null;
        if (!restorePose) return;
        const data = objectsRef.current.find((item) => item.id === playback.characterId);
        const mesh = objectMeshesRef.current.get(playback.characterId);
        const model = mesh?.userData.characterModel as THREE.Object3D | undefined;
        if (!model || data?.kind !== 'character') return;
        restoreRestBonePose(model);
        if (model.userData.sampledPose) applyFbxManualAdjust(model, data);
        else applyFbxPosePreset(model, data);
        applyBonePoseOverrides(model, data.bonePoses);
        refreshSkinnedMeshes(model);
    };

    const startCharacterLibraryPlayback = (
        characterId: string,
        animationId: string,
        source: THREE.Object3D,
        mode: CharacterAnimationPlaybackMode = 'loop',
        timelineDriven = false,
    ) => {
        const mesh = objectMeshesRef.current.get(characterId);
        const model = mesh?.userData.characterModel as THREE.Object3D | undefined;
        const rawClip = (source.animations ?? []).find((clip) => clip.tracks.length > 0 && clip.duration > 0.05);
        if (!mesh || !model || !rawClip) return false;
        const current = characterAnimationPlaybackRef.current;
        if (current?.characterId === characterId && current.animationId === animationId && current.model === model && current.mode === mode) {
            current.timelineDriven = timelineDriven;
            return true;
        }
        stopCharacterLibraryPlayback(true);
        const locomotion = mesh.userData.locomotion as CharacterLocomotion | undefined;
        stopCharacterLocomotion(locomotion);
        mesh.userData.locomotion = undefined;
        restoreRestBonePose(model);
        const clip = stripRootMotion(rawClip);
        clip.name = `director-library-${animationId}`;
        const mixer = new THREE.AnimationMixer(model);
        const action = mixer.clipAction(clip);
        action.enabled = true;
        action.clampWhenFinished = mode === 'once';
        action.setLoop(mode === 'loop' ? THREE.LoopRepeat : THREE.LoopOnce, mode === 'loop' ? Infinity : 1);
        action.reset().play();
        mixer.update(0);
        characterAnimationPlaybackRef.current = { characterId, animationId, model, mixer, action, mode, timelineDriven };
        return true;
    };

    const applyTimelineCharacterAnimation = (source: THREE.Object3D, request: NonNullable<typeof timelineAnimationRequestRef.current>) => {
        if (timelineAnimationRequestRef.current !== request) return;
        if (!startCharacterLibraryPlayback(request.characterId, request.animationId, source, request.mode, true)) return;
        const playback = characterAnimationPlaybackRef.current;
        if (!playback || playback.characterId !== request.characterId || playback.animationId !== request.animationId) return;
        playback.mixer.setTime(Math.max(0, request.timeSeconds));
        refreshSkinnedMeshes(playback.model);
    };

    useEffect(() => {
        let cancelled = false;
        const characterId = controlCharacterId;
        const animation = getDirectorCharacterAnimation(characterAnimationId);
        if (!characterId || !animation) {
            if (!characterAnimationPlaybackRef.current?.timelineDriven) stopCharacterLibraryPlayback(true);
            return () => { cancelled = true; };
        }
        const current = characterAnimationPlaybackRef.current;
        if (current && (current.characterId !== characterId || current.animationId !== animation.id)) {
            stopCharacterLibraryPlayback(true);
        }
        const play = (source: THREE.Object3D) => {
            if (cancelled || controlCharacterIdRef.current !== characterId || characterAnimationIdRef.current !== animation.id) return;
            startCharacterLibraryPlayback(characterId, animation.id, source);
        };
        const cached = animationSourceRef.current.get(animation.id);
        if (cached) {
            play(cached);
            return () => { cancelled = true; };
        }
        if (!animationLoadInFlightRef.current.has(animation.id)) {
            animationLoadInFlightRef.current.add(animation.id);
            loadFbxModel(
                animation.url,
                (source) => {
                    animationLoadInFlightRef.current.delete(animation.id);
                    animationSourceRef.current.set(animation.id, source);
                    const request = timelineAnimationRequestRef.current;
                    if (request?.animationId === animation.id) applyTimelineCharacterAnimation(source, request);
                    play(source);
                    setModelRevision((revision) => revision + 1);
                },
                () => {
                    animationLoadInFlightRef.current.delete(animation.id);
                },
            );
        }
        return () => { cancelled = true; };
    }, [characterAnimationId, controlCharacterId, modelRevision]);

    useEffect(() => () => {
        stopCharacterLibraryPlayback(false);
        timelineAnimationRequestRef.current = null;
        animationSourceRef.current.clear();
        animationLoadInFlightRef.current.clear();
    }, []);

    useEffect(() => {
        const prev = prevControlRef.current;
        if (prev && prev !== controlCharacterId) {
            if (characterAnimationPlaybackRef.current?.characterId === prev && !characterAnimationPlaybackRef.current.timelineDriven) {
                stopCharacterLibraryPlayback(false);
            }
            const mesh = objectMeshesRef.current.get(prev);
            const pending = characterMovePatchRef.current;
            if (pending) {
                characterMovePatchRef.current = null;
                onObjectTransformRef.current(pending.id, {
                    position: pending.position,
                    ...(pending.rotation ? { rotation: pending.rotation } : {}),
                    ...(pending.pose ? { pose: pending.pose } : {}),
                } as Partial<SceneObject>, false);
            }
            const jump = characterJumpRef.current;
            if (jump && mesh) mesh.position.y = jump.groundY;
            characterJumpRef.current = null;
            crouchHeldRef.current = false;
            crouchBlendRef.current = 0;
            controlBurstRef.current = false;
            lastControlPoseRef.current = null;
            const loco = mesh?.userData.locomotion as CharacterLocomotion | undefined;
            stopCharacterLocomotion(loco);
            const model = mesh?.userData.characterModel as THREE.Object3D | undefined;
            const data = objectsRef.current.find((item) => item.id === prev);
            if (model && data?.kind === 'character') {
                restoreRestBonePose(model);
                applyFbxPosePreset(model, { ...data, pose: 'stand' } as CharacterObject);
                applyBonePoseOverrides(model, data.bonePoses);
                refreshSkinnedMeshes(model);
            }
            if (mesh) mesh.userData.locomotion = undefined;
        }
        prevControlRef.current = controlCharacterId;
        if (controlCharacterId) {
            ensureLocomotionSource();
            ensureIdleSource();
            ensurePoseTemplate('squat');
        }
    }, [controlCharacterId]);

    const ensureCustomFbx = (url?: string) => {
        if (!url || customFbxTemplatesRef.current.has(url) || customFbxInFlightRef.current.has(url)) return;
        customFbxInFlightRef.current.add(url);
        loadFbxModel(
            url,
            (model) => {
                customFbxTemplatesRef.current.set(url, model);
                customFbxInFlightRef.current.delete(url);
                scheduleModelRefresh();
            },
            () => {
                customFbxInFlightRef.current.delete(url);
            },
        );
    };

    const ensurePropTemplate = (modelId?: string) => {
        if (!modelId || propTemplatesRef.current.has(modelId) || propLoadInFlightRef.current.has(modelId)) return;
        const def = getPropModel(modelId);
        if (!def) return;
        propLoadInFlightRef.current.add(modelId);
        loadGltfModel(
            getPropModelUrl(def.file),
            (model) => {
                propTemplatesRef.current.set(modelId, model);
                propLoadInFlightRef.current.delete(modelId);
                scheduleModelRefresh();
            },
            () => {
                propLoadInFlightRef.current.delete(modelId);
            },
        );
    };

    const ensureImportedPropTemplate = (modelUrl?: string) => {
        const url = String(modelUrl || '').trim();
        if (!url || importedPropTemplatesRef.current.has(url) || importedPropLoadInFlightRef.current.has(url)) return;
        importedPropLoadInFlightRef.current.add(url);
        loadImportedGltfModel(
            url,
            (model) => {
                importedPropTemplatesRef.current.set(url, model);
                importedPropLoadInFlightRef.current.delete(url);
                scheduleModelRefresh();
            },
            () => {
                importedPropLoadInFlightRef.current.delete(url);
            },
        );
    };

    const setDirectorOverlayVisible = (visible: boolean) => {
        const cameraView = viewModeRef.current === 'camera';
        // 播放中灯光标记和机位线框都不显示；小监视器每帧恢复叠加层时也要遵守，否则会闪回。
        const hideStageHelpers = cameraView || playingRef.current;
        worldRef.current?.traverse((child) => {
            if (!child.userData.isDirectorGizmo) return;
            if (!visible) {
                child.visible = false;
                return;
            }
            if (cameraView && child === gridRef.current) {
                child.visible = false;
                return;
            }
            if (hideStageHelpers) {
                if (child.userData.isLightHelper) {
                    child.visible = false;
                    return;
                }
                const id = child.userData.objectId as string | undefined;
                if (id) {
                    const obj = objectsRef.current.find((item) => item.id === id);
                    if (obj?.kind === 'camera') {
                        child.visible = false;
                        return;
                    }
                }
            }
            child.visible = true;
        });
        const transform = transformRef.current;
        if (transform) {
            // 机位视角 / 播放中始终不显示编辑坐标轴（截帧、监看恢复 visible 时也要遵守）
            const showAxes =
                visible
                && viewModeRef.current === 'director'
                && !playingRef.current
                && !!transform.object
                && toolRef.current !== 'pose'
                && !controlCharacterIdRef.current;
            transform.getHelper().visible = showAxes;
        }
        if (ikHandlesRef.current) {
            ikHandlesRef.current.visible = visible && ikCharacterIdRef.current !== null && !controlCharacterIdRef.current;
        }
    };

    const updateAspectFrameOverlay = (
        frame: DirectorFrameRect | null,
        viewportWidth: number,
        viewportHeight: number,
        pixelRatio: number,
    ) => {
        const overlayCanvas = overlayCanvasRef.current;
        const renderer = rendererRef.current;
        if (!overlayCanvas || !renderer) return;

        syncOverlayCanvasSize(overlayCanvas, viewportWidth, viewportHeight, pixelRatio);
        const guides = settingsRef.current.compositionGuides ?? 'off';
        const maskedFrame = settingsRef.current.showCanvasMask === false ? null : frame;
        if (!maskedFrame) {
            if (guides === 'off' || viewModeRef.current !== 'camera') {
                clearAspectFrameOverlay(overlayCanvas);
                return;
            }
            const ctx = overlayCanvas.getContext('2d');
            if (!ctx) return;
            ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
            drawCompositionGuides(ctx, 0, 0, overlayCanvas.width, overlayCanvas.height, guides, pixelRatio);
            return;
        }
        drawAspectFrameOverlay(renderer.domElement, overlayCanvas, maskedFrame, pixelRatio, guides, !hideChromeRef.current);
    };

    /** 截图专用：按视角分流渲染，并隐藏网格/坐标轴/视锥等辅助线 */
    const renderSceneForCapture = () => {
        const mount = mountRef.current;
        const renderer = rendererRef.current;
        const scene = sceneRef.current;
        const world = worldRef.current;
        if (!mount || !renderer || !scene) {
            return { frame: null as DirectorFrameRect | null };
        }

        const viewportWidth = mount.clientWidth;
        const viewportHeight = Math.max(mount.clientHeight, 1);
        const pixelRatio = getEffectiveCanvasDpr();
        renderer.setPixelRatio(pixelRatio);
        renderer.shadowMap.needsUpdate = true;
        renderer.setSize(viewportWidth, viewportHeight, false);
        renderer.setClearColor(new THREE.Color(settingsRef.current.skyColor));

        setDirectorOverlayVisible(false);
        // 运动路径只给导演看；截图和视频导出共用这次渲染，拍完由 renderScene 按播放状态恢复。
        const hideMotionPaths = (camera: THREE.Camera) => camera.layers.disable(PATH_LAYER);
        directorCameraRef.current && hideMotionPaths(directorCameraRef.current);
        topCameraRef.current && hideMotionPaths(topCameraRef.current);
        sceneCameraRef.current && hideMotionPaths(sceneCameraRef.current);

        if (viewModeRef.current === 'top') {
            const topCamera = topCameraRef.current;
            if (!topCamera) return { frame: null };
            renderer.setClearColor(new THREE.Color('#030507'));
            syncTopCameraProjection(topCamera, viewportWidth, viewportHeight);
            renderer.setScissorTest(false);
            renderer.setViewport(0, 0, viewportWidth, viewportHeight);
            const previousFog = scene.fog;
            scene.fog = null;
            if (world) updateCharacterLabels(world, topCamera, characterLabelsVisible());
            renderer.render(scene, topCamera);
            scene.fog = previousFog;
            return { frame: null };
        }

        if (viewModeRef.current !== 'camera') {
            const directorCamera = directorCameraRef.current;
            if (!directorCamera) {
                return { frame: null };
            }
            directorCamera.aspect = viewportWidth / viewportHeight;
            directorCamera.updateProjectionMatrix();
            renderer.setScissorTest(false);
            renderer.setViewport(0, 0, viewportWidth, viewportHeight);
            if (world) {
                updateCharacterLabels(world, directorCamera, characterLabelsVisible());
            }
            renderer.render(scene, directorCamera);
            const frame = computeDirectorFrameRect(viewportWidth, viewportHeight, aspectRatioRef.current, frameInsetsRef.current);
            return { frame };
        }

        const cameraObject = getActiveCameraObject();
        if (!cameraObject) {
            const directorCamera = directorCameraRef.current;
            if (!directorCamera) {
                return { frame: null };
            }
            directorCamera.aspect = viewportWidth / viewportHeight;
            directorCamera.updateProjectionMatrix();
            renderer.setScissorTest(false);
            renderer.setViewport(0, 0, viewportWidth, viewportHeight);
            if (world) {
                updateCharacterLabels(world, directorCamera, characterLabelsVisible());
            }
            renderer.render(scene, directorCamera);
            return { frame: null };
        }

        if (!sceneCameraRef.current) {
            sceneCameraRef.current = new THREE.PerspectiveCamera(50, viewportWidth / viewportHeight, 0.1, 80);
        }
        const sceneCamera = sceneCameraRef.current;
        const frame = computeDirectorFrameRect(viewportWidth, viewportHeight, aspectRatioRef.current, frameInsetsRef.current);

        if (!frame) {
            syncSceneCameraFromObject(sceneCamera, cameraObject, viewportWidth / viewportHeight);
            renderer.setScissorTest(false);
            renderer.setViewport(0, 0, viewportWidth, viewportHeight);
            if (world) {
                updateCharacterLabels(world, sceneCamera, characterLabelsVisible());
            }
            renderer.render(scene, sceneCamera);
            return { frame: null };
        }

        renderCameraSceneDualPass(
            renderer,
            scene,
            sceneCamera,
            cameraObject,
            frame,
            viewportWidth,
            viewportHeight,
            world,
            characterLabelsVisible(),
            false,
        );
        return { frame };
    };

    const renderScene = () => {
        const mount = mountRef.current;
        const renderer = rendererRef.current;
        const scene = sceneRef.current;
        const directorCamera = directorCameraRef.current;
        const world = worldRef.current;
        if (!mount || !renderer || !scene || !directorCamera) {
            return { camera: directorCamera, frame: null as DirectorFrameRect | null };
        }

        const viewportWidth = mount.clientWidth;
        const viewportHeight = Math.max(mount.clientHeight, 1);
        // 实时预览固定 DPR=1（对齐全景）；截帧仍用真实 DPR 保导出清晰度
        const pixelRatio = 1;
        // setPixelRatio 也会调用 setSize；每帧重设会清空并重建绘制缓冲。
        if (renderer.getPixelRatio() !== pixelRatio) renderer.setPixelRatio(pixelRatio);
        if (renderer.domElement.width !== viewportWidth || renderer.domElement.height !== viewportHeight) {
            renderer.setSize(viewportWidth, viewportHeight, false);
        }
        // 同一帧的画幅内外两次绘制与小监视器共用阴影，动态物体仍逐帧更新。
        renderer.shadowMap.needsUpdate = true;
        renderer.setClearColor(new THREE.Color(settingsRef.current.skyColor));
        applyViewLayers(directorCamera, settingsRef.current, playingRef.current);
        if (topCameraRef.current) applyViewLayers(topCameraRef.current, settingsRef.current, playingRef.current);
        if (sceneCameraRef.current) applyViewLayers(sceneCameraRef.current, settingsRef.current, playingRef.current);
        // 路径标记只在导演/俯视视角编辑，不盖在机位画面上。
        sceneCameraRef.current?.layers.disable(PATH_LAYER);
        if (pathOverlayRef.current) scalePathMarkers(pathOverlayRef.current, directorCamera);

        if (viewModeRef.current === 'camera') {
            objectMeshesRef.current.forEach((mesh, id) => {
                const obj = objectsRef.current.find((item) => item.id === id);
                if (obj?.kind === 'camera') mesh.visible = false;
            });
            if (gridRef.current) gridRef.current.visible = false;
        }

        if (viewModeRef.current === 'top') {
            const topCamera = topCameraRef.current;
            if (!topCamera) return { camera: directorCamera, frame: null };
            syncTopCameraProjection(topCamera, viewportWidth, viewportHeight);
            renderer.setScissorTest(false);
            renderer.setViewport(0, 0, viewportWidth, viewportHeight);
            frameRectRef.current = null;
            const previousFog = scene.fog;
            scene.fog = null;
            if (world) updateCharacterLabels(world, topCamera, characterLabelsVisible());
            renderer.render(scene, topCamera);
            scene.fog = previousFog;
            updateAspectFrameOverlay(null, viewportWidth, viewportHeight, pixelRatio);
            return { camera: topCamera, frame: null };
        }

        if (viewModeRef.current !== 'camera') {
            directorCamera.aspect = viewportWidth / viewportHeight;
            directorCamera.updateProjectionMatrix();
            renderer.setScissorTest(false);
            renderer.setViewport(0, 0, viewportWidth, viewportHeight);
            frameRectRef.current = null;
            if (world) {
                updateCharacterLabels(world, directorCamera, characterLabelsVisible());
            }
            renderer.render(scene, directorCamera);
            const directorFrame = computeDirectorFrameRect(viewportWidth, viewportHeight, aspectRatioRef.current, frameInsetsRef.current);
            updateAspectFrameOverlay(directorFrame, viewportWidth, viewportHeight, pixelRatio);
            return { camera: directorCamera, frame: null };
        }

        const cameraObject = getActiveCameraObject();
        if (!cameraObject) {
            frameRectRef.current = null;
            directorCamera.aspect = viewportWidth / viewportHeight;
            directorCamera.updateProjectionMatrix();
            renderer.setScissorTest(false);
            renderer.setViewport(0, 0, viewportWidth, viewportHeight);
            renderer.render(scene, directorCamera);
            updateAspectFrameOverlay(null, viewportWidth, viewportHeight, pixelRatio);
            return { camera: directorCamera, frame: null };
        }

        if (!sceneCameraRef.current) {
            sceneCameraRef.current = new THREE.PerspectiveCamera(50, viewportWidth / viewportHeight, 0.1, 80);
        }
        const sceneCamera = sceneCameraRef.current;
        const frame = computeDirectorFrameRect(viewportWidth, viewportHeight, aspectRatioRef.current, frameInsetsRef.current);
        frameRectRef.current = frame;

        const orbiting = Boolean(cameraOrbitDraggingRef.current || cameraMovePatchRef.current);
        if (!frame) {
            if (orbiting) applySceneCameraProjection(sceneCamera, cameraObject, viewportWidth / viewportHeight);
            else syncSceneCameraFromObject(sceneCamera, cameraObject, viewportWidth / viewportHeight);
            renderer.setScissorTest(false);
            renderer.setViewport(0, 0, viewportWidth, viewportHeight);
            if (world) {
                updateCharacterLabels(world, sceneCamera, characterLabelsVisible());
            }
            renderer.render(scene, sceneCamera);
            updateAspectFrameOverlay(null, viewportWidth, viewportHeight, pixelRatio);
            return { camera: sceneCamera, frame: null };
        }

        renderCameraSceneDualPass(
            renderer,
            scene,
            sceneCamera,
            cameraObject,
            frame,
            viewportWidth,
            viewportHeight,
            world,
            characterLabelsVisible(),
            orbiting,
        );
        updateAspectFrameOverlay(frame, viewportWidth, viewportHeight, pixelRatio);
        return { camera: sceneCamera, frame };
    };

    const getRaycastCamera = () => {
        const directorCamera = directorCameraRef.current!;
        if (viewModeRef.current === 'top') return topCameraRef.current ?? directorCamera;
        if (viewModeRef.current !== 'camera') return directorCamera;
        const cameraObject = getActiveCameraObject();
        if (!cameraObject) return directorCamera;
        const mount = mountRef.current;
        if (!mount) return directorCamera;
        const viewportWidth = mount.clientWidth;
        const viewportHeight = Math.max(mount.clientHeight, 1);
        if (!sceneCameraRef.current) {
            sceneCameraRef.current = new THREE.PerspectiveCamera(50, viewportWidth / viewportHeight, 0.1, 80);
        }
        const sceneCamera = sceneCameraRef.current;
        const frame = computeDirectorFrameRect(viewportWidth, viewportHeight, aspectRatioRef.current, frameInsetsRef.current);
        const aspect = frame?.aspect ?? viewportWidth / viewportHeight;
        if (cameraOrbitDraggingRef.current || cameraMovePatchRef.current) applySceneCameraProjection(sceneCamera, cameraObject, aspect);
        else syncSceneCameraFromObject(sceneCamera, cameraObject, aspect);
        return sceneCamera;
    };

    useImperativeHandle(ref, () => ({
        getPlanViewZoom: () => topCameraRef.current?.zoom ?? 1,
        rotatePlanView: (direction) => rotatePlanView(direction),
        zoomPlanView: (direction) => zoomPlanView(direction),
        resetPlanView: () => resetPlanView(),
        capture: () => {
            const renderer = rendererRef.current;
            if (!renderer) return null;
            try {
                const { frame } = renderSceneForCapture();
                if (frame) {
                    return cropCanvasToFrame(renderer.domElement, frame, renderer.getPixelRatio());
                }
                return renderer.domElement.toDataURL('image/png');
            } finally {
                setDirectorOverlayVisible(true);
                renderScene();
            }
        },
        captureCamera: (cameraId: string, aspectRatio?: AspectRatio, pose?: { position: Vec3; lookAt: Vec3; fov: number }) => {
            const renderer = rendererRef.current;
            if (!renderer || !objectsRef.current.some((object) => object.kind === 'camera' && object.id === cameraId)) return null;
            const previous = { viewMode: viewModeRef.current, aspectRatio: aspectRatioRef.current };
            captureCameraIdRef.current = cameraId;
            captureCameraPoseRef.current = pose ?? null;
            viewModeRef.current = 'camera';
            if (aspectRatio) aspectRatioRef.current = aspectRatio;
            try {
                const { frame } = renderSceneForCapture();
                if (frame) return cropCanvasToFrame(renderer.domElement, frame, renderer.getPixelRatio());
                return renderer.domElement.toDataURL('image/png');
            } finally {
                captureCameraIdRef.current = null;
                captureCameraPoseRef.current = null;
                viewModeRef.current = previous.viewMode;
                aspectRatioRef.current = previous.aspectRatio;
                setDirectorOverlayVisible(true);
                renderScene();
            }
        },
        getViewCamera: () => (directorCameraRef.current ? getRaycastCamera() : null),
        resetView: () => {
            if (viewModeRef.current === 'top') {
                const topCamera = topCameraRef.current;
                const topOrbit = topOrbitRef.current;
                if (!topCamera || !topOrbit) return;
                topCamera.position.set(0, TOP_VIEW_CAMERA_HEIGHT, 0);
                topCamera.zoom = 1;
                topOrbit.target.set(0, 0, 0);
                topCamera.updateProjectionMatrix();
                topOrbit.update();
                return;
            }
            const camera = directorCameraRef.current;
            const orbit = orbitRef.current;
            if (!camera || !orbit) return;
            camera.position.set(...ENTRY_CAMERA_POSITION);
            orbit.target.set(...ENTRY_ORBIT_TARGET);
            orbit.update();
        },
        focusObject: (objectId: string) => {
            const object = objectsRef.current.find((item) => item.id === objectId);
            if (!object) return;
            if (viewModeRef.current === 'top') {
                const topCamera = topCameraRef.current;
                const topOrbit = topOrbitRef.current;
                if (!topCamera || !topOrbit) return;
                const offsetX = topCamera.position.x - topOrbit.target.x;
                const offsetZ = topCamera.position.z - topOrbit.target.z;
                topOrbit.target.set(object.position[0], 0, object.position[2]);
                topCamera.position.set(object.position[0] + offsetX, TOP_VIEW_CAMERA_HEIGHT, object.position[2] + offsetZ);
                topOrbit.update();
                return;
            }
            const camera = directorCameraRef.current;
            const orbit = orbitRef.current;
            if (!camera || !orbit) return;
            const target = new THREE.Vector3(...object.position);
            orbit.target.copy(target);
            const dir = camera.position.clone().sub(target);
            if (dir.lengthSq() < 0.0001) dir.set(0, 0, 1);
            dir.normalize();
            camera.position.copy(target.clone().add(dir.multiplyScalar(6)));
            orbit.update();
        },
        captureCameraPreview: (cameraId: string) => {
            const renderer = rendererRef.current;
            const scene = sceneRef.current;
            const world = worldRef.current;
            const cameraObject = objectsRef.current.find((object): object is CameraObject => object.kind === 'camera' && object.id === cameraId);
            if (!renderer || !scene || !cameraObject) return null;
            if (!sceneCameraRef.current) sceneCameraRef.current = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 80);
            const previewCamera = sceneCameraRef.current;
            const mount = mountRef.current;
            if (!mount) return null;
            const fullW = Math.max(1, mount.clientWidth);
            const fullH = Math.max(1, mount.clientHeight);
            setDirectorOverlayVisible(false);
            syncSceneCameraFromObject(previewCamera, cameraObject, 16 / 9);
            // 不改变绘制缓冲尺寸，改用剪裁区渲染预览：拖动画布/曝光时不会把主画布缩小再还原而闪屏
            renderer.setScissorTest(true);
            // WebGL 视口/scissor 以左下为原点，画布 2D drawImage 以左上为原点 → 渲染到左上区域才能正确读取
            const previewY = Math.max(0, fullH - 270);
            renderer.setScissor(0, previewY, 480, 270);
            renderer.setViewport(0, previewY, 480, 270);
            if (world) updateCharacterLabels(world, previewCamera, characterLabelsVisible());
            renderer.render(scene, previewCamera);
            const output = document.createElement('canvas');
            output.width = 480;
            output.height = 270;
            const context = output.getContext('2d');
            context?.drawImage(renderer.domElement, 0, 0, 480, 270, 0, 0, 480, 270);
            const dataUrl = context ? output.toDataURL('image/jpeg', 0.82) : null;
            // 恢复主视口
            renderer.setScissorTest(false);
            renderer.setViewport(0, 0, fullW, fullH);
            setDirectorOverlayVisible(true);
            renderScene();
            return dataUrl;
        },
        applyPlaybackFrame: (cameraId, position, lookAt, fov) => {
            const prev = playbackCameraRef.current;
            if (prev && prev.cameraId !== cameraId) {
                const prevCam = objectsRef.current.find((item) => item.id === prev.cameraId && item.kind === 'camera') as CameraObject | undefined;
                const prevMesh = objectMeshesRef.current.get(prev.cameraId);
                if (prevCam && prevMesh) syncObjectTransform(prevMesh, prevCam);
            }
            playbackCameraRef.current = { cameraId, position: [...position], lookAt: [...lookAt], fov };
            const mesh = objectMeshesRef.current.get(cameraId);
            if (mesh) alignObjectToCameraView(mesh, position, lookAt);
            const sceneCamera = sceneCameraRef.current;
            const liveCam = objectsRef.current.find((item): item is CameraObject => item.kind === 'camera' && item.id === cameraId);
            if (sceneCamera && liveCam) {
                const mount = mountRef.current;
                const aspect = mount ? mount.clientWidth / Math.max(mount.clientHeight, 1) : 16 / 9;
                syncSceneCameraFromObject(sceneCamera, { ...liveCam, position: [...position], lookAt: [...lookAt], fov }, aspect);
                cameraOrbitRef.current?.target.set(...lookAt);
                cameraOrbitRef.current?.update();
            }
        },
        clearPlayback: () => {
            const pb = playbackCameraRef.current;
            playbackCameraRef.current = null;
            if (pb) {
                const realCam = objectsRef.current.find((o) => o.id === pb.cameraId && o.kind === 'camera') as CameraObject | undefined;
                const mesh = objectMeshesRef.current.get(pb.cameraId);
                if (realCam && mesh) syncObjectTransform(mesh, realCam);
            }
        },
        applyObjectPlayback: (objectId, position, rotation, scale, opacity = 1) => {
            objectPlaybackRef.current.set(objectId, { position: [...position], rotation: [...rotation], scale: [...scale], opacity });
            const mesh = objectMeshesRef.current.get(objectId);
            if (mesh) {
                mesh.position.set(...position);
                mesh.rotation.set(...toRad(rotation));
                mesh.scale.set(...scale);
                applyOpacityInPlace(mesh, opacity);
            }
        },
        applyAuthoredTransform: (objectId, position, rotation, scale, opacity = 1) => {
            objectPlaybackRef.current.delete(objectId);
            const mesh = objectMeshesRef.current.get(objectId);
            if (!mesh) return;
            mesh.position.set(...position);
            mesh.rotation.set(...toRad(rotation));
            mesh.scale.set(...scale);
            applyOpacityInPlace(mesh, opacity);
        },
        clearObjectPlayback: (objectId) => {
            objectPlaybackRef.current.delete(objectId);
            const object = objectsRef.current.find((item) => item.id === objectId);
            const mesh = objectMeshesRef.current.get(objectId);
            if (object && mesh) {
                syncObjectTransform(mesh, object);
                applyOpacityInPlace(mesh, object.opacity ?? 1);
            }
        },
        applyCharacterAnimationFrame: (objectId, animationId, timeSeconds, mode) => {
            const animation = getDirectorCharacterAnimation(animationId);
            if (!animation) return;
            const request = { characterId: objectId, animationId, timeSeconds, mode };
            timelineAnimationRequestRef.current = request;
            const cached = animationSourceRef.current.get(animationId);
            if (cached) {
                applyTimelineCharacterAnimation(cached, request);
                return;
            }
            if (animationLoadInFlightRef.current.has(animationId)) return;
            animationLoadInFlightRef.current.add(animationId);
            loadFbxModel(
                animation.url,
                (source) => {
                    animationLoadInFlightRef.current.delete(animationId);
                    animationSourceRef.current.set(animationId, source);
                    const latest = timelineAnimationRequestRef.current;
                    if (latest?.animationId === animationId) applyTimelineCharacterAnimation(source, latest);
                    setModelRevision((revision) => revision + 1);
                },
                () => animationLoadInFlightRef.current.delete(animationId),
            );
        },
        clearCharacterAnimation: (objectId) => {
            const request = timelineAnimationRequestRef.current;
            if (!objectId || request?.characterId === objectId) timelineAnimationRequestRef.current = null;
            const playback = characterAnimationPlaybackRef.current;
            if (playback && (!objectId || playback.characterId === objectId)) stopCharacterLibraryPlayback(true);
        },
        applyCharacterPose: (objectId, pose, poseAdjust, bonePoses) => {
            const mesh = objectMeshesRef.current.get(objectId);
            const model = mesh?.userData.characterModel as THREE.Object3D | undefined;
            const data = objectsRef.current.find((o) => o.id === objectId);
            if (!mesh || !model || data?.kind !== 'character') return;
            if (controlCharacterIdRef.current === objectId && !playingRef.current) return;
            if (isLocomotionPose(pose)) {
                ensureLocomotionSource();
                const loco = ensureCharacterLocomotion(mesh);
                if (loco) {
                    mesh.userData.playbackGait = pose;
                    mesh.userData.appliedPresetKey = `${pose}:0`;
                    if (pose === 'squat') holdCrouchPose(loco);
                    else {
                        fadeCharacterGait(loco, pose === 'run' ? 'run' : 'walk');
                        if (!playingRef.current) loco.mixer.update(0);
                    }
                    return;
                }
            }
            if (mesh.userData.playbackGait || mesh.userData.locomotion) {
                stopCharacterLocomotion(mesh.userData.locomotion as CharacterLocomotion | undefined);
                mesh.userData.playbackGait = undefined;
            }
            const next = { ...data, pose: pose as CharacterObject['pose'], poseAdjust: poseAdjust ?? ZERO_POSE_ADJUST } as CharacterObject;
            const apply = () => {
                if (model.userData.sampledPose) applyFbxManualAdjust(model, next);
                else applyFbxPosePreset(model, next);
                applyBonePoseOverrides(model, bonePoses);
            };
            mesh.userData.appliedPresetKey = `${pose}:${data.poseRevision ?? 0}`;
            mesh.userData.appliedAdjustKey = JSON.stringify(next.poseAdjust ?? null);
            if (playingRef.current) apply();
            else beginPoseBlend(model, apply, 0.18);
        },
        clearCharacterPose: (objectId) => {
            const mesh = objectMeshesRef.current.get(objectId);
            const model = mesh?.userData.characterModel as THREE.Object3D | undefined;
            const data = objectsRef.current.find((o) => o.id === objectId);
            if (!model || data?.kind !== 'character') return;
            if (mesh) {
                stopCharacterLocomotion(mesh.userData.locomotion as CharacterLocomotion | undefined);
                mesh.userData.playbackGait = undefined;
            }
            if (model.userData.sampledPose) applyFbxManualAdjust(model, data as CharacterObject);
            else applyFbxPosePreset(model, data as CharacterObject);
            applyBonePoseOverrides(model, data.bonePoses);
            refreshSkinnedMeshes(model);
        },
        isGizmoDragging: () => Boolean(transformRef.current?.dragging || cameraOrbitDraggingRef.current || cameraMovePatchRef.current),
        getCanvas: () => rendererRef.current?.domElement ?? null,
        frameAll: () => {
            const box = new THREE.Box3();
            objectMeshesRef.current.forEach((mesh) => {
                if (mesh.visible) box.expandByObject(mesh);
            });
            if (box.isEmpty()) {
                const camera = directorCameraRef.current;
                const orbit = orbitRef.current;
                if (!camera || !orbit) return;
                camera.position.set(...ENTRY_CAMERA_POSITION);
                orbit.target.set(...ENTRY_ORBIT_TARGET);
                orbit.update();
                return;
            }
            const center = box.getCenter(new THREE.Vector3());
            const radius = Math.max(4, box.getSize(new THREE.Vector3()).length() * 0.55);
            if (viewModeRef.current === 'top') {
                const topCamera = topCameraRef.current;
                const topOrbit = topOrbitRef.current;
                if (!topCamera || !topOrbit) return;
                topOrbit.target.set(center.x, 0, center.z);
                topCamera.position.set(center.x, TOP_VIEW_CAMERA_HEIGHT, center.z);
                topCamera.zoom = Math.max(0.45, Math.min(3.2, 14 / radius));
                topCamera.updateProjectionMatrix();
                topOrbit.update();
                return;
            }
            const camera = directorCameraRef.current;
            const orbit = orbitRef.current;
            if (!camera || !orbit) return;
            orbit.target.copy(center);
            camera.position.copy(center).add(new THREE.Vector3(1, 0.55, 1.15).normalize().multiplyScalar(radius));
            orbit.update();
        },
        alignViewAxis: (axis) => {
            const camera = directorCameraRef.current;
            const orbit = orbitRef.current;
            if (!camera || !orbit) return;
            const target = orbit.target.clone();
            const distance = Math.max(4, camera.position.distanceTo(target));
            camera.up.set(0, 1, 0);
            if (axis === 'x') camera.position.set(target.x + distance, target.y, target.z);
            else camera.position.set(target.x, target.y, target.z + distance);
            camera.lookAt(target);
            orbit.update();
        },
        setMovementKey: (key, down) => {
            const next = key.toLowerCase();
            if (!['w', 'a', 's', 'd', 'q', 'e'].includes(next)) return;
            if (down) movementKeysRef.current.add(next);
            else movementKeysRef.current.delete(next);
            if (!down && movementKeysRef.current.size === 0) {
                flushCameraMove();
                const pending = characterMovePatchRef.current;
                if (pending) {
                    characterMovePatchRef.current = null;
                    onObjectTransformRef.current(pending.id, {
                        position: pending.position,
                        rotation: pending.rotation,
                        pose: lastControlPoseRef.current === 'squat' ? 'squat' : 'stand',
                    } as Partial<SceneObject>, false);
                    lastControlPoseRef.current = lastControlPoseRef.current === 'squat' ? 'squat' : 'stand';
                }
            }
        },
        getDirectorCamera: () => {
            const camera = directorCameraRef.current;
            const orbit = orbitRef.current;
            if (!camera || !orbit) return null;
            return {
                position: vecFromObject(camera),
                lookAt: [Number(orbit.target.x.toFixed(2)), Number(orbit.target.y.toFixed(2)), Number(orbit.target.z.toFixed(2))],
                fov: Number(camera.fov.toFixed(1)),
            };
        },
    }));

    useEffect(() => {
        const mount = mountRef.current;
        if (!mount) return;
        const scene = new THREE.Scene();
        scene.background = new THREE.Color(settings.skyColor);
        scene.fog = new THREE.Fog(settings.skyColor, STAGE_FADE_NEAR, STAGE_FADE_FAR);
        const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
        renderer.setPixelRatio(1);
        renderer.setSize(mount.clientWidth, mount.clientHeight);
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.autoUpdate = false;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        mount.appendChild(renderer.domElement);

        const camera = new THREE.PerspectiveCamera(50, mount.clientWidth / Math.max(mount.clientHeight, 1), 0.1, 100);
        camera.position.set(...ENTRY_CAMERA_POSITION);
        const orbit = new OrbitControls(camera, renderer.domElement);
        orbit.target.set(...ENTRY_ORBIT_TARGET);
        orbit.enableDamping = true;
        orbit.enableZoom = true;
        orbit.enableRotate = true;
        orbit.zoomSpeed = 1.05;
        orbit.update();

        const sceneCamera = new THREE.PerspectiveCamera(50, mount.clientWidth / Math.max(mount.clientHeight, 1), 0.1, 80);
        sceneCameraRef.current = sceneCamera;
        const cameraOrbit = new OrbitControls(sceneCamera, renderer.domElement);
        cameraOrbit.enableDamping = true;
        cameraOrbit.enableZoom = true;
        cameraOrbit.enableRotate = true;
        cameraOrbit.zoomSpeed = 1.05;
        cameraOrbit.enabled = false;
        cameraOrbitRef.current = cameraOrbit;
        const stageLockedCamera = () => {
            const cam = getActiveCameraObject();
            if (!cam || playingRef.current) return;
            const position = sceneCamera.position.toArray() as Vec3;
            const lookAt = cameraOrbit.target.toArray() as Vec3;
            cameraMovePatchRef.current = { id: cam.id, patch: {
                position,
                lookAt,
                rotation: cameraRotationFromPose(position, lookAt, sceneCamera.quaternion),
            } };
        };
        cameraOrbit.addEventListener('start', () => { flushCameraMove(); cameraOrbitDraggingRef.current = true; });
        cameraOrbit.addEventListener('end', () => {
            stageLockedCamera();
            cameraOrbitDraggingRef.current = false;
            flushCameraMove();
        });
        cameraOrbit.addEventListener('change', () => {
            if (cameraOrbitDraggingRef.current) stageLockedCamera();
        });

        const topCamera = new THREE.OrthographicCamera(-TOP_VIEW_HALF_HEIGHT, TOP_VIEW_HALF_HEIGHT, TOP_VIEW_HALF_HEIGHT, -TOP_VIEW_HALF_HEIGHT, 0.1, 100);
        topCamera.position.set(0, TOP_VIEW_CAMERA_HEIGHT, 0);
        topCamera.up.set(0, 0, -1);
        topCamera.lookAt(0, 0, 0);
        topCamera.updateProjectionMatrix();
        const topOrbit = new OrbitControls(topCamera, renderer.domElement);
        topOrbit.target.set(0, 0, 0);
        topOrbit.enableDamping = true;
        topOrbit.dampingFactor = 0.1;
        topOrbit.enableRotate = false;
        topOrbit.enablePan = true;
        topOrbit.enableZoom = true;
        topOrbit.screenSpacePanning = true;
        topOrbit.zoomSpeed = 0.9;
        topOrbit.minZoom = 0.35;
        topOrbit.maxZoom = 8;
        topOrbit.mouseButtons.LEFT = THREE.MOUSE.PAN;
        topOrbit.mouseButtons.MIDDLE = THREE.MOUSE.DOLLY;
        topOrbit.mouseButtons.RIGHT = THREE.MOUSE.PAN;
        topOrbit.enabled = false;
        topOrbit.update();

        const transform = new TransformControls(camera, renderer.domElement);
        const transformHelper = transform.getHelper();
        try {
            universalGizmoRef.current = enableUniversalGizmo(transform);
            gizmoModeRef.current = 'all';
        } catch (error) {
            console.warn('[Viewport3D] gizmo setup failed', error);
            universalGizmoRef.current = null;
        }
        transform.addEventListener('dragging-changed', (event) => {
            orbit.enabled = !event.value && viewModeRef.current === 'director' && !ikDragRef.current;
            if (event.value) {
                const target = transform.object;
                scaleDragStartRef.current = target
                    ? [target.scale.x, target.scale.y, target.scale.z] as Vec3
                    : null;
                const dragId = target?.userData.objectId as string | undefined;
                const dragObject = dragId ? objectsRef.current.find((item) => item.id === dragId) : null;
                if (target && dragObject?.kind === 'camera') {
                    const cam = dragObject as CameraObject;
                    const pivot = new THREE.Vector3(...cam.lookAt);
                    cameraAimDragRef.current = {
                        pivot,
                        offset: target.position.clone().sub(pivot),
                        startQuat: target.quaternion.clone(),
                    };
                } else {
                    cameraAimDragRef.current = null;
                }
            } else {
                const pending = lastGizmoPatchRef.current;
                if (pending) onObjectTransform(pending.id, pending.patch, false);
                lastGizmoPatchRef.current = null;
                scaleDragStartRef.current = null;
                cameraAimDragRef.current = null;
                setSceneLayoutRevision((value) => value + 1);
            }
        });
        transform.addEventListener('objectChange', () => {
            const target = transform.object;
            const id = target?.userData.objectId as string | undefined;
            const object = objectsRef.current.find((item) => item.id === id);
            if (!target || !id || !object) return;
            const objectPosition = vecFromObject(target);
            const position = settingsRef.current.gridSnap ? objectPosition.map((value) => snap(value, 0.5)) as Vec3 : objectPosition;
            const draggingGroundAxis = transform.mode === 'translate' && (transform.axis === 'X' || transform.axis === 'Z');
            // 只有沿地面轴(X/Z)拖动时才把角色 Y 吸附到地面；中心方块/自由平面/Y 轴均自由移动
            if (settingsRef.current.gaussianGroundSnap && object.kind === 'character' && draggingGroundAxis) {
                position[1] = settingsRef.current.groundHeight;
                target.position.y = position[1];
            } else if (settingsRef.current.gridSnap) {
                target.position.set(...position);
            }
            const patch: Partial<SceneObject> = {
                position,
                rotation: toDeg([target.rotation.x, target.rotation.y, target.rotation.z]),
            };
            if (object.kind === 'camera') {
                const cameraObject = object as CameraObject;
                const aimLocked = cameraObject.lookAtMode === 'target' || Boolean(cameraObject.followTargetId);
                const aimDrag = cameraAimDragRef.current;
                if (aimLocked && transform.mode === 'rotate' && aimDrag) {
                    const qDelta = target.quaternion.clone().multiply(aimDrag.startQuat.clone().invert());
                    const newOffset = aimDrag.offset.clone().applyQuaternion(qDelta);
                    const newPos = aimDrag.pivot.clone().add(newOffset);
                    target.position.copy(newPos);
                    const snapped = settingsRef.current.gridSnap ? vecFromObject(target).map((value) => snap(value, 0.5)) as Vec3 : vecFromObject(target);
                    if (settingsRef.current.gridSnap) target.position.set(...snapped);
                    patch.position = snapped;
                    const lookAt: Vec3 = [
                        Number(aimDrag.pivot.x.toFixed(2)),
                        Number(aimDrag.pivot.y.toFixed(2)),
                        Number(aimDrag.pivot.z.toFixed(2)),
                    ];
                    (patch as Partial<CameraObject>).lookAt = lookAt;
                    alignObjectToCameraView(target, snapped, lookAt);
                    patch.rotation = cameraRotationFromPose(snapped, lookAt, target.quaternion);
                } else if (aimLocked && transform.mode === 'translate') {
                    (patch as Partial<CameraObject>).lookAt = [...cameraObject.lookAt];
                    alignObjectToCameraView(target, position, cameraObject.lookAt);
                    patch.rotation = cameraRotationFromPose(position, cameraObject.lookAt, target.quaternion);
                } else {
                    const lookDistance = new THREE.Vector3(...cameraObject.lookAt)
                        .sub(new THREE.Vector3(...cameraObject.position))
                        .length();
                    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(target.quaternion).normalize();
                    const lookAtVec = target.position.clone().add(
                        forward.multiplyScalar(lookDistance > 0.1 ? lookDistance : 3),
                    );
                    const lookAt: Vec3 = [
                        Number(lookAtVec.x.toFixed(2)),
                        Number(lookAtVec.y.toFixed(2)),
                        Number(lookAtVec.z.toFixed(2)),
                    ];
                    (patch as Partial<CameraObject>).lookAt = lookAt;
                    patch.rotation = cameraRotationFromPose(position, lookAt, target.quaternion);
                }
            }
            if (object.kind === 'geometry' || object.kind === 'character' || object.kind === 'prop') {
                const clampScale = (value: number) => Math.max(0.05, Number(value.toFixed(2)));
                let sx = clampScale(target.scale.x);
                let sy = clampScale(target.scale.y);
                let sz = clampScale(target.scale.z);
                if (object.uniformScale !== false) {
                    // 默认等比：单轴拖动时把三轴同步到当前拖动轴（相对拖拽起点）
                    const start = scaleDragStartRef.current ?? (object as { scale?: Vec3 }).scale ?? [1, 1, 1];
                    const axis = transform.axis;
                    const synced = axis === 'X' ? sx : axis === 'Y' ? sy : axis === 'Z' ? sz
                        : Math.abs(sx - start[0]) >= Math.abs(sy - start[1]) && Math.abs(sx - start[0]) >= Math.abs(sz - start[2]) ? sx
                            : Math.abs(sy - start[1]) >= Math.abs(sz - start[2]) ? sy : sz;
                    sx = sy = sz = synced;
                }
                const scalePatch: Vec3 = [sx, sy, sz];
                target.scale.set(scalePatch[0], scalePatch[1], scalePatch[2]);
                (patch as { scale: Vec3 }).scale = scalePatch;
            }
            onObjectTransform(id, patch, true);
            lastGizmoPatchRef.current = { id, patch };
        });
        scene.add(transformHelper);

        const world = new THREE.Group();
        scene.add(world);
        const ambient = new THREE.AmbientLight(0xffffff, 0.58);
        const key = new THREE.DirectionalLight(0xffffff, 1.4);
        key.position.set(5, 8, 4);
        key.castShadow = true;
        key.shadow.mapSize.set(2048, 2048);
        key.shadow.bias = -0.0001;
        key.shadow.normalBias = 0.02;
        // 当前 Three PCF 用屏幕坐标随机旋转采样；零半径保留硬件过滤，避免移动时阴影噪点游走。
        key.shadow.radius = 0;
        const fill = new THREE.DirectionalLight(0xa9c2c6, 0.5);
        fill.position.set(-6, 4, -4);
        const hemisphere = new THREE.HemisphereLight(0xffffff, 0xa0a3a8, 0);
        scene.add(ambient, key, fill, hemisphere);
        hemisphereLightRef.current = hemisphere;
        ambientLightRef.current = ambient;
        keyLightRef.current = key;
        fillLightRef.current = fill;
        applyLighting();

        rendererRef.current = renderer;
        sceneRef.current = scene;
        directorCameraRef.current = camera;
        topCameraRef.current = topCamera;
        orbitRef.current = orbit;
        topOrbitRef.current = topOrbit;
        transformRef.current = transform;
        worldRef.current = world;
        const pathOverlay = new THREE.Group();
        pathOverlay.name = 'directorSpatialPaths';
        world.add(pathOverlay);
        pathOverlayRef.current = pathOverlay;
        const heightLine = new THREE.Group();
        heightLine.name = 'directorHeightLine';
        world.add(heightLine);
        heightLineRef.current = heightLine;

        // IK 手脚控制点手柄
        const ikHandles = new THREE.Group();
        const addHandle = (userData: Record<string, string>, visibleRadius: number, pickRadius: number) => {
            const g = new THREE.Group();
            const color = (userData.ikHandle ? IK_CHAINS[userData.ikHandle as 'handL' | 'handR' | 'footL' | 'footR'].color : BONE_HANDLES.find((d) => d.id === userData.ikBone)?.color) ?? '#fff';
            const visMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthTest: false });
            const vis = new THREE.Mesh(new THREE.SphereGeometry(visibleRadius, 14, 10), visMat);
            g.add(vis);
            // 隐形拾取球：可见小球很小，但点击区域更大，更好操作
            const pickMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
            const pick = new THREE.Mesh(new THREE.SphereGeometry(pickRadius, 8, 6), pickMat);
            g.add(pick);
            Object.assign(g.userData, userData);
            g.visible = false;
            ikHandles.add(g);
        };
        (Object.keys(IK_CHAINS) as Array<'handL' | 'handR' | 'footL' | 'footR'>).forEach((id) => {
            addHandle({ ikHandle: id }, 0.024, 0.08);
        });
        // 骨骼旋转手柄（头部/颈/胸/肩/上下臂/髋/膝等）
        BONE_HANDLES.forEach((def) => {
            addHandle({ ikBone: def.id }, 0.014, 0.06);
        });
        ikHandles.visible = false;
        scene.add(ikHandles);
        ikHandlesRef.current = ikHandles;

        let disposed = false;
        disposedRef.current = false;

        // 只常驻预载两个站立模板（~3.4MB）；其余姿势改为用到时才懒加载
        loadFbxModel(
            FEMALE_STANDING_FBX_URL,
            (model) => {
                fbxTemplateRef.current = model;
                scheduleModelRefresh();
            },
            () => {
                fbxTemplateRef.current = null;
            },
        );
        loadFbxModel(
            FEMALE_STANDING_POSE_1_FBX_URL,
            (model) => {
                poseFbxTemplatesRef.current.stand = model;
                scheduleModelRefresh();
            },
            () => {
                delete poseFbxTemplatesRef.current.stand;
            },
        );

        const raycaster = new THREE.Raycaster();
        const pointer = new THREE.Vector2();
        let topViewObjectDrag: TopViewObjectDrag | null = null;
        let topViewCameraControlDrag: TopViewCameraControlDrag | null = null;
        const setPointerFromEvent = (event: PointerEvent) => {
            const rect = renderer.domElement.getBoundingClientRect();
            const frame = frameRectRef.current;
            const localX = event.clientX - rect.left;
            const localY = event.clientY - rect.top;
            if (frame) {
                pointer.x = ((localX - frame.x) / frame.width) * 2 - 1;
                pointer.y = -((localY - frame.y) / frame.height) * 2 + 1;
            } else {
                pointer.x = (localX / rect.width) * 2 - 1;
                pointer.y = -(localY / rect.height) * 2 + 1;
            }
        };
        const hitTransformGizmo = (event: PointerEvent) => {
            const helper = transform.getHelper();
            if (!helper.visible || !transform.object) return false;
            setPointerFromEvent(event);
            raycaster.setFromCamera(pointer, getRaycastCamera());
            // TransformControls 的 picker 默认 visible=false，普通 raycast 会跳过，导致点轴穿透到后面的模型
            const gizmoRoot = (transform as { _gizmo?: {
                picker: Record<'translate' | 'rotate' | 'scale', THREE.Object3D>;
            } })._gizmo;
            const pickRoots = gizmoRoot
                ? [gizmoRoot.picker.translate, gizmoRoot.picker.rotate, gizmoRoot.picker.scale].filter(Boolean)
                : [helper];
            const restored: Array<{ object: THREE.Object3D; visible: boolean }> = [];
            for (const root of pickRoots) {
                root.traverse((child) => {
                    if (child.userData.gizmoPickable === false) return;
                    restored.push({ object: child, visible: child.visible });
                    child.visible = true;
                });
            }
            let hit = false;
            for (const root of pickRoots) {
                const hits = raycaster.intersectObject(root, true);
                if (hits.some((item) => item.object.userData.gizmoPickable !== false)) {
                    hit = true;
                    break;
                }
            }
            for (const item of restored) item.object.visible = item.visible;
            return hit;
        };
        /** 重叠拾取：优先当前选中（时间轴/视口已选中的对象），避免穿透到后面的模型 */
        const pickObjectId = (hits: THREE.Intersection[]): string | null => {
            if (hits.length === 0) return null;
            const selectedId = selectedIdRef.current;
            if (selectedId) {
                const nearest = hits[0].distance;
                const selectedHit = hits.find((item) => item.object.userData.objectId === selectedId);
                // 当前选中在射线路径上，且与最近命中距离接近（重合）→ 保持选中，不换到后面的物体
                if (selectedHit && selectedHit.distance - nearest < 2.5) {
                    return selectedId;
                }
            }
            return (hits[0].object.userData.objectId as string | undefined) ?? null;
        };
        /** 俯视模式使用屏幕空间热区补偿：远距离下模型很小，也能像 qiaodomayi 一样稳定点中并拖动。 */
        const pickTopViewObjectId = (event: PointerEvent, raycastId: string | null): string | null => {
            const rect = renderer.domElement.getBoundingClientRect();
            const pointerX = event.clientX - rect.left;
            const pointerY = event.clientY - rect.top;
            const selectedId = selectedIdRef.current;
            let nearestId: string | null = null;
            let nearestDistanceSq = Number.POSITIVE_INFINITY;
            objectMeshesRef.current.forEach((mesh, id) => {
                if (!mesh.visible) return;
                const projected = mesh.getWorldPosition(new THREE.Vector3()).project(topCamera);
                if (projected.z < -1 || projected.z > 1) return;
                const screenX = (projected.x * 0.5 + 0.5) * rect.width;
                const screenY = (-projected.y * 0.5 + 0.5) * rect.height;
                const dx = pointerX - screenX;
                const dy = pointerY - screenY;
                const distanceSq = dx * dx + dy * dy;
                // 当前选中对象稍微扩大热区，便于连续微调；普通对象保持 34px，避免重叠误选。
                const radius = id === selectedId ? 44 : 34;
                if (distanceSq <= radius * radius && distanceSq < nearestDistanceSq) {
                    nearestId = id;
                    nearestDistanceSq = distanceSq;
                }
            });
            return nearestId ?? raycastId;
        };
        const pickTopCameraControl = (event: PointerEvent): { id: string; kind: TopViewCameraControlDrag['kind'] } | null => {
            if (viewModeRef.current !== 'top') return null;
            const selectedId = selectedIdRef.current;
            const cameraObject = objectsRef.current.find(
                (item): item is CameraObject => item.kind === 'camera' && item.id === selectedId && !item.locked,
            );
            if (!cameraObject) return null;
            const rect = renderer.domElement.getBoundingClientRect();
            const pointerX = event.clientX - rect.left;
            const pointerY = event.clientY - rect.top;
            const points = getTopCameraControlPoints(cameraObject);
            const candidates: Array<{ kind: TopViewCameraControlDrag['kind']; point: THREE.Vector3; radius: number }> = [
                { kind: 'rotate', point: points.rotate, radius: 30 },
                { kind: 'fov-left', point: points.left, radius: 24 },
                { kind: 'fov-right', point: points.right, radius: 24 },
            ];
            let best: { kind: TopViewCameraControlDrag['kind']; distanceSq: number } | null = null;
            for (const candidate of candidates) {
                const projected = candidate.point.clone().project(topCamera);
                const screenX = (projected.x * 0.5 + 0.5) * rect.width;
                const screenY = (-projected.y * 0.5 + 0.5) * rect.height;
                const dx = pointerX - screenX;
                const dy = pointerY - screenY;
                const distanceSq = dx * dx + dy * dy;
                if (distanceSq <= candidate.radius * candidate.radius && (!best || distanceSq < best.distanceSq)) {
                    best = { kind: candidate.kind, distanceSq };
                }
            }
            return best ? { id: cameraObject.id, kind: best.kind } : null;
        };
        const hitGroundFromEvent = (event: PointerEvent): Vec3 | null => {
            const rect = renderer.domElement.getBoundingClientRect();
            pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
            pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
            raycaster.setFromCamera(pointer, getRaycastCamera());
            const groundY = settingsRef.current.groundHeight ?? 0;
            world.updateMatrixWorld(true);
            const normal = new THREE.Vector3(0, 1, 0).transformDirection(world.matrixWorld);
            const origin = new THREE.Vector3(0, groundY, 0).applyMatrix4(world.matrixWorld);
            const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, origin);
            const hit = new THREE.Vector3();
            if (!raycaster.ray.intersectPlane(plane, hit)) return null;
            world.worldToLocal(hit);
            return [Number(hit.x.toFixed(3)), Number(hit.y.toFixed(3)), Number(hit.z.toFixed(3))];
        };
        let pathDrawStart: { ground: Vec3; clientY: number } | null = null;
        let pathHandleDrag: { key: string; pointerId: number; y: number; last: Vec3 } | null = null;
        const isPathDrawing = () => Boolean(pathDraftRef.current || objectPathDraftRef.current);
        /** 屏幕上离指针 14px 内最近的路径控制点 */
        const pickPathHandle = (event: PointerEvent) => {
            const handles = pathHandlesRef.current;
            if (!handles?.length) return null;
            const rect = renderer.domElement.getBoundingClientRect();
            const camera = getRaycastCamera();
            world.updateMatrixWorld(true);
            let best: { key: string; point: Vec3; distance: number } | null = null;
            for (const handle of handles) {
                const projected = world.localToWorld(new THREE.Vector3(...handle.point)).project(camera);
                if (projected.z > 1) continue;
                const x = rect.left + (projected.x + 1) / 2 * rect.width;
                const y = rect.top + (1 - projected.y) / 2 * rect.height;
                const distance = Math.hypot(x - event.clientX, y - event.clientY);
                if (distance <= 14 && (!best || distance < best.distance)) best = { ...handle, distance };
            }
            return best;
        };
        const hitPlaneAtY = (event: PointerEvent, y: number): Vec3 | null => {
            const rect = renderer.domElement.getBoundingClientRect();
            pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
            pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
            raycaster.setFromCamera(pointer, getRaycastCamera());
            world.updateMatrixWorld(true);
            const normal = new THREE.Vector3(0, 1, 0).transformDirection(world.matrixWorld);
            const origin = new THREE.Vector3(0, y, 0).applyMatrix4(world.matrixWorld);
            const hit = new THREE.Vector3();
            if (!raycaster.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(normal, origin), hit)) return null;
            world.worldToLocal(hit);
            return [Number(hit.x.toFixed(3)), y, Number(hit.z.toFixed(3))];
        };
        const emitPathGesture = (type: PathDrawGesture['type'], event: PointerEvent, ground: Vec3) => {
            const start = pathDrawStart ?? { ground, clientY: event.clientY };
            const gesture = { type, ground: start.ground, clientY: event.clientY, startClientY: start.clientY };
            if (objectPathDraftRef.current) onObjectPathGestureRef.current?.(gesture);
            else onPathGestureRef.current?.(gesture);
        };
        const onPointerDown = (event: PointerEvent) => {
            if (isPathDrawing() && event.button === 0 && !playingRef.current) {
                if (event.detail >= 2) {
                    onPathFinishRef.current?.();
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    return;
                }
                const handle = pickPathHandle(event);
                if (handle) {
                    pathHandleDrag = { key: handle.key, pointerId: event.pointerId, y: handle.point[1], last: handle.point };
                    orbit.enabled = false;
                    renderer.domElement.setPointerCapture?.(event.pointerId);
                    renderer.domElement.style.cursor = 'grabbing';
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    return;
                }
                const ground = hitGroundFromEvent(event);
                if (ground) {
                    pathDrawStart = { ground, clientY: event.clientY };
                    emitPathGesture('down', event, ground);
                    orbit.enabled = false;
                    renderer.domElement.setPointerCapture?.(event.pointerId);
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    return;
                }
            }
            // 命中坐标轴手柄或真正拖动时拦截点选（交给 TransformControls 拖动手柄）；其余点击点哪儿选哪儿
            if (transform.dragging) return;
            const hitGizmo = hitTransformGizmo(event);
            // 点到坐标轴：绝不改选中，交给 TransformControls（禁止穿透到下层模型）
            // 注意：此处在 capture 阶段，不要 stopPropagation，否则手柄拖动收不到事件
            if (hitGizmo) return;
            // qiaodomayi 式俯视编辑：直接按住对象即可在地面 X/Z 平面拖动；按住空白处仍交给 OrbitControls 平移视野。
            if (viewModeRef.current === 'top' && event.button === 0 && !playingRef.current && toolRef.current !== 'pose') {
                const cameraControl = pickTopCameraControl(event);
                if (cameraControl) {
                    const cameraObject = objectsRef.current.find(
                        (item): item is CameraObject => item.kind === 'camera' && item.id === cameraControl.id,
                    );
                    if (cameraObject) {
                        topViewCameraControlDrag = {
                            pointerId: event.pointerId,
                            id: cameraObject.id,
                            kind: cameraControl.kind,
                            plane: new THREE.Plane().setFromNormalAndCoplanarPoint(
                                new THREE.Vector3(0, 1, 0),
                                new THREE.Vector3(cameraObject.position[0], TOP_CAMERA_GROUND_Y, cameraObject.position[2]),
                            ),
                            startCamera: structuredClone(cameraObject),
                            lastPatch: null,
                        };
                        topOrbit.enabled = false;
                        renderer.domElement.style.cursor = topCameraControlCursor(cameraControl.kind);
                        renderer.domElement.setPointerCapture?.(event.pointerId);
                        event.preventDefault();
                        event.stopImmediatePropagation();
                        return;
                    }
                }
                setPointerFromEvent(event);
                raycaster.setFromCamera(pointer, topCamera);
                raycaster.layers.enable(2);
                const hits = raycaster.intersectObjects(selectableRef.current, true);
                raycaster.layers.disable(2);
                const hitId = pickTopViewObjectId(event, pickObjectId(hits));
                const object = objectsRef.current.find((item) => item.id === hitId);
                const mesh = hitId ? objectMeshesRef.current.get(hitId) : undefined;
                if (hitId && object && mesh && !object.locked) {
                    const planeY = object.kind === 'camera' ? TOP_CAMERA_GROUND_Y : mesh.position.y;
                    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
                        new THREE.Vector3(0, 1, 0),
                        new THREE.Vector3(mesh.position.x, planeY, mesh.position.z),
                    );
                    const hitPoint = new THREE.Vector3();
                    if (raycaster.ray.intersectPlane(plane, hitPoint)) {
                        topViewObjectDrag = {
                            pointerId: event.pointerId,
                            id: hitId,
                            mesh,
                            plane,
                            offset: mesh.position.clone().sub(hitPoint),
                            startPosition: [...object.position] as Vec3,
                            startLookAt: object.kind === 'camera' ? [...object.lookAt] as Vec3 : undefined,
                            lastPatch: null,
                        };
                        onSelect(hitId);
                        topOrbit.enabled = false;
                        renderer.domElement.style.cursor = 'grabbing';
                        renderer.domElement.setPointerCapture?.(event.pointerId);
                        event.preventDefault();
                        event.stopImmediatePropagation();
                        return;
                    }
                }
            }
            // IK 姿态模式：优先命中手脚控制点，命中则开始拖拽，不进入选中
            if (toolRef.current === 'pose') {
                const handles = ikHandlesRef.current;
                if (handles && handles.visible) {
                    const rect = renderer.domElement.getBoundingClientRect();
                    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
                    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
                    raycaster.setFromCamera(pointer, getRaycastCamera());
                    const hit = raycaster.intersectObjects(handles.children, true)[0];
                    const childUd = hit?.object.userData ?? {};
                    const parentUd = hit?.object.parent?.userData ?? {};
                    const handleId = (childUd.ikHandle ?? parentUd.ikHandle) as 'handL' | 'handR' | 'footL' | 'footR' | undefined;
                    const boneId = (childUd.ikBone ?? parentUd.ikBone) as string | undefined;
                    if (handleId || boneId) {
                        const charId = selectedIdRef.current;
                        const mesh = charId ? objectMeshesRef.current.get(charId) : undefined;
                        const model = mesh?.userData.characterModel as THREE.Object3D | undefined;
                        if (charId && model) {
                            event.stopImmediatePropagation();
                            if (handleId) {
                                const bones = collectBonesByName(model);
                                const def = IK_CHAINS[handleId];
                                const effector = findBone(bones, def.effector);
                                if (effector) {
                                    const handleWorld = effector.getWorldPosition(new THREE.Vector3());
                                    const camDir = getRaycastCamera().getWorldDirection(new THREE.Vector3());
                                    ikDragPlaneRef.current = new THREE.Plane().setFromNormalAndCoplanarPoint(camDir, handleWorld);
                                    ikFootYRef.current = handleWorld.y;
                                    ikDragRef.current = { id: handleId, kind: 'ik', characterId: charId };
                                }
                            } else if (boneId) {
                                ikDragRef.current = { id: boneId, kind: 'bone', characterId: charId };
                                ikLastPointerRef.current = { x: event.clientX, y: event.clientY };
                            }
                            ikCharacterIdRef.current = charId;
                        }
                        return;
                    }
                }
                return;
            }
            const canvasRect = renderer.domElement.getBoundingClientRect();
            const frame = frameRectRef.current;
            const localX = event.clientX - canvasRect.left;
            const localY = event.clientY - canvasRect.top;
            if (frame) {
                if (
                    localX < frame.x ||
                    localX > frame.x + frame.width ||
                    localY < frame.y ||
                    localY > frame.y + frame.height
                ) {
                    onSelect(null);
                    onBlankClick?.();
                    return;
                }
                pointer.x = ((localX - frame.x) / frame.width) * 2 - 1;
                pointer.y = -((localY - frame.y) / frame.height) * 2 + 1;
            } else {
                pointer.x = (localX / canvasRect.width) * 2 - 1;
                pointer.y = -(localY / canvasRect.height) * 2 + 1;
            }
            raycaster.setFromCamera(pointer, getRaycastCamera());
            if (viewModeRef.current === 'top') raycaster.layers.enable(2);
            const hits = raycaster.intersectObjects(selectableRef.current, true);
            raycaster.layers.disable(2);
            const raycastId = pickObjectId(hits);
            const hitId = viewModeRef.current === 'top' ? pickTopViewObjectId(event, raycastId) : raycastId;
            if (event.altKey && event.button === 0 && viewModeRef.current === 'director') {
                const orbit = orbitRef.current;
                if (orbit) {
                    if (hitId) {
                        const object = objectsRef.current.find((item) => item.id === hitId);
                        if (object) orbit.target.set(...object.position);
                    } else {
                        const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(settingsRef.current.groundHeight ?? 0));
                        const pivot = new THREE.Vector3();
                        if (raycaster.ray.intersectPlane(plane, pivot)) orbit.target.copy(pivot);
                    }
                    orbit.update();
                    event.preventDefault();
                    return;
                }
            }
            onSelect(hitId);
            if (!hitId) onBlankClick?.();
        };
        const onPointerMove = (event: PointerEvent) => {
            if (event.buttons !== 0 || transform.dragging || ikDragRef.current) return;
            const canvasRect = renderer.domElement.getBoundingClientRect();
            const frame = frameRectRef.current;
            const localX = event.clientX - canvasRect.left;
            const localY = event.clientY - canvasRect.top;
            if (frame) {
                pointer.x = ((localX - frame.x) / frame.width) * 2 - 1;
                pointer.y = -((localY - frame.y) / frame.height) * 2 + 1;
            } else {
                pointer.x = (localX / canvasRect.width) * 2 - 1;
                pointer.y = -(localY / canvasRect.height) * 2 + 1;
            }
            raycaster.setFromCamera(pointer, getRaycastCamera());
            const hits = raycaster.intersectObjects(selectableRef.current, true);
            const hitId = pickObjectId(hits);
            if (viewModeRef.current === 'top') {
                const cameraControl = pickTopCameraControl(event);
                if (cameraControl) {
                    renderer.domElement.style.cursor = topCameraControlCursor(cameraControl.kind);
                    return;
                }
                const object = objectsRef.current.find((item) => item.id === hitId);
                renderer.domElement.style.cursor = hitId && !object?.locked ? 'move' : 'grab';
            }
            if (hitId === hoverIdRef.current) return;
            hoverIdRef.current = hitId;
            if (hoverOutlineRootRef.current) {
                detachMeshOutline(hoverOutlineRootRef.current);
            }
            hoverOutlineRootRef.current = null;
            // 悬停 / 选中均不显示描边
        };
        renderer.domElement.addEventListener('pointerdown', onPointerDown, true);
        renderer.domElement.addEventListener('pointermove', onPointerMove);
        const onPathPointerMove = (event: PointerEvent) => {
            if (pathHandleDrag && event.pointerId === pathHandleDrag.pointerId) {
                const point = hitPlaneAtY(event, pathHandleDrag.y);
                if (point) {
                    pathHandleDrag.last = point;
                    onPathHandleDragRef.current?.(pathHandleDrag.key, point, false);
                }
                event.preventDefault();
                return;
            }
            if (!pathDrawStart || !isPathDrawing()) return;
            emitPathGesture('move', event, pathDrawStart.ground);
            event.preventDefault();
        };
        const onPathPointerUp = (event: PointerEvent) => {
            if (pathHandleDrag && event.pointerId === pathHandleDrag.pointerId) {
                onPathHandleDragRef.current?.(pathHandleDrag.key, pathHandleDrag.last, true);
                pathHandleDrag = null;
                renderer.domElement.style.cursor = isPathDrawing() ? 'crosshair' : '';
                event.preventDefault();
                return;
            }
            if (!pathDrawStart || !isPathDrawing()) return;
            emitPathGesture('up', event, pathDrawStart.ground);
            pathDrawStart = null;
            event.preventDefault();
        };
        window.addEventListener('pointermove', onPathPointerMove, true);
        window.addEventListener('pointerup', onPathPointerUp, true);
        window.addEventListener('pointercancel', onPathPointerUp, true);

        const onTopCameraControlPointerMove = (event: PointerEvent) => {
            const drag = topViewCameraControlDrag;
            if (!drag || event.pointerId !== drag.pointerId) return;
            setPointerFromEvent(event);
            raycaster.setFromCamera(pointer, topCamera);
            const hitPoint = new THREE.Vector3();
            if (!raycaster.ray.intersectPlane(drag.plane, hitPoint)) return;
            const camera = drag.startCamera;
            const position = new THREE.Vector3(...camera.position);
            const toPointer = hitPoint.clone().sub(position);
            toPointer.y = 0;
            if (toPointer.lengthSq() < 0.0025) return;

            let patch: Partial<CameraObject>;
            if (drag.kind === 'rotate') {
                const horizontalDistance = Math.max(
                    0.5,
                    Math.hypot(camera.lookAt[0] - camera.position[0], camera.lookAt[2] - camera.position[2]),
                );
                const direction = toPointer.normalize();
                patch = {
                    lookAt: [
                        Number((camera.position[0] + direction.x * horizontalDistance).toFixed(2)),
                        camera.lookAt[1],
                        Number((camera.position[2] + direction.z * horizontalDistance).toFixed(2)),
                    ],
                    // 俯视旋转以 lookAt 为准；清掉旧欧拉角，避免它覆盖新的朝向。
                    rotation: [0, 0, 0],
                };
            } else {
                const forward = new THREE.Vector3(
                    camera.lookAt[0] - camera.position[0],
                    0,
                    camera.lookAt[2] - camera.position[2],
                );
                if (forward.lengthSq() < 0.0025) forward.set(0, 0, -1);
                forward.normalize();
                const pointerDirection = toPointer.normalize();
                const halfAngle = Math.acos(THREE.MathUtils.clamp(forward.dot(pointerDirection), -1, 1));
                const fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(halfAngle) * 2, 12, 120);
                patch = { fov: Number(fov.toFixed(1)) };
            }
            renderer.domElement.style.cursor = topCameraControlCursor(drag.kind);
            drag.lastPatch = patch;
            onObjectTransform(drag.id, patch, true);
            event.preventDefault();
            event.stopImmediatePropagation();
        };
        const onTopCameraControlPointerUp = (event: PointerEvent) => {
            const drag = topViewCameraControlDrag;
            if (!drag || event.pointerId !== drag.pointerId) return;
            if (drag.lastPatch) onObjectTransform(drag.id, drag.lastPatch, false);
            topViewCameraControlDrag = null;
            renderer.domElement.releasePointerCapture?.(event.pointerId);
            renderer.domElement.style.cursor = viewModeRef.current === 'top' ? 'grab' : '';
            setSceneLayoutRevision((value) => value + 1);
            event.preventDefault();
            event.stopImmediatePropagation();
        };
        window.addEventListener('pointermove', onTopCameraControlPointerMove, true);
        window.addEventListener('pointerup', onTopCameraControlPointerUp, true);
        window.addEventListener('pointercancel', onTopCameraControlPointerUp, true);

        const onTopObjectPointerMove = (event: PointerEvent) => {
            const drag = topViewObjectDrag;
            if (!drag || event.pointerId !== drag.pointerId) return;
            setPointerFromEvent(event);
            raycaster.setFromCamera(pointer, topCamera);
            const hitPoint = new THREE.Vector3();
            if (!raycaster.ray.intersectPlane(drag.plane, hitPoint)) return;

            let nextX = hitPoint.x + drag.offset.x;
            let nextZ = hitPoint.z + drag.offset.z;
            if (settingsRef.current.gridSnap) {
                nextX = snap(nextX, 0.5);
                nextZ = snap(nextZ, 0.5);
            }
            const position: Vec3 = [Number(nextX.toFixed(2)), drag.startPosition[1], Number(nextZ.toFixed(2))];
            if (drag.mesh.userData.isTopViewCameraRepresentation) {
                drag.mesh.position.set(position[0], TOP_CAMERA_GROUND_Y, position[2]);
            } else {
                drag.mesh.position.set(...position);
            }
            const patch: Partial<SceneObject> = { position };
            if (drag.startLookAt) {
                (patch as Partial<CameraObject>).lookAt = [
                    Number((drag.startLookAt[0] + position[0] - drag.startPosition[0]).toFixed(2)),
                    drag.startLookAt[1],
                    Number((drag.startLookAt[2] + position[2] - drag.startPosition[2]).toFixed(2)),
                ];
            }
            drag.lastPatch = patch;
            onObjectTransform(drag.id, patch, true);
            renderer.domElement.style.cursor = 'grabbing';
            event.preventDefault();
            event.stopImmediatePropagation();
        };
        const onTopObjectPointerUp = (event: PointerEvent) => {
            const drag = topViewObjectDrag;
            if (!drag || event.pointerId !== drag.pointerId) return;
            if (drag.lastPatch) onObjectTransform(drag.id, drag.lastPatch, false);
            topViewObjectDrag = null;
            renderer.domElement.releasePointerCapture?.(event.pointerId);
            renderer.domElement.style.cursor = viewModeRef.current === 'top' ? 'grab' : '';
            setSceneLayoutRevision((value) => value + 1);
            event.preventDefault();
            event.stopImmediatePropagation();
        };
        window.addEventListener('pointermove', onTopObjectPointerMove, true);
        window.addEventListener('pointerup', onTopObjectPointerUp, true);
        window.addEventListener('pointercancel', onTopObjectPointerUp, true);

        const onIkPointerMove = (event: PointerEvent) => {
            const drag = ikDragRef.current;
            if (!drag) return;
            const mesh = objectMeshesRef.current.get(drag.characterId);
            const model = mesh?.userData.characterModel as THREE.Object3D | undefined;
            if (!model) return;
            const bones = collectBonesByName(model);
            if (drag.kind === 'ik') {
                const camera = getRaycastCamera();
                const plane = ikDragPlaneRef.current;
                if (!camera || !plane) return;
                const rect = renderer.domElement.getBoundingClientRect();
                pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
                pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
                raycaster.setFromCamera(pointer, camera);
                const target = new THREE.Vector3();
                if (!raycaster.ray.intersectPlane(plane, target)) return;
                if (settingsRef.current.footLock && (drag.id === 'footL' || drag.id === 'footR')) target.y = ikFootYRef.current;
                const def = IK_CHAINS[drag.id as 'handL' | 'handR' | 'footL' | 'footR'];
                const chain = def.bones.map((n) => findBone(bones, n)).filter((b): b is THREE.Bone => !!b);
                const effector = findBone(bones, def.effector);
                if (!effector || chain.length === 0) return;
                ccdSolve(chain, effector, target, model, 14);
                syncAllHandlePositions(ikHandlesRef.current, bones);
            } else if (drag.kind === 'bone') {
                const def = BONE_HANDLES.find((d) => d.id === drag.id);
                if (!def) return;
                const bone = def.bones.map((n) => findBone(bones, n)).find((b): b is THREE.Bone => !!b);
                if (!bone) return;
                const last = ikLastPointerRef.current;
                const dx = event.clientX - last.x;
                const dy = event.clientY - last.y;
                ikLastPointerRef.current = { x: event.clientX, y: event.clientY };
                if (dx || dy) {
                    if (event.shiftKey) {
                        const boneDir = new THREE.Vector3(0, 1, 0).applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion()));
                        applyWorldRotation(bone, boneDir, dx * 0.008);
                    } else {
                        const yawAxis = new THREE.Vector3(0, 1, 0);
                        const camRight = new THREE.Vector3().setFromMatrixColumn(getRaycastCamera().matrixWorld, 0);
                        if (dx) applyWorldRotation(bone, yawAxis, dx * 0.008);
                        if (dy) applyWorldRotation(bone, camRight, dy * 0.008);
                    }
                    refreshSkinnedMeshes(model);
                    syncAllHandlePositions(ikHandlesRef.current, bones);
                }
            }
        };
        const onIkPointerUp = () => {
            const drag = ikDragRef.current;
            if (!drag) return;
            ikDragRef.current = null;
            const mesh = objectMeshesRef.current.get(drag.characterId);
            const model = mesh?.userData.characterModel as THREE.Object3D | undefined;
            if (!model) return;
            const bones = collectBonesByName(model);
            const bonePoses: Record<string, number[]> = {};
            if (drag.kind === 'ik') {
                const def = IK_CHAINS[drag.id as 'handL' | 'handR' | 'footL' | 'footR'];
                const chain = def.bones.map((n) => findBone(bones, n)).filter((b): b is THREE.Bone => !!b);
                chain.forEach((b) => { bonePoses[normalizeBoneName(b.name)] = b.quaternion.toArray(); });
            } else {
                const def = BONE_HANDLES.find((d) => d.id === drag.id);
                const bone = def?.bones.map((n) => findBone(bones, n)).find((b): b is THREE.Bone => !!b);
                if (bone) bonePoses[normalizeBoneName(bone.name)] = bone.quaternion.toArray();
            }
            if (Object.keys(bonePoses).length) {
                const existing = objectsRef.current.find((item) => item.id === drag.characterId);
                const prev = existing && 'bonePoses' in existing ? (existing.bonePoses ?? {}) : {};
                onObjectTransform(drag.characterId, { bonePoses: { ...prev, ...bonePoses } } as Partial<SceneObject>, false);
            }
        };
        window.addEventListener('pointermove', onIkPointerMove);
        window.addEventListener('pointerup', onIkPointerUp);
        const onMovementKeyDown = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (target?.matches('input, textarea, select, [contenteditable="true"]')) return;
            const controlling = Boolean(controlCharacterIdRef.current) && !playingRef.current;
            if (event.key === 'Shift') {
                sprintHeldRef.current = true;
                return;
            }
            if (event.key === 'Control' || event.code === 'ControlLeft' || event.code === 'ControlRight') {
                if (controlling) {
                    crouchHeldRef.current = true;
                    event.preventDefault();
                }
                return;
            }
            if (controlling && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                event.stopImmediatePropagation();
                const key = event.key.toLowerCase();
                if (['w', 'a', 's', 'd', 'q', 'e'].includes(key)) movementKeysRef.current.add(key);
                return;
            }
            if (event.code === 'Space') {
                if (!controlling) return;
                event.preventDefault();
                event.stopImmediatePropagation();
                if (event.repeat || characterJumpRef.current) return;
                const mesh = objectMeshesRef.current.get(controlCharacterIdRef.current!);
                if (mesh) {
                    characterJumpRef.current = { vy: CHARACTER_JUMP_SPEED, groundY: mesh.position.y };
                }
                return;
            }
            const key = event.key.toLowerCase();
            if (!['w', 'a', 's', 'd', 'q', 'e'].includes(key)) return;
            if (!controlling && (event.ctrlKey || event.metaKey || event.altKey)) return;
            movementKeysRef.current.add(key);
            event.preventDefault();
            if (controlling) event.stopImmediatePropagation();
        };
        const onMovementKeyUp = (event: KeyboardEvent) => {
            if (event.key === 'Shift') sprintHeldRef.current = false;
            if (event.key === 'Control' || event.code === 'ControlLeft' || event.code === 'ControlRight') {
                crouchHeldRef.current = false;
            }
            movementKeysRef.current.delete(event.key.toLowerCase());
            if (movementKeysRef.current.size === 0) {
                controlBurstRef.current = false;
                const pending = characterMovePatchRef.current;
                if (pending) {
                    const pose: PosePreset = crouchHeldRef.current ? 'squat' : 'stand';
                    lastControlPoseRef.current = pose;
                    characterMovePatchRef.current = null;
                    onObjectTransformRef.current(pending.id, {
                        position: pending.position,
                        ...(pending.rotation ? { rotation: pending.rotation } : {}),
                        pose,
                    } as Partial<SceneObject>, false);
                }
                flushCameraMove();
            }
        };
        const clearMovementKeys = () => {
            flushCameraMove();
            movementKeysRef.current.clear();
            sprintHeldRef.current = false;
            crouchHeldRef.current = false;
            controlBurstRef.current = false;
        };
        window.addEventListener('keydown', onMovementKeyDown, true);
        window.addEventListener('keyup', onMovementKeyUp);
        window.addEventListener('blur', clearMovementKeys);

        const resize = () => {
            const width = mount.clientWidth;
            const height = Math.max(mount.clientHeight, 1);
            renderer.setPixelRatio(1);
            renderer.setSize(width, height);
            camera.aspect = width / Math.max(height, 1);
            camera.updateProjectionMatrix();
            syncTopCameraProjection(topCamera, width, height);
        };
        const resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(mount);

        const previewBuf = {
            w: 320,
            h: 180,
            pixels: new Uint8Array(320 * 180 * 4),
            image: new ImageData(320, 180),
        };
        const livePreviewTarget = new THREE.WebGLRenderTarget(previewBuf.w, previewBuf.h, {
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            format: THREE.RGBAFormat,
            type: THREE.UnsignedByteType,
        });
        livePreviewTarget.texture.colorSpace = THREE.SRGBColorSpace;
        const livePreviewCamera = new THREE.PerspectiveCamera(50, previewBuf.w / previewBuf.h, 0.1, 80);

        let lastPreviewTime = -Infinity;
        const blitLiveCameraPreview = (now: number) => {
            // GPU 同步读回只供小监视器使用，限制到 20fps，主视口保持逐帧渲染。
            if (now - lastPreviewTime < 50) return;
            const cameraId = livePreviewCameraIdRef.current;
            const canvases = [
                pipPreviewCanvasFromPropsRef.current?.current,
                panelPreviewCanvasFromPropsRef.current?.current,
            ].filter((canvas): canvas is HTMLCanvasElement => canvas != null && canvas.clientWidth > 0 && canvas.clientHeight > 0);
            if (!cameraId || canvases.length === 0) return;
            const cameraObject = objectsRef.current.find((object): object is CameraObject => object.kind === 'camera' && object.id === cameraId);
            if (!cameraObject) return;
            lastPreviewTime = now;

            const nextW = Math.max(160, Math.min(1280, Math.round(previewSizeRef.current.w)));
            const nextH = Math.max(90, Math.min(720, Math.round(previewSizeRef.current.h)));
            if (nextW !== previewBuf.w || nextH !== previewBuf.h) {
                previewBuf.w = nextW;
                previewBuf.h = nextH;
                previewBuf.pixels = new Uint8Array(nextW * nextH * 4);
                previewBuf.image = new ImageData(nextW, nextH);
                livePreviewTarget.setSize(nextW, nextH);
            }

            const mesh = objectMeshesRef.current.get(cameraId);
            livePreviewCamera.fov = cameraObject.fov;
            livePreviewCamera.aspect = previewBuf.w / previewBuf.h;
            livePreviewCamera.near = 0.1;
            livePreviewCamera.far = 80;
            applyViewLayers(livePreviewCamera, settingsRef.current, true);
            const sceneCamera = sceneCameraRef.current;
            if (viewModeRef.current === 'camera' && (cameraOrbitDraggingRef.current || cameraMovePatchRef.current) && sceneCamera && getActiveCameraObject()?.id === cameraId) {
                livePreviewCamera.position.copy(sceneCamera.position);
                livePreviewCamera.quaternion.copy(sceneCamera.quaternion);
                livePreviewCamera.fov = sceneCamera.fov;
            } else {
                // 播放中机位由时间线驱动，小监视器跟随播放姿态而不是机位的静态位置。
                const playback = playbackCameraRef.current?.cameraId === cameraId ? playbackCameraRef.current : null;
                syncSceneCameraFromObject(livePreviewCamera, playback ? { ...cameraObject, position: playback.position, lookAt: playback.lookAt, fov: playback.fov } : cameraObject, previewBuf.w / previewBuf.h);
            }
            livePreviewCamera.updateProjectionMatrix();
            livePreviewCamera.updateMatrixWorld(true);

            const previousMeshVisible = mesh?.visible;
            if (mesh) mesh.visible = false;
            setDirectorOverlayVisible(false);
            const previousTarget = renderer.getRenderTarget();
            renderer.setRenderTarget(livePreviewTarget);
            renderer.render(scene, livePreviewCamera);
            renderer.setRenderTarget(previousTarget);
            if (mesh) mesh.visible = previousMeshVisible ?? false;
            setDirectorOverlayVisible(true);

            renderer.readRenderTargetPixels(livePreviewTarget, 0, 0, previewBuf.w, previewBuf.h, previewBuf.pixels);
            const dest = previewBuf.image.data;
            for (let y = 0; y < previewBuf.h; y += 1) {
                const srcRow = (previewBuf.h - 1 - y) * previewBuf.w * 4;
                dest.set(previewBuf.pixels.subarray(srcRow, srcRow + previewBuf.w * 4), y * previewBuf.w * 4);
            }
            for (const canvas of canvases) {
                if (canvas.width !== previewBuf.w) canvas.width = previewBuf.w;
                if (canvas.height !== previewBuf.h) canvas.height = previewBuf.h;
                canvas.getContext('2d')?.putImageData(previewBuf.image, 0, 0);
            }
        };

        const syncTopCameraHud = () => {
            const nameElement = topCameraNameRef.current;
            if (!nameElement) return;
            const selectedCamera = viewModeRef.current === 'top'
                ? objectsRef.current.find(
                    (item): item is CameraObject => item.kind === 'camera' && item.id === selectedIdRef.current,
                )
                : null;
            if (!selectedCamera) {
                nameElement.style.display = 'none';
                return;
            }

            const rect = renderer.domElement.getBoundingClientRect();
            const placeElement = (element: HTMLDivElement, worldPosition: THREE.Vector3) => {
                const projected = worldPosition.project(topCamera);
                if (projected.z < -1 || projected.z > 1 || Math.abs(projected.x) > 1.06 || Math.abs(projected.y) > 1.06) {
                    element.style.display = 'none';
                    return;
                }
                element.style.display = 'block';
                element.style.left = `${Math.round((projected.x * 0.5 + 0.5) * rect.width)}px`;
                element.style.top = `${Math.round((-projected.y * 0.5 + 0.5) * rect.height)}px`;
            };

            nameElement.textContent = selectedCamera.name;
            placeElement(nameElement, topCameraLocalToWorld(selectedCamera, 0, 0.86));
        };

        let frame = 0;
        let previousFrameTime = performance.now();
        const animate = (now = performance.now()) => {
            if (document.hidden) {
                frame = 0;
            } else {
                frame = requestAnimationFrame(animate);
            }
            const deltaSeconds = Math.min(0.05, Math.max(0, (now - previousFrameTime) / 1000));
            previousFrameTime = now;
            const applyFly = (flyCamera: THREE.Camera, flyOrbit: OrbitControls) => {
                const forward = flyOrbit.target.clone().sub(flyCamera.position);
                forward.y = 0;
                if (forward.lengthSq() < 0.0001) forward.set(0, 0, -1);
                forward.normalize();
                const right = forward.clone().cross(new THREE.Vector3(0, 1, 0)).normalize();
                const direction = new THREE.Vector3();
                if (movementKeysRef.current.has('w')) direction.add(forward);
                if (movementKeysRef.current.has('s')) direction.sub(forward);
                if (movementKeysRef.current.has('d')) direction.add(right);
                if (movementKeysRef.current.has('a')) direction.sub(right);
                if (direction.lengthSq() > 0) {
                    direction.normalize().multiplyScalar(3.4 * deltaSeconds);
                    flyCamera.position.add(direction);
                    flyOrbit.target.add(direction);
                }
                const vertical = (movementKeysRef.current.has('q') ? 1 : 0) - (movementKeysRef.current.has('e') ? 1 : 0);
                if (vertical !== 0) {
                    const lift = 3.4 * deltaSeconds * vertical;
                    flyCamera.position.y += lift;
                    flyOrbit.target.y += lift;
                }
            };
            const controlId = controlCharacterIdRef.current;
            const controllingCharacter = Boolean(controlId) && !playingRef.current && !transform.dragging;
            if (controllingCharacter && controlId) {
                const obj = objectsRef.current.find((item) => item.id === controlId);
                const mesh = objectMeshesRef.current.get(controlId);
                const flyCamera = viewModeRef.current === 'camera'
                    ? sceneCamera
                    : viewModeRef.current === 'top'
                        ? topCamera
                        : camera;
                const keys = movementKeysRef.current;
                const moving = keys.has('w') || keys.has('a') || keys.has('s') || keys.has('d');
                const crouching = crouchHeldRef.current;
                crouchBlendRef.current += ((crouching ? 1 : 0) - crouchBlendRef.current) * Math.min(1, deltaSeconds * 12);
                const gait: CharacterGait = !moving ? 'idle' : (!crouching && sprintHeldRef.current) ? 'run' : 'walk';
                onControlTickRef.current?.(deltaSeconds, moving || crouching || Boolean(characterJumpRef.current) || gait !== 'idle');
                if (obj?.kind === 'character' && !obj.locked && mesh) {
                    const model = mesh.userData.characterModel as THREE.Object3D | undefined;
                    const libraryPlayback = characterAnimationPlaybackRef.current;
                    const libraryAnimationActive = Boolean(
                        libraryPlayback
                        && libraryPlayback.characterId === controlId
                        && libraryPlayback.animationId === characterAnimationIdRef.current
                        && libraryPlayback.model === model,
                    );
                    let loco: CharacterLocomotion | null = null;
                    let useCrouch = false;
                    if (libraryAnimationActive && libraryPlayback) {
                        libraryPlayback.mixer.update(deltaSeconds);
                    } else {
                        loco = ensureCharacterLocomotionRef.current(mesh);
                        if (loco && !loco.crouch) {
                            const squatSource = poseFbxTemplatesRef.current.squat;
                            if (squatSource) attachCrouchClip(loco, squatSource, 0.92);
                        }
                        useCrouch = crouching && Boolean(loco?.crouch);
                        if (useCrouch && loco) {
                            holdCrouchPose(loco);
                        } else if (loco) {
                            if (loco.current === 'crouch') loco.crouch?.stop();
                            if (gait === 'idle' && !loco.idle) {
                                loco.walk.stop();
                                loco.run.stop();
                                loco.current = 'idle';
                                if (model) {
                                    restoreRestBonePose(model);
                                    refreshSkinnedMeshes(model);
                                }
                            } else {
                                fadeCharacterGait(loco, gait);
                                loco.mixer.update(deltaSeconds);
                            }
                        }
                    }
                    const jump = characterJumpRef.current;
                    const airborne = Boolean(jump);
                    let moved = false;
                    if (flyCamera && (moving || (!airborne && (keys.has('q') || keys.has('e'))))) {
                        const forward = new THREE.Vector3();
                        flyCamera.getWorldDirection(forward);
                        if (viewModeRef.current === 'top') forward.set(0, 0, -1);
                        forward.y = 0;
                        if (forward.lengthSq() < 0.0001) forward.set(0, 0, -1);
                        forward.normalize();
                        const right = forward.clone().cross(new THREE.Vector3(0, 1, 0)).normalize();
                        const direction = new THREE.Vector3();
                        if (keys.has('w')) direction.add(forward);
                        if (keys.has('s')) direction.sub(forward);
                        if (keys.has('d')) direction.add(right);
                        if (keys.has('a')) direction.sub(right);
                        const speed = crouching
                            ? CHARACTER_CROUCH_SPEED
                            : gait === 'run' ? CHARACTER_RUN_SPEED : CHARACTER_WALK_SPEED;
                        const airMul = airborne && moving ? CHARACTER_LONG_JUMP_BOOST : 1;
                        if (direction.lengthSq() > 0) {
                            direction.normalize().multiplyScalar(speed * airMul * deltaSeconds);
                            mesh.position.add(direction);
                            mesh.rotation.y = Math.atan2(direction.x, direction.z);
                            moved = true;
                        }
                        if (!airborne) {
                            const vertical = (keys.has('q') ? 1 : 0) - (keys.has('e') ? 1 : 0);
                            if (vertical !== 0) {
                                mesh.position.y += 3.4 * deltaSeconds * vertical;
                                moved = true;
                            }
                        }
                    }
                    if (jump) {
                        jump.vy -= CHARACTER_JUMP_GRAVITY * deltaSeconds;
                        mesh.position.y += jump.vy * deltaSeconds;
                        if (mesh.position.y <= jump.groundY) {
                            mesh.position.y = jump.groundY;
                            characterJumpRef.current = null;
                        }
                        moved = true;
                    }
                    mesh.userData.playbackGait = undefined;
                    const posePreset: PosePreset = libraryAnimationActive
                        ? obj.pose
                        : useCrouch ? 'squat' : gait === 'run' ? 'run' : gait === 'walk' ? 'walk' : 'stand';
                    const lastPose = lastControlPoseRef.current;
                    const shouldKeyPose = !libraryAnimationActive && lastPose !== posePreset && !(lastPose == null && posePreset === 'stand');
                    if (lastPose == null || lastPose !== posePreset) lastControlPoseRef.current = posePreset;
                    if (moved || shouldKeyPose) {
                        const landed = airborne && !characterJumpRef.current;
                        const first = !controlBurstRef.current;
                        controlBurstRef.current = true;
                        const position = vecFromObject(mesh);
                        const rotation: Vec3 = [
                            obj.rotation[0],
                            Number(THREE.MathUtils.radToDeg(mesh.rotation.y).toFixed(2)),
                            obj.rotation[2],
                        ];
                        const commit = first || landed || shouldKeyPose;
                        characterMovePatchRef.current = commit ? null : { id: controlId, position, rotation, pose: posePreset };
                        onObjectTransformRef.current(controlId, { position, rotation, pose: posePreset }, !commit);
                    }
                }
            } else if (viewModeRef.current === 'director' && movementKeysRef.current.size > 0 && !transform.dragging) {
                applyFly(camera, orbit);
            }
            objectMeshesRef.current.forEach((item, id) => {
                const model = item.userData.characterModel as THREE.Object3D | undefined;
                if (model) tickPoseBlend(model, deltaSeconds);
                if (id === controlCharacterIdRef.current) return;
                const gait = item.userData.playbackGait as PosePreset | undefined;
                const loco = item.userData.locomotion as CharacterLocomotion | undefined;
                if (!loco || !gait) return;
                if (gait === 'squat') holdCrouchPose(loco);
                else loco.mixer.update(deltaSeconds);
            });
            const cameraLocked = viewModeRef.current === 'camera' && !playingRef.current && !transform.dragging && !ikDragRef.current;
            if (cameraMovePatchRef.current && (!cameraLocked || controllingCharacter || cameraMovePatchRef.current.id !== getActiveCameraObject()?.id)) flushCameraMove();
            if (!controllingCharacter && cameraLocked && movementKeysRef.current.size > 0) {
                applyFly(sceneCamera, cameraOrbit);
                // 连续移动只改 Three 相机；结束后一次写回，避免每帧重建路径和触发保存。
                stageLockedCamera();
            }
            orbit.enabled = viewModeRef.current === 'director' && !transform.dragging && !ikDragRef.current && !transform.axis && !pathDraftRef.current;
            cameraOrbit.enabled = cameraLocked;
            topOrbit.enabled = viewModeRef.current === 'top' && !topViewObjectDrag && !topViewCameraControlDrag && !transform.dragging && !ikDragRef.current && !transform.axis;
            orbit.update();
            cameraOrbit.update();
            topOrbit.update();
            if (viewModeRef.current === 'top') {
                const yaw = topViewYawRef.current;
                topCamera.up.set(-Math.sin(yaw), 0, -Math.cos(yaw));
                topCamera.lookAt(topOrbit.target);
            }
            renderScene();
            syncTopCameraHud();
            blitLiveCameraPreview(now);
        };
        const onViewportVisibility = () => {
            if (document.hidden) {
                clearMovementKeys();
                if (frame) cancelAnimationFrame(frame);
                frame = 0;
            } else if (frame === 0) {
                frame = requestAnimationFrame(animate);
            }
        };
        document.addEventListener('visibilitychange', onViewportVisibility);
        animate();

        return () => {
            disposed = true;
            disposedRef.current = true;
            document.removeEventListener('visibilitychange', onViewportVisibility);
            if (modelRefreshTimerRef.current !== null) {
                window.clearTimeout(modelRefreshTimerRef.current);
                modelRefreshTimerRef.current = null;
            }
            poseLoadInFlightRef.current.clear();
            // 释放每个实例网格（克隆材质 + 自有几何/纹理），避免关闭后 three.js 残留延迟到 GC
            for (const mesh of objectMeshesRef.current.values()) {
                disposeSceneObjectRoot(mesh);
            }
            objectMeshesRef.current.clear();
            objectSignaturesRef.current.clear();
            backgroundKeyRef.current = null;
            gridRef.current = null;
            panoramaRef.current = null;
            groundRef.current = null;
            cancelAnimationFrame(frame);
            resizeObserver.disconnect();
            renderer.domElement.removeEventListener('pointerdown', onPointerDown, true);
            renderer.domElement.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointermove', onPathPointerMove, true);
            window.removeEventListener('pointerup', onPathPointerUp, true);
            window.removeEventListener('pointercancel', onPathPointerUp, true);
            window.removeEventListener('pointermove', onTopCameraControlPointerMove, true);
            window.removeEventListener('pointerup', onTopCameraControlPointerUp, true);
            window.removeEventListener('pointercancel', onTopCameraControlPointerUp, true);
            window.removeEventListener('pointermove', onTopObjectPointerMove, true);
            window.removeEventListener('pointerup', onTopObjectPointerUp, true);
            window.removeEventListener('pointercancel', onTopObjectPointerUp, true);
            window.removeEventListener('pointermove', onIkPointerMove);
            window.removeEventListener('pointerup', onIkPointerUp);
            window.removeEventListener('keydown', onMovementKeyDown, true);
            window.removeEventListener('keyup', onMovementKeyUp);
            window.removeEventListener('blur', clearMovementKeys);
            movementKeysRef.current.clear();
            topViewObjectDrag = null;
            ikDragRef.current = null;
            ikCharacterIdRef.current = null;
            ikHandlesRef.current = null;
            universalGizmoRef.current = null;
            transform.dispose();
            orbit.dispose();
            cameraOrbit.dispose();
            topOrbit.dispose();
            topCameraRef.current = null;
            topOrbitRef.current = null;
            livePreviewTarget.dispose();
            renderer.forceContextLoss?.();
            renderer.dispose();
            renderer.domElement.remove();
        };
    }, []);

    /** 播放时强制隐藏变换坐标轴（机位视角/导演视角都隐藏；同时禁用交互） */
    useEffect(() => {
        const t = transformRef.current as (TransformControls & { _gizmo?: THREE.Object3D; _root?: THREE.Object3D }) | null;
        if (!t) return;
        if (playing) {
            t.enabled = false;
            t.getHelper().visible = false;
            setDirectorOverlayVisible(false);
            // 只藏 helper 根节点即可；不要改 _gizmo.visible，否则停止播放后 attach 无法恢复子节点显示
        } else {
            setDirectorOverlayVisible(true);
            // 兼容：若此前错误地把 _gizmo 关掉，这里一并恢复（显示仍由导演视角条件控制）
            if (t._gizmo) t._gizmo.visible = true;
            const showAxes = viewModeRef.current === 'director' && !!t.object && toolRef.current !== 'pose' && !controlCharacterIdRef.current;
            t.enabled = showAxes;
            t.getHelper().visible = showAxes;
        }
    }, [playing]);

    /** 灯光 / 曝光设置变化时刷新 */
    useEffect(() => {
        applyLighting();
    }, [
        settings.ambientIntensity, settings.keyIntensity, settings.fillIntensity,
        settings.keyAzimuth, settings.keyElevation, settings.exposure,
        settings.ambientColor, settings.keyColor, settings.fillColor, clayMode,
    ]);

    useEffect(() => {
        if (viewMode !== 'camera' || playing) {
            lastLockedCameraIdRef.current = null;
            return;
        }
        const cam = getActiveCameraObject();
        const sceneCamera = sceneCameraRef.current;
        const cameraOrbit = cameraOrbitRef.current;
        const mount = mountRef.current;
        if (!cam || !sceneCamera || !cameraOrbit || cameraOrbitDraggingRef.current || cameraMovePatchRef.current) return;
        const aspect = mount ? mount.clientWidth / Math.max(mount.clientHeight, 1) : 16 / 9;
        syncSceneCameraFromObject(sceneCamera, cam, aspect);
        cameraOrbit.target.set(...cam.lookAt);
        cameraOrbit.update();
            lastLockedCameraIdRef.current = cam.id;
    }, [viewMode, playing, selectedId, timelineCameraId, objects]);

    useEffect(() => {
        const overlay = pathOverlayRef.current;
        const height = heightLineRef.current;
        if (!overlay || !height) return;
        const hover = pathDraft?.hoverPoint ?? objectPathDraft?.hoverPoint ?? null;
        const hoverOnCamera = pathDraft?.step === 'draw_camera' || (pathDraft?.step === 'place' && pathDraft.mode === 'fixed_camera');
        const objectHover = objectPathDraft ? (hover ? [...objectPathDraft.points, hover] : objectPathDraft.points) : undefined;
        const paths = collectScenePaths({
            cameraKeyframes,
            objectKeyframes,
            objects,
            draft: pathDraft || objectPathDraft ? {
                cameraPoints: pathDraft
                    ? (hover && hoverOnCamera ? [...pathDraft.cameraPoints, hover] : pathDraft.cameraPoints)
                    : undefined,
                targetPoints: pathDraft
                    ? (hover && !hoverOnCamera ? [...pathDraft.targetPoints, hover] : pathDraft.targetPoints)
                    : undefined,
                objectPoints: objectHover,
            } : null,
        });
        const visibleSubjects = pathSubjectIds ? new Set(pathSubjectIds) : null;
        syncPathOverlay(overlay, visibleSubjects ? paths.filter((path) => path.subjectId === 'draft' || visibleSubjects.has(path.subjectId)) : paths);
        const selected = objects.find((item) => item.id === selectedId);
        syncHeightLine(height, selected && selected.kind !== 'crowd' ? selected.position : null, settings.groundHeight ?? 0);
    }, [cameraKeyframes, objectKeyframes, objects, pathDraft, objectPathDraft, selectedId, settings.groundHeight, pathSubjectIds?.join('|') ?? null]);

    useEffect(() => {
        const el = rendererRef.current?.domElement;
        if (!el) return;
        el.style.cursor = pathDraft || objectPathDraft ? 'crosshair' : '';
        return () => { el.style.cursor = ''; };
    }, [pathDraft, objectPathDraft]);

    useEffect(() => {
        const scene = sceneRef.current;
        const world = worldRef.current;
        const transform = transformRef.current;
        if (!scene || !world || !transform) return;
        if (transform.dragging) return;
        scene.background = new THREE.Color(settings.skyColor);
        scene.fog = new THREE.Fog(settings.skyColor, STAGE_FADE_NEAR, STAGE_FADE_FAR);
        world.position.set(...settings.position);
        world.rotation.set(...toRad(settings.rotation));
        world.scale.setScalar(settings.scale);

        // —— 背景（网格 / 全景 / 地面）：仅相关设置变化时重建，物体网格不再整树清空 ——
        const backgroundKey = [
            settings.groundHeight,
            settings.showGround,
            settings.showGrid !== false,
            settings.skyColor,
            settings.opacity,
            settings.panoramaImageUrl ?? '',
            settings.panoramaRadius,
            settings.panoramaRotation,
            panoramaTextureRef.current?.uuid ?? '',
            settings.referenceImageUrl ?? '',
            settings.referenceOpacity ?? 0.5,
            settings.referenceScale ?? 3,
            settings.referenceRotation ?? 0,
            referenceTextureRef.current?.uuid ?? '',
        ].join('|');
        if (backgroundKey !== backgroundKeyRef.current) {
            backgroundKeyRef.current = backgroundKey;
            if (gridRef.current) { disposeMarkedObject(gridRef.current); world.remove(gridRef.current); gridRef.current = null; }
            if (panoramaRef.current) { disposeMarkedObject(panoramaRef.current); world.remove(panoramaRef.current); panoramaRef.current = null; }
            if (groundRef.current) { disposeMarkedObject(groundRef.current); world.remove(groundRef.current); groundRef.current = null; }
            if (referencePlaneRef.current) { disposeMarkedObject(referencePlaneRef.current); world.remove(referencePlaneRef.current); referencePlaneRef.current = null; }
            if (settings.showGrid !== false) {
                const grid = createStageGrid(STAGE_GRID_SIZE, settings.groundHeight);
                gridRef.current = grid;
                world.add(grid);
            }
            if (panoramaTextureRef.current) {
                const panorama = new THREE.Mesh(
                    new THREE.SphereGeometry(settings.panoramaRadius, 48, 24),
                    new THREE.MeshBasicMaterial({ map: panoramaTextureRef.current, side: THREE.BackSide, fog: false }),
                );
                panorama.rotation.y = THREE.MathUtils.degToRad(settings.panoramaRotation);
                panorama.userData.disposeOnRemove = true;
                panorama.userData.preserveTexture = true;
                panoramaRef.current = panorama;
                world.add(panorama);
            }
            if (settings.showGround) {
                const ground = new THREE.Group();
                ground.name = 'director-stage-ground';
                const fill = new THREE.Mesh(
                    new THREE.PlaneGeometry(1, 1),
                    new THREE.MeshBasicMaterial({
                        color: new THREE.Color(settings.skyColor).lerp(new THREE.Color('#ffffff'), 0.07),
                        transparent: settings.opacity < 1,
                        opacity: settings.opacity,
                        depthWrite: false,
                        toneMapped: false,
                    }),
                );
                fill.name = 'director-stage-ground-fill';
                fill.rotation.x = -Math.PI / 2;
                fill.position.y = settings.groundHeight - STAGE_GROUND_SINK;
                fill.scale.set(STAGE_GRID_SIZE, STAGE_GRID_SIZE, 1);
                const shadow = new THREE.Mesh(
                    new THREE.PlaneGeometry(STAGE_GRID_SIZE, STAGE_GRID_SIZE),
                    new THREE.ShadowMaterial({ color: 0x000000, opacity: 0.32, depthWrite: false,
                        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
                );
                shadow.name = 'director-stage-ground-shadow';
                shadow.rotation.x = -Math.PI / 2;
                shadow.position.y = settings.groundHeight;
                shadow.receiveShadow = true;
                ground.add(fill, shadow);
                ground.userData.disposeOnRemove = true;
                groundRef.current = ground;
                world.add(ground);
            }
            if (referenceTextureRef.current && settings.referenceImageUrl) {
                const scale = settings.referenceScale ?? 3;
                const refPlane = new THREE.Mesh(
                    new THREE.PlaneGeometry(scale, scale),
                    new THREE.MeshBasicMaterial({ map: referenceTextureRef.current, transparent: true, opacity: settings.referenceOpacity ?? 0.5, side: THREE.DoubleSide, depthWrite: false }),
                );
                refPlane.rotation.x = THREE.MathUtils.degToRad(settings.referenceRotation ?? 0);
                refPlane.position.set(0, scale / 2, 0);
                refPlane.userData.disposeOnRemove = true;
                refPlane.userData.preserveTexture = true;
                referencePlaneRef.current = refPlane;
                world.add(refPlane);
            }
        }

        if (gridRef.current) gridRef.current.visible = viewMode !== 'camera';

        // —— 物体网格：增量更新（增删/内容变化才重建；纯变换原地同步，不再整树重建）——
        const objectsById = new Map(objects.map((object) => [object.id, object]));

        const removeObjectMesh = (id: string) => {
            const mesh = objectMeshesRef.current.get(id);
            if (!mesh) return;
            if (characterAnimationPlaybackRef.current?.characterId === id) stopCharacterLibraryPlayback(false);
            if (transform.object === mesh) transform.detach();
            // 对象根会按 AE 父子级直接嵌套；重建/删除父级前先把直属子对象移回世界根，
            // 避免 disposeSceneObjectRoot 连同子对象资源一起释放。
            objectMeshesRef.current.forEach((candidate, candidateId) => {
                if (candidateId !== id && candidate.parent === mesh) world.add(candidate);
            });
            stopCharacterLocomotion(mesh.userData.locomotion as CharacterLocomotion | undefined);
            mesh.userData.locomotion = undefined;
            disposeSceneObjectRoot(mesh);
            mesh.parent?.remove(mesh);
            objectMeshesRef.current.delete(id);
            objectSignaturesRef.current.delete(id);
        };

        const buildObjectMesh = (object: SceneObject): THREE.Object3D | null => {
            if (object.kind === 'character') {
                let mesh: THREE.Object3D;
                const custom = object.fbxUrl ? customFbxTemplatesRef.current.get(object.fbxUrl) : undefined;
                if (settings.exportAbstractCharacters) {
                    mesh = createAbstractCharacterMesh(object, settings.showLabels);
                    mesh.userData.ownsGeometries = true;
                    mesh.userData.ownsTextures = true;
                } else if (custom) {
                    mesh = createFbxCharacterMesh(object, custom, settings.showLabels);
                } else if (fbxTemplateRef.current) {
                    mesh = createFbxCharacterMesh(object, fbxTemplateRef.current, settings.showLabels);
                } else {
                    mesh = createCharacterMesh(object, 1, settings.showLabels);
                    mesh.userData.ownsGeometries = true;
                    mesh.userData.ownsTextures = true;
                }
                if (object.fbxUrl) ensureCustomFbx(object.fbxUrl);
                mesh.userData.appliedPresetKey = isLocomotionPose(object.pose)
                    ? `stand:${object.poseRevision ?? 0}`
                    : `${object.pose}:${object.poseRevision ?? 0}`;
                mesh.userData.appliedAdjustKey = JSON.stringify(object.poseAdjust ?? null);
                return mesh;
            }
            if (object.kind === 'geometry') {
                const mesh = createGeometryMesh(object);
                mesh.userData.ownsGeometries = true;
                mesh.userData.ownsTextures = true;
                if (clayModeRef.current) applyClayTones(mesh, object.clayTone ?? clayToneFromColor(object.color));
                return mesh;
            }
            if (object.kind === 'prop') {
                const imported = object.modelUrl ? importedPropTemplatesRef.current.get(object.modelUrl) : undefined;
                const catalog = object.modelId ? propTemplatesRef.current.get(object.modelId) : undefined;
                const template = imported || catalog;
                const mesh = createPropMesh(object, template);
                mesh.userData.ownsGeometries = !template;
                mesh.userData.ownsTextures = !template;
                if (clayModeRef.current) applyClayTones(mesh, object.clayTone ?? 'body');
                if (object.modelUrl) ensureImportedPropTemplate(object.modelUrl);
                else ensurePropTemplate(object.modelId);
                return mesh;
            }
            if (object.kind === 'camera') {
                const mesh = createCameraMesh(object, object.id === selectedId, viewMode === 'top');
                mesh.userData.isDirectorGizmo = true;
                mesh.userData.ownsGeometries = true;
                mesh.userData.ownsTextures = true;
                return mesh;
            }
            if (object.kind === 'light') {
                const mesh = createLightMesh(object);
                mesh.userData.ownsGeometries = true;
                mesh.userData.ownsTextures = true;
                return mesh;
            }
            return null;
        };

        const selectable: THREE.Object3D[] = [];
        const nextIds = new Set<string>();
        objects.forEach((object) => {
            if (object.kind === 'crowd') return;
            nextIds.add(object.id);
            const visible = isObjectVisibleInScene(object, objectsById)
                && isObjectActiveAtFrame(object, playheadFrame, totalFrames)
                && isObjectInIsolateSet(object, isolatedId, objectsById);
            const hideCamera = object.kind === 'camera' && (viewMode === 'camera' || playing);
            if (!visible || hideCamera) {
                const existing = objectMeshesRef.current.get(object.id);
                if (existing) existing.visible = false;
                return;
            }

            const poseTemplate = object.kind === 'character' ? poseFbxTemplatesRef.current[object.pose] : undefined;
            const propTemplate = object.kind === 'prop'
                ? (object.modelUrl
                    ? importedPropTemplatesRef.current.get(object.modelUrl)
                    : object.modelId
                      ? propTemplatesRef.current.get(object.modelId)
                      : undefined)
                : undefined;
            const signature = `${getSceneObjectSignature(
                object,
                selectedId,
                settings.showLabels,
                object.kind === 'prop' ? propTemplate?.uuid : poseTemplate?.uuid,
                object.kind === 'character' && object.fbxUrl
                    ? customFbxTemplatesRef.current.get(object.fbxUrl)?.uuid ?? 'pending'
                    : fbxTemplateRef.current?.uuid ?? null,
                viewMode,
            )}:${settings.exportAbstractCharacters ? 'abs' : 'full'}`;
            const mesh = objectMeshesRef.current.get(object.id);
            const previousSignature = objectSignaturesRef.current.get(object.id);

            if (mesh && previousSignature === signature) {
                // 纯变换 / 选中变化：原地同步，不重建；播放中由 applyFrame 驱动，避免每帧用 store 姿态盖掉采样结果导致闪一下
                if (!playing) {
                    const playback = objectPlaybackRef.current.get(object.id);
                    const controllingThis = object.kind === 'character' && controlCharacterId === object.id;
                    const locoActive = object.kind === 'character' && Boolean(mesh.userData.locomotion) && (
                        controllingThis || Boolean(mesh.userData.playbackGait)
                    );
                    if (object.kind === 'character' && !controllingThis) {
                        const charModel = mesh.userData.characterModel as THREE.Object3D | undefined;
                        const presetKey = `${object.pose}:${object.poseRevision ?? 0}`;
                        const adjustKey = JSON.stringify(object.poseAdjust ?? null);
                        const presetChanged = mesh.userData.appliedPresetKey !== presetKey;
                        const adjustChanged = mesh.userData.appliedAdjustKey !== adjustKey;
                        if (charModel && (presetChanged || adjustChanged)) {
                            mesh.userData.appliedPresetKey = presetKey;
                            mesh.userData.appliedAdjustKey = adjustKey;
                            if (isLocomotionPose(object.pose)) {
                                charModel.userData.poseBlend = undefined;
                                const loco = ensureCharacterLocomotion(mesh);
                                if (loco) {
                                    mesh.userData.playbackGait = object.pose;
                                    if (object.pose === 'squat') holdCrouchPose(loco);
                                    else fadeCharacterGait(loco, object.pose === 'run' ? 'run' : 'walk');
                                }
                            } else {
                                if (mesh.userData.playbackGait || mesh.userData.locomotion) {
                                    stopCharacterLocomotion(mesh.userData.locomotion as CharacterLocomotion | undefined);
                                    mesh.userData.playbackGait = undefined;
                                }
                                beginPoseBlend(charModel, () => {
                                    applyFbxPosePreset(charModel, object);
                                    applyBonePoseOverrides(charModel, object.bonePoses);
                                }, presetChanged ? 0.2 : 0);
                            }
                        } else if (charModel && !charModel.userData.poseBlend && !locoActive) {
                            applyBonePoseOverrides(charModel, object.bonePoses);
                        }
                        if (mesh.userData.appliedColor !== object.color) {
                            applyTintInPlace(mesh, object.color);
                        }
                    } else if (object.kind === 'character' && mesh.userData.appliedColor !== object.color) {
                        applyTintInPlace(mesh, object.color);
                    }
                    if (!locoActive && !controllingThis) {
                        if (playback) {
                            mesh.position.set(...playback.position);
                            mesh.rotation.set(...toRad(playback.rotation));
                            mesh.scale.set(...playback.scale);
                            applyOpacityInPlace(mesh, playback.opacity);
                        } else {
                            syncObjectTransform(mesh, object);
                            applyOpacityInPlace(mesh, object.opacity ?? 1);
                        }
                    }
                } else {
                    const playback = objectPlaybackRef.current.get(object.id);
                    if (playback) {
                        mesh.position.set(...playback.position);
                        mesh.rotation.set(...toRad(playback.rotation));
                        mesh.scale.set(...playback.scale);
                        applyOpacityInPlace(mesh, playback.opacity);
                    }
                    if (object.kind === 'character' && mesh.userData.appliedColor !== object.color) {
                        applyTintInPlace(mesh, object.color);
                    }
                }
                if (object.kind === 'light') {
                    syncLightParams(mesh, object);
                    mesh.traverse((child) => {
                        if (child.userData.isLightHelper) child.visible = !playing && viewMode !== 'camera';
                    });
                }
                selectable.push(mesh);
                return;
            }

            if (mesh) removeObjectMesh(object.id);
            const created = buildObjectMesh(object);
            if (!created) {
                objectSignaturesRef.current.delete(object.id);
                return;
            }
            created.add(createTopViewPickTarget(object.id));
            created.userData.isDirectorObjectRoot = true;
            applyOpacityInPlace(created, object.opacity ?? 1);
            objectMeshesRef.current.set(object.id, created);
            objectSignaturesRef.current.set(object.id, signature);
            if ('color' in created.userData || 'color' in object) {
                created.userData.appliedColor = (object as { color?: string }).color;
            }
            world.add(created);
            if (object.kind === 'light' && (playing || viewMode === 'camera')) {
                created.traverse((child) => {
                    if (child.userData.isLightHelper) child.visible = false;
                });
            }
            if (object.kind === 'character' && object.id === controlCharacterId && characterAnimationId) {
                const animationSource = animationSourceRef.current.get(characterAnimationId);
                if (animationSource) startCharacterLibraryPlayback(object.id, characterAnimationId, animationSource);
            }
            selectable.push(created);
        });

        objectMeshesRef.current.forEach((mesh, id) => {
            const object = objectsById.get(id);
            if (!object) return;
            const hideCam = object.kind === 'camera' && viewMode === 'camera';
            mesh.visible = !hideCam
                && isObjectVisibleInScene(object, objectsById)
                && isObjectActiveAtFrame(object, playheadFrame, totalFrames)
                && isObjectInIsolateSet(object, isolatedId, objectsById);
        });

        // 清理已从场景删除的对象网格
        for (const id of [...objectMeshesRef.current.keys()]) {
            if (!nextIds.has(id)) removeObjectMesh(id);
        }

        // 第二遍统一建立父链，避免对象数组顺序影响链接结果。add() 保留存储的局部变换，
        // 因而父级的位移/旋转/缩放会自然传递给全部后代。
        objects.forEach((object) => {
            if (object.kind === 'crowd') return;
            const mesh = objectMeshesRef.current.get(object.id);
            if (!mesh) return;
            const parentMesh = object.parentId ? objectMeshesRef.current.get(object.parentId) : null;
            const intendedParent = parentMesh && parentMesh !== mesh ? parentMesh : world;
            if (mesh.parent !== intendedParent) intendedParent.add(mesh);
        });
        world.updateMatrixWorld(true);

        selectableRef.current = selectable.filter((mesh) => mesh.visible);
        world.userData.characterLabels = collectCharacterLabels(world);
        objectMeshesRef.current.forEach((mesh, id) => {
            const object = objectsById.get(id);
            if (object) applyPlanViewVisuals(mesh, object, viewMode === 'top');
        });

        // 站立模型就绪且场景已用真实模型重建后，通知外层收起「加载中」遮罩
        if (!standingReadyReportedRef.current) {
            const hasRealModel = objects.some(
                (object) => object.kind === 'character' && (Boolean(poseFbxTemplatesRef.current[object.pose]) || Boolean(fbxTemplateRef.current)),
            );
            if (hasRealModel) {
                standingReadyReportedRef.current = true;
                onStandingReady?.();
            }
        }

        const selected = selectable.find((object) => object.userData.objectId === selectedId);
        const selectedData = objects.find((object) => object.id === selectedId);
        const selectedVisible = selectedData ? isObjectVisibleInScene(selectedData, objectsById) : false;
        const canUseScaleGizmo =
            selectedData?.kind === 'character' || selectedData?.kind === 'geometry' || selectedData?.kind === 'prop';

        // IK 手脚控制点定位（仅 pose 工具 + 选中角色；操控时隐藏编辑 UI）
        const ikPosing = tool === 'pose' && selectedData?.kind === 'character' && !!selectedId && !controlCharacterId;
        ikCharacterIdRef.current = ikPosing ? selectedId : null;
        const ikHandles = ikHandlesRef.current;
        if (ikHandles) {
            if (ikPosing && selectedData?.kind === 'character') {
                const charMesh = objectMeshesRef.current.get(selectedId!);
                const model = charMesh?.userData.characterModel as THREE.Object3D | undefined;
                if (model) {
                    const bones = collectBonesByName(model);
                    ikHandles.children.forEach((c) => {
                        const ikId = c.userData.ikHandle as string | undefined;
                        const boneId = c.userData.ikBone as string | undefined;
                        if (ikId) {
                            const effector = findBone(bones, IK_CHAINS[ikId as 'handL' | 'handR' | 'footL' | 'footR'].effector);
                            c.visible = !!effector;
                            if (effector) c.position.copy(effector.getWorldPosition(new THREE.Vector3()));
                        } else if (boneId) {
                            const def = BONE_HANDLES.find((d) => d.id === boneId);
                            const poseBone = def?.displayBone ? findBone(bones, def.displayBone) : undefined;
                            const bone = poseBone ?? def?.bones.map((n) => findBone(bones, n)).find((b): b is THREE.Bone => !!b);
                            c.visible = !!bone;
                            if (bone) c.position.copy(bone.getWorldPosition(new THREE.Vector3()));
                        }
                    });
                }
            } else {
                ikHandles.children.forEach((c) => { c.visible = false; });
            }
            ikHandles.visible = ikPosing;
        }
        if (selected && selectedVisible && !playing && !selectedData?.locked && tool !== 'pose' && selectedData && !controlCharacterId) {
            if (transform.object !== selected) transform.attach(selected);
            const isCamera = selectedData?.kind === 'camera';
            universalGizmoRef.current?.setScaleEnabled(canUseScaleGizmo);
            // 只在工具切换时改手柄组，避免拖动中每次重渲染把正在拖的轴清掉。
            const gizmoMode = tool === 'move' ? 'translate' : tool === 'rotate' ? 'rotate' : tool === 'scale' && canUseScaleGizmo ? 'scale' : 'all';
            if (gizmoModeRef.current !== gizmoMode && !transform.dragging) {
                gizmoModeRef.current = gizmoMode;
                universalGizmoRef.current?.setMode(gizmoMode);
            }
            universalGizmoRef.current?.setSpace(transformSpace);
            transform.setTranslationSnap(settings.gridSnap ? 0.5 : null);
            transform.setRotationSnap(settings.gridSnap && !isCamera ? THREE.MathUtils.degToRad(15) : null);
            transform.setScaleSnap(settings.gridSnap ? 0.05 : null);
            // 仅导演视角显示/可拖坐标轴；机位视角保留附着以便切回时立刻恢复
            const showAxes = viewMode === 'director';
            transform.enabled = showAxes;
            transform.getHelper().visible = showAxes;
            const gizmo = (transform as TransformControls & { _gizmo?: THREE.Object3D })._gizmo;
            if (gizmo) gizmo.visible = true;
        } else if (transform.object || playing) {
            transform.detach();
            transform.getHelper().visible = false;
        }

        const selectedMesh = selected ?? null;
        if (selectedOutlineRootRef.current !== selectedMesh) {
            detachMeshOutline(selectedOutlineRootRef.current);
            selectedOutlineRootRef.current = selectedMesh;
            // 选中只用坐标轴，不再挂橙色描边
        }
        if (hoverOutlineRootRef.current) {
            detachMeshOutline(hoverOutlineRootRef.current);
            hoverOutlineRootRef.current = null;
            hoverIdRef.current = null;
        }
    }, [objects, selectedId, settings, tool, viewMode, modelRevision, sceneLayoutRevision, playing, playheadFrame, totalFrames, timelineCameraId, isolatedId, transformSpace, controlCharacterId, characterAnimationId]);

    const getPlanSnapshot = useCallback((): PlanViewSnapshot => {
        const camera = topCameraRef.current;
        const renderer = rendererRef.current;
        if (!camera || !renderer) return { zoom: 1, markers: [] };
        const rect = renderer.domElement.getBoundingClientRect();
        return {
            zoom: camera.zoom,
            markers: collectPlanViewMarkers(
                objectsRef.current,
                objectMeshesRef.current,
                camera,
                rect.width,
                rect.height,
                selectedIdRef.current,
            ),
        };
    }, []);

    const screenToPlanGround = useCallback((clientX: number, clientY: number) => {
        const camera = topCameraRef.current;
        const renderer = rendererRef.current;
        if (!camera || !renderer) return null;
        const rect = renderer.domElement.getBoundingClientRect();
        const pointer = new THREE.Vector2(
            ((clientX - rect.left) / rect.width) * 2 - 1,
            -((clientY - rect.top) / rect.height) * 2 + 1,
        );
        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera(pointer, camera);
        const hit = new THREE.Vector3();
        const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
        if (!raycaster.ray.intersectPlane(plane, hit)) return null;
        return { x: hit.x, z: hit.z };
    }, []);

    const planMoveStartRef = useRef<{
        id: string;
        position: Vec3;
        lookAt: Vec3;
        ground: { x: number; z: number };
    } | null>(null);

    const handlePlanCameraMove = useCallback((id: string, ground: { x: number; z: number }, transient: boolean) => {
        const camera = objectsRef.current.find((item): item is CameraObject => item.kind === 'camera' && item.id === id);
        if (!camera) return;
        if (!planMoveStartRef.current || planMoveStartRef.current.id !== id) {
            planMoveStartRef.current = {
                id,
                position: [...camera.position] as Vec3,
                lookAt: [...camera.lookAt] as Vec3,
                ground,
            };
        }
        const start = planMoveStartRef.current;
        const nextX = Number((start.position[0] + ground.x - start.ground.x).toFixed(2));
        const nextZ = Number((start.position[2] + ground.z - start.ground.z).toFixed(2));
        onObjectTransform(id, {
            position: [nextX, start.position[1], nextZ],
            lookAt: [
                Number((start.lookAt[0] + nextX - start.position[0]).toFixed(2)),
                start.lookAt[1],
                Number((start.lookAt[2] + nextZ - start.position[2]).toFixed(2)),
            ],
        }, transient);
        if (!transient) planMoveStartRef.current = null;
    }, [onObjectTransform]);

    const handlePlanCameraLook = useCallback((id: string, ground: { x: number; z: number }, transient: boolean) => {
        const camera = objectsRef.current.find((item): item is CameraObject => item.kind === 'camera' && item.id === id);
        if (!camera) return;
        const dx = ground.x - camera.position[0];
        const dz = ground.z - camera.position[2];
        if (dx * dx + dz * dz < 0.0025) return;
        const distance = Math.max(
            0.5,
            Math.hypot(camera.lookAt[0] - camera.position[0], camera.lookAt[2] - camera.position[2]),
        );
        const length = Math.hypot(dx, dz);
        onObjectTransform(id, {
            lookAt: [
                Number((camera.position[0] + (dx / length) * distance).toFixed(2)),
                camera.lookAt[1],
                Number((camera.position[2] + (dz / length) * distance).toFixed(2)),
            ],
            rotation: [0, 0, 0],
        }, transient);
    }, [onObjectTransform]);

    const handlePlanCameraFov = useCallback((id: string, fov: number, transient: boolean) => {
        onObjectTransform(id, { fov: Number(fov.toFixed(1)) }, transient);
    }, [onObjectTransform]);

    const rotatePlanView = useCallback((direction: 1 | -1) => {
        topViewYawRef.current += direction * 0.035;
    }, []);

    const zoomPlanView = useCallback((direction: 1 | -1) => {
        const camera = topCameraRef.current;
        const orbit = topOrbitRef.current;
        if (!camera || !orbit) return;
        camera.zoom = THREE.MathUtils.clamp(camera.zoom * (direction > 0 ? 1.12 : 1 / 1.12), 0.35, 8);
        camera.updateProjectionMatrix();
        orbit.update();
    }, []);

    const resetPlanView = useCallback(() => {
        const camera = topCameraRef.current;
        const orbit = topOrbitRef.current;
        if (!camera || !orbit) return;
        topViewYawRef.current = 0;
        camera.up.set(0, 0, -1);
        camera.position.set(0, camera.position.y, 0);
        camera.zoom = 1;
        camera.updateProjectionMatrix();
        orbit.target.set(0, 0, 0);
        orbit.update();
    }, []);

    return (
        <div className={`relative h-full min-h-0 flex-1 overflow-hidden ${viewMode === 'top' ? 'bg-[#030507]' : 'bg-[#050508]'}`}>
            <div ref={mountRef} className="h-full w-full" />
            <canvas
                ref={overlayCanvasRef}
                className="pointer-events-none absolute inset-0 z-10 h-full w-full"
                aria-hidden
            />
            <PlanViewOverlay
                enabled={viewMode === 'top'}
                getSnapshot={getPlanSnapshot}
                screenToGround={screenToPlanGround}
                onSelect={onSelect}
                onCameraMove={handlePlanCameraMove}
                onCameraLook={handlePlanCameraLook}
                onCameraFov={handlePlanCameraFov}
            />
        </div>
    );
});

Viewport3D.displayName = 'Viewport3D';

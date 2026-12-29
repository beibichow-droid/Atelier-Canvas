import * as THREE from 'three';
import { TransformControls, TransformControlsGizmo } from 'three/examples/jsm/controls/TransformControls.js';

type TransformMode = 'translate' | 'rotate' | 'scale';
type TransformSpace = 'world' | 'local';
type Axis = 'X' | 'Y' | 'Z';
type TransformAxis = Axis | 'XYZ' | 'E' | 'XY' | 'YZ' | 'XZ' | 'XYZE';

type GizmoRoot = TransformControlsGizmo & {
    gizmo: Record<TransformMode, THREE.Object3D>;
    picker: Record<TransformMode, THREE.Object3D>;
    helper: Record<TransformMode, THREE.Object3D>;
    mode: TransformMode;
    space: TransformSpace;
    axis: string | null;
    worldQuaternion: THREE.Quaternion;
};

type TransformControlsInternal = TransformControls & {
    _gizmo: GizmoRoot;
    camera: THREE.Camera;
    object?: THREE.Object3D;
    dragging: boolean;
    mode: TransformMode;
    axis: string | null;
    space: TransformSpace;
    translationSnap: number | null;
    rotationSnap: number | null;
    scaleSnap: number | null;
    domElement: HTMLElement;
};

export interface UniversalGizmoHandle {
    setMode: (mode: TransformMode | 'all') => void;
    setScaleEnabled: (enabled: boolean) => void;
    setRotateSpace: (space: TransformSpace) => void;
    setSpace: (space: TransformSpace) => void;
}

type HandleKind = 'translate-axis' | 'translate-plane' | 'translate-xyz' | 'rotate-axis' | 'scale-axis';

type HitTarget =
    | { kind: 'polyline'; points: THREE.Vector3[]; radiusPx: number }
    | { kind: 'point'; points: THREE.Vector3[]; radiusPx: number }
    | { kind: 'polygon'; points: THREE.Vector3[]; paddingPx: number };

type HandleEntry = {
    kind: HandleKind;
    mode: TransformMode;
    name: TransformAxis;
    axis?: Axis;
    axes?: [Axis, Axis];
    group: THREE.Object3D;
    picker: THREE.Object3D;
    materials: THREE.MeshBasicMaterial[];
    baseColor: THREE.Color;
    baseOpacity: number;
    hitTarget: HitTarget;
};

type DragState = {
    handle: HandleEntry;
    plane: THREE.Plane;
    axisWorld: THREE.Vector3 | null;
    planeAxesWorld: [THREE.Vector3, THREE.Vector3] | null;
    pivotPosition: THREE.Vector3;
    pivotBasis: THREE.Matrix4;
    startIntersection: THREE.Vector3;
    startProjection: number;
    startTargetWorldMatrix: THREE.Matrix4;
    previousRotationVector: THREE.Vector3 | null;
    accumulatedAngle: number;
};

/** RGB 轴颜色 */
const AXIS_COLORS = { X: 0xff3b30, Y: 0x22d32f, Z: 0x2f6dff } as const;
const HOVER_COLOR = 0xf0c087;
const ORIGIN_COLOR = 0xf4f0e6;
const GIZMO_SIZE = 0.62;
const SHAFT_LENGTH = 0.46;
const SHAFT_RADIUS = 0.011;
const CONE_HEIGHT = 0.11;
const CONE_RADIUS = 0.035;
const PLANE_OFFSET = 0.2;
const PLANE_SIZE = 0.15;
const ROTATE_ARC_RADIUS = 0.66;
const ROTATE_TUBE = 0.008;
const ROTATE_GAP = THREE.MathUtils.degToRad(12);
const ROTATE_ARC = Math.PI / 2 - ROTATE_GAP;
const ROTATE_START = ROTATE_GAP / 2;
const SCALE_DOT_RADIUS = 0.84;
const SCALE_DOT_SIZE = 0.038;
const AXIS_HIDE = 0.99;
const PLANE_HIDE = 0.2;
const ROTATE_HIDE = 0.2;
const OCTANT_DEADZONE = 0.05;
const MIN_SCALE = 0.05;
const TRANSLATE_HIT_PX = 10.5;
const ROTATE_HIT_PX = 8;
const SCALE_HIT_PX = 11;
const PLANE_PAD_PX = 4;
const ARC_HIT_STEPS = 24;
const EPS = 1e-6;

const UP = new THREE.Vector3(0, 1, 0);
const AXIS_DIR = {
    X: new THREE.Vector3(1, 0, 0),
    Y: new THREE.Vector3(0, 1, 0),
    Z: new THREE.Vector3(0, 0, 1),
} as const;
const ROTATE_PERP: Record<Axis, [Axis, Axis]> = {
    X: ['Y', 'Z'],
    Y: ['Z', 'X'],
    Z: ['X', 'Y'],
};
const IDENTITY_QUATERNION = new THREE.Quaternion();
const _invWorld = new THREE.Matrix4();
const _localBox = new THREE.Box3();
const _meshBox = new THREE.Box3();
const _centerLocal = new THREE.Vector3();
const _pivot = new THREE.Vector3();
const _eyeLocal = new THREE.Vector3();
const _spaceQuat = new THREE.Quaternion();
const _invSpace = new THREE.Quaternion();
const _handleScale = new THREE.Vector3();
const _worldPoint = new THREE.Vector3();
const _ndc = new THREE.Vector2();
const _pointerPx = new THREE.Vector2();
const _delta = new THREE.Vector3();
const _delta2 = new THREE.Vector3();
const _axisWorld = new THREE.Vector3();
const _planeA = new THREE.Vector3();
const _planeB = new THREE.Vector3();
const _hit = new THREE.Vector3();
const _rotVec = new THREE.Vector3();
const _cross = new THREE.Vector3();
const _matrix = new THREE.Matrix4();
const _deltaMatrix = new THREE.Matrix4();
const _localMatrix = new THREE.Matrix4();
const _scaleVec = new THREE.Vector3(1, 1, 1);
const ROTATE_BASIS: Record<Axis, THREE.Quaternion> = {
    X: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(AXIS_DIR.Y, AXIS_DIR.Z, AXIS_DIR.X)),
    Y: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(AXIS_DIR.Z, AXIS_DIR.X, AXIS_DIR.Y)),
    Z: new THREE.Quaternion(),
};

const makeGizmoMaterial = (color: number, opacity = 0.94) => new THREE.MeshBasicMaterial({
    color,
    depthTest: false,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    transparent: true,
    opacity,
    side: THREE.DoubleSide,
});

const makePickerMaterial = () => new THREE.MeshBasicMaterial({
    color: 0xffffff,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    opacity: 0,
    fog: false,
    toneMapped: false,
    side: THREE.DoubleSide,
});

const clearGroup = (parent: THREE.Object3D) => {
    for (const child of [...parent.children]) parent.remove(child);
};

const markPickable = (object: THREE.Object3D, pickable: boolean) => {
    object.userData.gizmoPickable = pickable;
    object.traverse((child) => {
        child.userData.gizmoPickable = pickable;
    });
};

const alignMeshToAxis = (mesh: THREE.Mesh, axis: Axis, distance: number) => {
    mesh.quaternion.setFromUnitVectors(UP, AXIS_DIR[axis]);
    mesh.position.copy(AXIS_DIR[axis]).multiplyScalar(distance);
};

const polylineHit = (axis: Axis, length: number, radiusPx: number): HitTarget => ({
    kind: 'polyline',
    points: [new THREE.Vector3(), AXIS_DIR[axis].clone().multiplyScalar(length)],
    radiusPx,
});

const arcHit = (): HitTarget => ({
    kind: 'polyline',
    points: Array.from({ length: ARC_HIT_STEPS + 1 }, (_, index) => {
        const angle = ROTATE_START + ROTATE_ARC * (index / ARC_HIT_STEPS);
        return new THREE.Vector3(Math.cos(angle) * ROTATE_ARC_RADIUS, Math.sin(angle) * ROTATE_ARC_RADIUS, 0);
    }),
    radiusPx: ROTATE_HIT_PX,
});

const planeHit = (axisA: Axis, axisB: Axis): HitTarget => {
    const origin = AXIS_DIR[axisA].clone().multiplyScalar(PLANE_OFFSET).addScaledVector(AXIS_DIR[axisB], PLANE_OFFSET);
    const half = PLANE_SIZE / 2;
    return {
        kind: 'polygon',
        paddingPx: PLANE_PAD_PX,
        points: [
            origin.clone().addScaledVector(AXIS_DIR[axisA], -half).addScaledVector(AXIS_DIR[axisB], -half),
            origin.clone().addScaledVector(AXIS_DIR[axisA], half).addScaledVector(AXIS_DIR[axisB], -half),
            origin.clone().addScaledVector(AXIS_DIR[axisA], half).addScaledVector(AXIS_DIR[axisB], half),
            origin.clone().addScaledVector(AXIS_DIR[axisA], -half).addScaledVector(AXIS_DIR[axisB], half),
        ],
    };
};

const restyleGizmos = (gizmo: GizmoRoot): HandleEntry[] => {
    clearGroup(gizmo.gizmo.translate);
    clearGroup(gizmo.picker.translate);
    clearGroup(gizmo.gizmo.rotate);
    clearGroup(gizmo.picker.rotate);
    clearGroup(gizmo.gizmo.scale);
    clearGroup(gizmo.picker.scale);
    const handles: HandleEntry[] = [];
    const pickerMaterial = makePickerMaterial();

    (['X', 'Y', 'Z'] as const).forEach((axis) => {
        const material = makeGizmoMaterial(AXIS_COLORS[axis], 0.94);
        const group = new THREE.Group();
        group.name = axis;
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(SHAFT_RADIUS, SHAFT_RADIUS, SHAFT_LENGTH, 8), material);
        alignMeshToAxis(shaft, axis, SHAFT_LENGTH / 2);
        shaft.renderOrder = 740;
        const cone = new THREE.Mesh(new THREE.ConeGeometry(CONE_RADIUS, CONE_HEIGHT, 12), material);
        alignMeshToAxis(cone, axis, SHAFT_LENGTH + CONE_HEIGHT / 2);
        cone.renderOrder = 740;
        group.add(shaft, cone);
        gizmo.gizmo.translate.add(group);

        const picker = new THREE.Group();
        picker.name = axis;
        const pickerMesh = new THREE.Mesh(
            new THREE.CylinderGeometry(0.07, 0.07, SHAFT_LENGTH + CONE_HEIGHT, 8),
            pickerMaterial.clone(),
        );
        alignMeshToAxis(pickerMesh, axis, (SHAFT_LENGTH + CONE_HEIGHT) / 2);
        picker.add(pickerMesh);
        gizmo.picker.translate.add(picker);

        handles.push({
            kind: 'translate-axis',
            mode: 'translate',
            name: axis,
            axis,
            group,
            picker,
            materials: [material],
            baseColor: material.color.clone(),
            baseOpacity: material.opacity,
            hitTarget: polylineHit(axis, SHAFT_LENGTH + CONE_HEIGHT, TRANSLATE_HIT_PX),
        });
    });

    const planes: Array<{ name: 'XY' | 'YZ' | 'XZ'; axisA: Axis; axisB: Axis }> = [
        { name: 'XY', axisA: 'X', axisB: 'Y' },
        { name: 'YZ', axisA: 'Y', axisB: 'Z' },
        { name: 'XZ', axisA: 'Z', axisB: 'X' },
    ];
    for (const { name, axisA, axisB } of planes) {
        const color = new THREE.Color(AXIS_COLORS[axisA]).lerp(new THREE.Color(AXIS_COLORS[axisB]), 0.5);
        const material = makeGizmoMaterial(color.getHex(), 0.32);
        const matrix = new THREE.Matrix4().makeBasis(
            AXIS_DIR[axisA],
            AXIS_DIR[axisB],
            new THREE.Vector3().crossVectors(AXIS_DIR[axisA], AXIS_DIR[axisB]),
        );
        matrix.setPosition(AXIS_DIR[axisA].clone().multiplyScalar(PLANE_OFFSET).addScaledVector(AXIS_DIR[axisB], PLANE_OFFSET));

        const group = new THREE.Group();
        group.name = name;
        const plane = new THREE.Mesh(new THREE.PlaneGeometry(PLANE_SIZE, PLANE_SIZE), material);
        plane.matrixAutoUpdate = false;
        plane.matrix.copy(matrix);
        plane.renderOrder = 740;
        group.add(plane);
        gizmo.gizmo.translate.add(group);

        const picker = new THREE.Group();
        picker.name = name;
        const pickerMesh = new THREE.Mesh(new THREE.PlaneGeometry(PLANE_SIZE + 0.08, PLANE_SIZE + 0.08), pickerMaterial.clone());
        pickerMesh.matrixAutoUpdate = false;
        pickerMesh.matrix.copy(matrix);
        picker.add(pickerMesh);
        gizmo.picker.translate.add(picker);

        handles.push({
            kind: 'translate-plane',
            mode: 'translate',
            name,
            axes: [axisA, axisB],
            group,
            picker,
            materials: [material],
            baseColor: material.color.clone(),
            baseOpacity: material.opacity,
            hitTarget: planeHit(axisA, axisB),
        });
    }

    const cubeMaterial = makeGizmoMaterial(ORIGIN_COLOR, 0.96);
    const cubeGroup = new THREE.Group();
    cubeGroup.name = 'XYZ';
    const cube = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.07), cubeMaterial);
    cube.renderOrder = 741;
    cubeGroup.add(cube);
    gizmo.gizmo.translate.add(cubeGroup);
    const cubePicker = new THREE.Group();
    cubePicker.name = 'XYZ';
    cubePicker.add(new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), pickerMaterial.clone()));
    gizmo.picker.translate.add(cubePicker);
    handles.push({
        kind: 'translate-xyz',
        mode: 'translate',
        name: 'XYZ',
        group: cubeGroup,
        picker: cubePicker,
        materials: [cubeMaterial],
        baseColor: cubeMaterial.color.clone(),
        baseOpacity: cubeMaterial.opacity,
        hitTarget: { kind: 'point', points: [new THREE.Vector3()], radiusPx: 12 },
    });

    (['X', 'Y', 'Z'] as const).forEach((axis) => {
        const material = makeGizmoMaterial(AXIS_COLORS[axis], 0.82);
        const group = new THREE.Group();
        group.name = axis;
        const mesh = new THREE.Mesh(new THREE.TorusGeometry(ROTATE_ARC_RADIUS, ROTATE_TUBE, 8, 48, ROTATE_ARC), material);
        mesh.rotation.z = ROTATE_START;
        mesh.renderOrder = 740;
        group.add(mesh);
        gizmo.gizmo.rotate.add(group);

        const picker = new THREE.Group();
        picker.name = axis;
        const pickerMesh = new THREE.Mesh(new THREE.TorusGeometry(ROTATE_ARC_RADIUS, 0.07, 6, 24, ROTATE_ARC), pickerMaterial.clone());
        pickerMesh.rotation.z = ROTATE_START;
        picker.add(pickerMesh);
        gizmo.picker.rotate.add(picker);

        handles.push({
            kind: 'rotate-axis',
            mode: 'rotate',
            name: axis,
            axis,
            group,
            picker,
            materials: [material],
            baseColor: material.color.clone(),
            baseOpacity: material.opacity,
            hitTarget: arcHit(),
        });
    });

    (['X', 'Y', 'Z'] as const).forEach((axis) => {
        const material = makeGizmoMaterial(AXIS_COLORS[axis], 0.92);
        const group = new THREE.Group();
        group.name = axis;
        const dot = new THREE.Mesh(new THREE.SphereGeometry(SCALE_DOT_SIZE, 16, 12), material);
        dot.position.copy(AXIS_DIR[axis]).multiplyScalar(SCALE_DOT_RADIUS);
        dot.renderOrder = 740;
        group.add(dot);
        gizmo.gizmo.scale.add(group);

        const picker = new THREE.Group();
        picker.name = axis;
        const pickerMesh = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), pickerMaterial.clone());
        pickerMesh.position.copy(AXIS_DIR[axis]).multiplyScalar(SCALE_DOT_RADIUS);
        picker.add(pickerMesh);
        gizmo.picker.scale.add(picker);

        handles.push({
            kind: 'scale-axis',
            mode: 'scale',
            name: axis,
            axis,
            group,
            picker,
            materials: [material],
            baseColor: material.color.clone(),
            baseOpacity: material.opacity,
            hitTarget: {
                kind: 'point',
                points: [AXIS_DIR[axis].clone().multiplyScalar(SCALE_DOT_RADIUS)],
                radiusPx: SCALE_HIT_PX,
            },
        });
    });

    return handles;
};

const isBoundsHelper = (child: THREE.Object3D) => {
    const mesh = child as THREE.Mesh & {
        isLine?: boolean;
        isLineSegments?: boolean;
        isLine2?: boolean;
        isLineSegments2?: boolean;
    };
    return Boolean(
        child.userData.captureExcluded
        || child.userData.isHelper
        || child.userData.isOutline
        || child.userData.isCharacterLabel
        || mesh.isLine
        || mesh.isLineSegments
        || mesh.isLine2
        || mesh.isLineSegments2,
    );
};

const computeLocalCenter = (object: THREE.Object3D, target: THREE.Vector3) => {
    if (object.userData.gizmoPivotAtOrigin) return target.set(0, 0, 0);
    object.updateWorldMatrix(true, true);
    _invWorld.copy(object.matrixWorld).invert();
    _localBox.makeEmpty();
    let pivotRoot: THREE.Object3D = object;
    object.traverse((child) => {
        if (child.userData.gizmoPivotRoot) pivotRoot = child;
    });
    pivotRoot.traverse((child) => {
        if (!child.visible || !(child instanceof THREE.Mesh) || !child.geometry) return;
        if (isBoundsHelper(child)) return;
        const geometry = child.geometry;
        if (!geometry.boundingBox) geometry.computeBoundingBox();
        if (!geometry.boundingBox) return;
        const bounds = object.userData.gizmoPivotAtFoot && child instanceof THREE.SkinnedMesh && child.boundingBox ? child.boundingBox : geometry.boundingBox;
        _meshBox.copy(bounds).applyMatrix4(child.matrixWorld).applyMatrix4(_invWorld);
        _localBox.union(_meshBox);
    });
    if (_localBox.isEmpty()) return target.set(0, 0, 0);
    _localBox.getCenter(target);
    if (object.userData.gizmoPivotAtFoot) target.y = _localBox.min.y;
    return target;
};

const gizmoWorldScale = (camera: THREE.Camera, pivot: THREE.Vector3, size: number) => {
    if ((camera as THREE.OrthographicCamera).isOrthographicCamera) {
        const ortho = camera as THREE.OrthographicCamera;
        return ((ortho.top - ortho.bottom) / ortho.zoom) * size / 4;
    }
    const perspective = camera as THREE.PerspectiveCamera;
    const distance = pivot.distanceTo(new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld));
    return distance * Math.min(1.9 * Math.tan(Math.PI * perspective.fov / 360) / perspective.zoom, 7) * size / 4;
};

const nextOctant = (eye: number, current: number, initialized: boolean) => {
    if (!initialized) return eye < 0 ? -1 : 1;
    if (eye > OCTANT_DEADZONE) return 1;
    if (eye < -OCTANT_DEADZONE) return -1;
    return current;
};

const handleVisible = (handle: HandleEntry, eye: THREE.Vector3) => {
    if (handle.kind === 'translate-axis' || handle.kind === 'scale-axis') {
        return Math.abs(eye[handle.axis === 'X' ? 'x' : handle.axis === 'Y' ? 'y' : 'z']) <= AXIS_HIDE;
    }
    if (handle.kind === 'translate-plane' && handle.axes) {
        const normal = handle.axes[0] !== 'X' && handle.axes[1] !== 'X'
            ? 'x'
            : handle.axes[0] !== 'Y' && handle.axes[1] !== 'Y' ? 'y' : 'z';
        return Math.abs(eye[normal]) >= PLANE_HIDE;
    }
    if (handle.kind === 'rotate-axis' && handle.axis) {
        return Math.abs(eye[handle.axis === 'X' ? 'x' : handle.axis === 'Y' ? 'y' : 'z']) >= ROTATE_HIDE;
    }
    return true;
};

const applyOctantScale = (handle: HandleEntry, octant: { x: number; y: number; z: number }, factor: number) => {
    _handleScale.set(factor, factor, factor);
    if ((handle.kind === 'translate-axis' || handle.kind === 'scale-axis') && handle.axis) {
        _handleScale[handle.axis === 'X' ? 'x' : handle.axis === 'Y' ? 'y' : 'z'] = factor * (
            handle.axis === 'X' ? octant.x : handle.axis === 'Y' ? octant.y : octant.z
        );
    } else if (handle.kind === 'translate-plane' && handle.axes) {
        for (const axis of handle.axes) {
            _handleScale[axis === 'X' ? 'x' : axis === 'Y' ? 'y' : 'z'] = factor * (
                axis === 'X' ? octant.x : axis === 'Y' ? octant.y : octant.z
            );
        }
    } else if (handle.kind === 'rotate-axis' && handle.axis) {
        const [first, second] = ROTATE_PERP[handle.axis];
        _handleScale.x = factor * (first === 'X' ? octant.x : first === 'Y' ? octant.y : octant.z);
        _handleScale.y = factor * (second === 'X' ? octant.x : second === 'Y' ? octant.y : octant.z);
    }
    handle.group.scale.copy(_handleScale);
    handle.picker.scale.copy(_handleScale);
};

const distanceToSegmentSq = (point: THREE.Vector2, start: THREE.Vector2, end: THREE.Vector2) => {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSq = dx * dx + dy * dy;
    if (lengthSq <= EPS) return point.distanceToSquared(start);
    const t = THREE.MathUtils.clamp(((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSq, 0, 1);
    const x = point.x - (start.x + dx * t);
    const y = point.y - (start.y + dy * t);
    return x * x + y * y;
};

const pointInPolygon = (point: THREE.Vector2, points: THREE.Vector2[]) => {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const a = points[i];
        const b = points[j];
        if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) {
            inside = !inside;
        }
    }
    return inside;
};

const projectHandlePoint = (
    point: THREE.Vector3,
    group: THREE.Object3D,
    camera: THREE.Camera,
    rect: DOMRect,
    target: THREE.Vector2,
) => {
    _worldPoint.copy(point).applyMatrix4(group.matrixWorld).project(camera);
    if (!Number.isFinite(_worldPoint.x) || !Number.isFinite(_worldPoint.y) || _worldPoint.z < -1 || _worldPoint.z > 1) {
        return false;
    }
    target.set(rect.left + (_worldPoint.x + 1) / 2 * rect.width, rect.top + (1 - _worldPoint.y) / 2 * rect.height);
    return true;
};

const screenHitScore = (
    handle: HandleEntry,
    pointer: THREE.Vector2,
    camera: THREE.Camera,
    rect: DOMRect,
    projected: THREE.Vector2[],
) => {
    const { hitTarget } = handle;
    for (let i = 0; i < hitTarget.points.length; i += 1) {
        const screen = projected[i] ?? new THREE.Vector2();
        projected[i] = screen;
        if (!projectHandlePoint(hitTarget.points[i], handle.group, camera, rect, screen)) {
            return Number.POSITIVE_INFINITY;
        }
    }
    if (hitTarget.kind === 'point') {
        const distance = pointer.distanceTo(projected[0]);
        return distance <= hitTarget.radiusPx ? distance / hitTarget.radiusPx : Number.POSITIVE_INFINITY;
    }
    const closed = hitTarget.kind === 'polygon';
    const count = hitTarget.points.length;
    const edgeCount = closed ? count : count - 1;
    let minSq = Number.POSITIVE_INFINITY;
    for (let i = 0; i < edgeCount; i += 1) {
        minSq = Math.min(minSq, distanceToSegmentSq(pointer, projected[i], projected[(i + 1) % count]));
    }
    const distance = Math.sqrt(minSq);
    if (hitTarget.kind === 'polyline') {
        return distance <= hitTarget.radiusPx ? distance / hitTarget.radiusPx : Number.POSITIVE_INFINITY;
    }
    if (pointInPolygon(pointer, projected.slice(0, count))) return 0;
    return distance <= hitTarget.paddingPx ? 1 + distance / hitTarget.paddingPx : Number.POSITIVE_INFINITY;
};

const cameraFacingNormal = (axisWorld: THREE.Vector3, pivot: THREE.Vector3, camera: THREE.Camera) => {
    const eye = camera instanceof THREE.OrthographicCamera
        ? camera.getWorldDirection(new THREE.Vector3()).negate()
        : new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld).sub(pivot);
    if (eye.lengthSq() <= EPS) camera.getWorldDirection(eye).negate();
    else eye.normalize();
    const normal = eye.addScaledVector(axisWorld, -eye.dot(axisWorld));
    if (normal.lengthSq() > EPS) return normal.normalize();
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    normal.copy(up).addScaledVector(axisWorld, -up.dot(axisWorld));
    if (normal.lengthSq() > EPS) return normal.normalize();
    const fallback = Math.abs(axisWorld.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    return fallback.addScaledVector(axisWorld, -fallback.dot(axisWorld)).normalize();
};

const dragPlane = (
    handle: HandleEntry,
    axisWorld: THREE.Vector3 | null,
    planeAxes: [THREE.Vector3, THREE.Vector3] | null,
    pivot: THREE.Vector3,
    camera: THREE.Camera,
) => {
    let normal: THREE.Vector3;
    if (handle.kind === 'translate-plane' && planeAxes) {
        normal = new THREE.Vector3().crossVectors(planeAxes[0], planeAxes[1]).normalize();
    } else if (handle.kind === 'rotate-axis' && axisWorld) {
        normal = axisWorld.clone();
    } else if (axisWorld) {
        normal = cameraFacingNormal(axisWorld, pivot, camera);
    } else {
        normal = camera instanceof THREE.OrthographicCamera
            ? camera.getWorldDirection(new THREE.Vector3()).negate()
            : new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld).sub(pivot).normalize();
    }
    return new THREE.Plane().setFromNormalAndCoplanarPoint(normal, pivot);
};

const applyWorldMatrix = (object: THREE.Object3D, worldMatrix: THREE.Matrix4) => {
    const parent = object.parent;
    if (parent) {
        parent.updateMatrixWorld(true);
        _localMatrix.copy(parent.matrixWorld).invert().multiply(worldMatrix);
        _localMatrix.decompose(object.position, object.quaternion, object.scale);
    } else {
        worldMatrix.decompose(object.position, object.quaternion, object.scale);
    }
};

const rotationAroundPivot = (pivot: THREE.Vector3, axis: THREE.Vector3, angle: number) => (
    new THREE.Matrix4()
        .makeTranslation(pivot.x, pivot.y, pivot.z)
        .multiply(new THREE.Matrix4().makeRotationAxis(axis, angle))
        .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z))
);

const scaleAroundPivot = (pivotBasis: THREE.Matrix4, axis: Axis, factor: number) => {
    _scaleVec.set(1, 1, 1);
    _scaleVec[axis === 'X' ? 'x' : axis === 'Y' ? 'y' : 'z'] = factor;
    return pivotBasis.clone()
        .multiply(new THREE.Matrix4().makeScale(_scaleVec.x, _scaleVec.y, _scaleVec.z))
        .multiply(pivotBasis.clone().invert());
};

/** 片场拉杆：贴物体中心、卦限翻转、绕中心拖动。 */
export const enableUniversalGizmo = (controls: TransformControls): UniversalGizmoHandle => {
    const transform = controls as TransformControlsInternal;
    const gizmo = transform._gizmo;
    let scaleEnabled = true;
    let visibleMode: TransformMode | 'all' = 'all';
    let rotateSpace: TransformSpace = 'world';
    let transformSpace: TransformSpace = 'world';
    const raycaster = new THREE.Raycaster();
    const handles = restyleGizmos(gizmo);
    const projected: THREE.Vector2[] = [];
    const octant = { x: 1, y: 1, z: 1 };
    let octantReady = false;
    let localCenter = new THREE.Vector3();
    let boundObject: THREE.Object3D | null = null;
    let dragState: DragState | null = null;

    transform.setSize(GIZMO_SIZE);

    const enabledHandle = (handle: HandleEntry) => (scaleEnabled || handle.mode !== 'scale') && (visibleMode === 'all' || handle.mode === visibleMode);
    const activeHandles = () => handles.filter(enabledHandle);

    const styleHandle = (handle: HandleEntry, hovered: boolean) => {
        const color = hovered ? HOVER_COLOR : handle.baseColor.getHex();
        const opacity = hovered ? 1 : handle.baseOpacity;
        for (const material of handle.materials) {
            material.color.setHex(color);
            material.opacity = opacity;
        }
    };

    const refreshBounds = (object: THREE.Object3D) => {
        if (boundObject !== object || !dragState) {
            computeLocalCenter(object, localCenter);
            boundObject = object;
        }
    };

    gizmo.updateMatrixWorld = function updateUniversalGizmo(force?: boolean) {
        try {
            const object = transform.object;
            const camera = transform.camera;
            if (!object || !camera) {
                THREE.Object3D.prototype.updateMatrixWorld.call(this, force);
                return;
            }
            refreshBounds(object);
            object.updateWorldMatrix(true, true);
            camera.updateMatrixWorld(true);
            _centerLocal.copy(localCenter).applyMatrix4(object.matrixWorld);
            _pivot.copy(_centerLocal);
            const oriented = transformSpace === 'local' || rotateSpace === 'local';
            if (oriented) object.getWorldQuaternion(_spaceQuat);
            else _spaceQuat.copy(IDENTITY_QUATERNION);

            if (camera instanceof THREE.OrthographicCamera) {
                camera.getWorldDirection(_eyeLocal).negate();
            } else {
                _eyeLocal.setFromMatrixPosition(camera.matrixWorld).sub(_pivot);
                if (_eyeLocal.lengthSq() <= EPS) camera.getWorldDirection(_eyeLocal).negate();
                else _eyeLocal.normalize();
            }
            _eyeLocal.applyQuaternion(_invSpace.copy(_spaceQuat).invert());

            if (!dragState) {
                octant.x = nextOctant(_eyeLocal.x, octant.x, octantReady);
                octant.y = nextOctant(_eyeLocal.y, octant.y, octantReady);
                octant.z = nextOctant(_eyeLocal.z, octant.z, octantReady);
                octantReady = true;
            }

            const factor = gizmoWorldScale(camera, _pivot, GIZMO_SIZE);
            const hovered = dragState?.handle ?? null;

            for (const handle of handles) {
                const enabled = enabledHandle(handle);
                const visible = enabled && (hovered ? handle === hovered : handleVisible(handle, _eyeLocal));
                handle.group.position.copy(_pivot);
                handle.picker.position.copy(_pivot);
                handle.group.quaternion.copy(_spaceQuat);
                handle.picker.quaternion.copy(_spaceQuat);
                if (handle.kind === 'rotate-axis' && handle.axis) {
                    handle.group.quaternion.multiply(ROTATE_BASIS[handle.axis]);
                    handle.picker.quaternion.multiply(ROTATE_BASIS[handle.axis]);
                }
                applyOctantScale(handle, octant, visible ? factor : 1e-10);
                handle.group.visible = visible;
                handle.picker.visible = false;
                markPickable(handle.picker, visible);
                styleHandle(handle, hovered === handle || (!dragState && transform.axis === handle.name && transform.mode === handle.mode));
            }

            this.gizmo.translate.visible = true;
            this.gizmo.rotate.visible = true;
            this.gizmo.scale.visible = scaleEnabled;
            this.picker.translate.visible = false;
            this.picker.rotate.visible = false;
            this.picker.scale.visible = false;
            this.helper.translate.visible = false;
            this.helper.rotate.visible = false;
            this.helper.scale.visible = false;
            THREE.Object3D.prototype.updateMatrixWorld.call(this, force);
        } catch (error) {
            console.warn('[combinedTransformGizmo] update failed', error);
            THREE.Object3D.prototype.updateMatrixWorld.call(this, force);
        }
    };

    const pickHandle = (pointer: { x: number; y: number } | null) => {
        const object = transform.object;
        const camera = transform.camera;
        const element = transform.domElement;
        if (!object || !camera || !element || !pointer) return null;
        gizmo.updateMatrixWorld(true);
        const rect = element.getBoundingClientRect();
        _pointerPx.set(rect.left + (pointer.x + 1) / 2 * rect.width, rect.top + (1 - pointer.y) / 2 * rect.height);
        let best: HandleEntry | null = null;
        let bestScore = Number.POSITIVE_INFINITY;
        for (const handle of activeHandles()) {
            if (!handle.group.visible) continue;
            const score = screenHitScore(handle, _pointerPx, camera, rect, projected);
            if (score < bestScore - EPS) {
                best = handle;
                bestScore = score;
            }
        }
        return best;
    };

    const pointerRay = (pointer: { x: number; y: number }) => {
        _ndc.set(pointer.x, pointer.y);
        raycaster.setFromCamera(_ndc, transform.camera);
        return raycaster.ray;
    };

    transform.pointerHover = function pointerHoverUniversal(pointer) {
        if (this.object === undefined || this.dragging === true) return;
        const handle = pickHandle(pointer);
        if (handle) {
            this.mode = handle.mode;
            this.axis = handle.name;
            this.space = handle.mode === 'scale' ? 'local' : handle.mode === 'rotate' ? rotateSpace : transformSpace;
        } else {
            this.axis = null;
        }
    };

    const originalPointerDown = transform.pointerDown.bind(transform);
    transform.pointerDown = function pointerDownUniversal(pointer) {
        dragState = null;
        if (this.object && pointer && this.axis == null) {
            const handle = pickHandle(pointer);
            if (handle) {
                this.mode = handle.mode;
                this.axis = handle.name;
                this.space = handle.mode === 'scale' ? 'local' : handle.mode === 'rotate' ? rotateSpace : transformSpace;
            }
        }
        originalPointerDown(pointer);
        const object = this.object;
        const handle = activeHandles().find((item) => item.mode === this.mode && item.name === this.axis);
        if (!this.dragging || !object || !handle || !pointer) return;

        refreshBounds(object);
        object.updateWorldMatrix(true, true);
        _centerLocal.copy(localCenter).applyMatrix4(object.matrixWorld);
        const oriented = this.space === 'local';
        if (oriented) object.getWorldQuaternion(_spaceQuat);
        else _spaceQuat.copy(IDENTITY_QUATERNION);
        let axisWorld: THREE.Vector3 | null = null;
        let planeAxes: [THREE.Vector3, THREE.Vector3] | null = null;
        if (handle.axis) {
            axisWorld = _axisWorld.copy(AXIS_DIR[handle.axis]).applyQuaternion(_spaceQuat).normalize().clone();
        }
        if (handle.axes) {
            planeAxes = [
                _planeA.copy(AXIS_DIR[handle.axes[0]]).applyQuaternion(_spaceQuat).normalize().clone(),
                _planeB.copy(AXIS_DIR[handle.axes[1]]).applyQuaternion(_spaceQuat).normalize().clone(),
            ];
        }
        const plane = dragPlane(handle, axisWorld, planeAxes, _centerLocal.clone(), this.camera);
        const hit = pointerRay(pointer).intersectPlane(plane, _hit);
        if (!hit) {
            this.dragging = false;
            this.axis = null;
            return;
        }
        const startProjection = axisWorld ? hit.clone().sub(_centerLocal).dot(axisWorld) : 0;
        if (handle.kind === 'scale-axis' && Math.abs(startProjection) < EPS) {
            this.dragging = false;
            this.axis = null;
            return;
        }
        const previousRotationVector = handle.kind === 'rotate-axis'
            ? hit.clone().sub(_centerLocal).normalize()
            : null;
        if (handle.kind === 'rotate-axis' && previousRotationVector && previousRotationVector.lengthSq() === 0) {
            this.dragging = false;
            this.axis = null;
            return;
        }
        dragState = {
            handle,
            plane,
            axisWorld,
            planeAxesWorld: planeAxes,
            pivotPosition: _centerLocal.clone(),
            pivotBasis: new THREE.Matrix4().compose(_centerLocal, _spaceQuat, new THREE.Vector3(1, 1, 1)),
            startIntersection: hit.clone(),
            startProjection,
            startTargetWorldMatrix: object.matrixWorld.clone(),
            previousRotationVector,
            accumulatedAngle: 0,
        };
    };

    transform.pointerMove = function pointerMoveUniversal(pointer) {
        const object = this.object;
        const state = dragState;
        if (!object || !state || this.dragging === false || !pointer) return;
        const hit = pointerRay(pointer).intersectPlane(state.plane, _hit);
        if (!hit) return;

        if (state.handle.kind === 'translate-axis' && state.axisWorld) {
            const amount = hit.clone().sub(state.startIntersection).dot(state.axisWorld);
            _deltaMatrix.makeTranslation(
                state.axisWorld.x * amount,
                state.axisWorld.y * amount,
                state.axisWorld.z * amount,
            );
        } else if (state.handle.kind === 'translate-plane' && state.planeAxesWorld) {
            _delta.copy(hit).sub(state.startIntersection);
            _delta2.set(0, 0, 0);
            for (const axis of state.planeAxesWorld) _delta2.addScaledVector(axis, _delta.dot(axis));
            _deltaMatrix.makeTranslation(_delta2.x, _delta2.y, _delta2.z);
        } else if (state.handle.kind === 'translate-xyz') {
            _delta.copy(hit).sub(state.startIntersection);
            _deltaMatrix.makeTranslation(_delta.x, _delta.y, _delta.z);
        } else if (state.handle.kind === 'rotate-axis' && state.axisWorld && state.previousRotationVector) {
            _rotVec.copy(hit).sub(state.pivotPosition).normalize();
            if (_rotVec.lengthSq() === 0) return;
            let angle = Math.atan2(
                state.axisWorld.dot(_cross.crossVectors(state.previousRotationVector, _rotVec)),
                THREE.MathUtils.clamp(state.previousRotationVector.dot(_rotVec), -1, 1),
            );
            state.accumulatedAngle += angle;
            state.previousRotationVector.copy(_rotVec);
            angle = state.accumulatedAngle;
            if (this.rotationSnap) angle = Math.round(angle / this.rotationSnap) * this.rotationSnap;
            _deltaMatrix.copy(rotationAroundPivot(state.pivotPosition, state.axisWorld, angle));
        } else if (state.handle.kind === 'scale-axis' && state.axisWorld && state.handle.axis) {
            const projection = hit.clone().sub(state.pivotPosition).dot(state.axisWorld);
            let factor = Math.max(MIN_SCALE, projection / state.startProjection);
            if (this.scaleSnap) factor = Math.max(this.scaleSnap, Math.round(factor / this.scaleSnap) * this.scaleSnap);
            _deltaMatrix.copy(scaleAroundPivot(state.pivotBasis, state.handle.axis, factor));
        } else {
            return;
        }

        applyWorldMatrix(object, _matrix.copy(_deltaMatrix).multiply(state.startTargetWorldMatrix));
        this.dispatchEvent({ type: 'change' });
        this.dispatchEvent({ type: 'objectChange' });
    };

    const originalPointerUp = transform.pointerUp.bind(transform);
    transform.pointerUp = function pointerUpUniversal(pointer) {
        originalPointerUp(pointer);
        dragState = null;
        boundObject = null;
    };

    return {
        setMode: (mode) => { visibleMode = mode; transform.axis = null; if (mode !== 'all') transform.mode = mode; },
        setScaleEnabled: (enabled) => {
            scaleEnabled = enabled;
            if (!enabled && transform.mode === 'scale') transform.mode = 'translate';
        },
        setRotateSpace: (space) => {
            rotateSpace = space;
            if (transform.mode === 'rotate') transform.space = space;
        },
        setSpace: (space) => {
            transformSpace = space;
            rotateSpace = space;
            if (transform.mode !== 'scale') transform.space = space;
        },
    };
};

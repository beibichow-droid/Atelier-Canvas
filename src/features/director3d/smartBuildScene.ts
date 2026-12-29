import type { Director3DPersistedState } from './director3dPersistence';
import type { CameraKeyframe, CameraMoveKind, CameraObject, GeometryKind, PosePreset, SceneObject, Vec3 } from './types';
import { bakeCameraMoveKeyframes, bakePathKeyframes } from './cameraMovePresets';
import { PROP_MODELS } from './propCatalog';
import { POSE_PRESETS } from './posePresets';
import { reparentObjects } from './objectHierarchy';

const geometries: GeometryKind[] = ['box', 'sphere', 'cylinder', 'ring', 'cone', 'prism'];
export type SmartBuildMode = 'scene' | 'camera';
export type SmartBuildStyle = 'auto' | 'blockout';

const CAMERA_PLAN_PROMPT = `
用户要求运镜时必须返回cameraPlans数组，最多6个机位。每项：
{"name":"环绕长镜头","sourceCameraId":"已有机位id，可省略使用当前机位","copyKeyframes":false,"segments":[{"kind":"orbit","durationSeconds":12,"degrees":360,"direction":"clockwise"}]}
新建场景时省略sourceCameraId。仅复制机位及其关键帧时，设置copyKeyframes:true且不提供segments；不能同时复制与重新编排。
segments最多8段，每段durationSeconds为1到60秒，总时长不超过180秒。多个生成机位按数组顺序接续播放；复制机位保留原关键帧时间。
kind支持orbit（绕当前注视点，degrees为15到720度，direction为clockwise/counterclockwise）、dolly_in、dolly_out、crane_up、crane_down、hold、path。
path使用cameraPoints和targetPoints两个坐标数组（各2到24点），cameraPoints首点必须等于上一段机位终点，targetPoints首点等于上一段注视点。也可以用position、lookAt、fov在plan层设置这个新机位的初始状态。
一镜到底必须用同一个plan的连续segments实现，不要切换多个机位。前一段终点就是后一段起点。完整环绕用orbit+360，不要只给相同的首尾坐标。未要求时长默认12秒。只生成静态场景时可以省略cameraPlans。
summary字段放在JSON最前面，用简短中文说明布景/运镜方案（120字以内），不包含内部推理。`;

export const SMART_CAMERA_PROMPT = `你是3D镜头编排师。根据用户指令和当前场景信息，新增可播放的机位和关键帧，保留现有场景。只输出完整JSON：{"summary":"运镜方案","cameraPlans":[...]}。Y轴向上，单位米，fov为角度。不要输出代码、外部资源或修改场景物体。${CAMERA_PLAN_PROMPT}`;

const SCENE_FORMAT_PROMPT = `你是3D场景搭建师。把用户描述变成画布中可编辑的预演布景，只返回一个完整JSON，不要代码或说明。
使用米为单位，Y轴向上，地面Y=0，旋转为角度。角色与道具的position为脚底，基础几何体position为中心。
注意真实尺寸、物体间距、朝向、地面接触、前中后景。目标是能辨认的粗模，不是精细自定义模型。
最多80个物体。必须有主体，并设置能看清主体的机位。室内可省略挡住镜头的前墙。无人物要求时不添加人物。
格式：{"summary":"简短搭建方案","objects":[{"kind":"geometry","geometry":"box","name":"主体·底座","position":[0,0.2,0],"rotation":[0,0,0],"scale":[4,0.4,3],"color":"#8d99a8"}],"camera":{"position":[6,4,8],"lookAt":[0,1,0],"fov":45},"environment":{"skyColor":"#181b24","ambientIntensity":0.6,"keyIntensity":1.4,"keyColor":"#fff0da"}}
基础物体：
geometry: geometry可选${geometries.join('/')}。scale是局部XYZ缩放倍率，先缩放再按XYZ欧拉角旋转，最后平移。
box尺寸[1,1,1]；sphere半径0.55（直径1.1）；cylinder半径0.5、高1，轴沿Y；cone半径0.55、高1.15，尖端朝+Y；prism实际是五棱锥，半径0.58、高1.15，不能当作三角翼；ring是XY平面圆环，主半径0.5、管半径0.16。
例如长6米、直径1米且朝-Z的圆柱，scale=[1,6,1]、rotation=[-90,0,0]，不是scale=[1,1,6]。圆锥尖端朝-Z也用rotation=[-90,0,0]。
light: light可选point/directional/spot，intensity范围0到20，可选distance范围0到200。
所有物体必须有kind、name、position；坐标范围-200到200，rotation默认[0,0,0]，scale默认[1,1,1]且每轴0.01到100，color为六位十六进制颜色。
camera必须有position、lookAt，fov范围15到100。不要输出URL、代码、父子关系或外部资产。
组合主体的规则：
先确定主体的轮廓、长宽高比例和辨识部件，再输出部件的世界坐标。单个主体通常12–28个几何部件；多主体时减少细节，优先保证每个主体可辨认，不用装饰耗尽物体预算。
默认主体前方为-Z，左右为X，向上为Y。相连部件略微相交避免缝隙，左右部件镜像对称；机身/车体、机翼/履带等分别命名为“主体名·部件名”。主体用2–4种色块，环境简洁，禁止用名字掩饰不匹配的形状。
飞机：细长机身、圆锥机鼻、左右主翼、水平尾翼、垂直尾翼、座舱和发动机；按用户要求区分客机、运输机与战机的翼展、机身比例和尾翼数量。
战机：突出尖机鼻、后掠主翼、座舱和尾喷口，需要双垂尾就搭左右两个。机翼可用薄box后掠摆放，三角翼可用cone压薄后旋转成水平三角轮廓；不要用圆柱充当机翼。
坦克：低矮宽车体、左右两条履带、上方炮塔和前伸炮管。履带可由深色长box与少量侧面圆柱轮组合；炮管沿前方伸出炮塔，不要套用汽车代替坦克。只表现外形，不添加内部机械结构。
其他主体也按辨识部件组合，不局限于上述例子。不要添加用户未要求的武器、角色或繁杂背景。
提交前检查部件连接、左右对称、接地与朝向；主机位从前侧斜上方看完整主体，lookAt对准主体中心，按整体尺寸后退并保留画面边距，不能裁掉翼尖或炮管。
${CAMERA_PLAN_PROMPT}`;

export const SMART_BUILD_PROMPT = `${SCENE_FORMAT_PROMPT}
当前方式：自动布景。目录内形状、用途都匹配的道具可以直接使用；目录缺少或轮廓不符的主体，必须用多个geometry组合。尤其飞机、战机、坦克，不得用名字近似的汽车、房屋等道具凑数。
还支持prop：modelId必须来自下方目录，scale为相对原尺寸的倍率；character：pose可选${POSE_PRESETS.join('/')}，原身高约1.8米，scale通常[1,1,1]。
道具目录（id/名称/原尺寸）：
${PROP_MODELS.map(m => `${m.id}/${m.label}/${m.targetWidth ? `宽${m.targetWidth}` : `高${m.targetHeight}`}米`).join('\n')}`;

export const SMART_BLOCKOUT_PROMPT = `${SCENE_FORMAT_PROMPT}
当前方式：几何雏形。直接根据用户描述拆分并组合主体，objects只允许geometry和light，禁止prop、modelId和character。不查找、不替换成内置素材。人物若被要求，只用简单几何体表达体块。
重点是轮廓、比例、部件关系可辨认，少量部件即可，不制作螺丝、面板缝、内部构造或写实纹理。每个部件都将成为画布中可编辑的物体。`;

function record(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('场景数据格式不正确，请重新搭建');
    return value as Record<string, unknown>;
}

function number(value: unknown, min: number, max: number): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
        throw new Error('场景包含无效的坐标、尺寸或灯光参数，请重新搭建');
    }
    return value;
}

function vector(value: unknown, min = -200, max = 200): Vec3 {
    if (!Array.isArray(value) || value.length !== 3) throw new Error('场景坐标必须包含三个数值');
    return value.map(v => number(v, min, max)) as Vec3;
}

function color(value: unknown, fallback: string): string {
    if (value === undefined) return fallback;
    if (typeof value !== 'string' || !/^#[\da-f]{6}$/i.test(value)) throw new Error('场景颜色格式不正确');
    return value;
}

/** 模型输出只取白名单字段；不执行代码，也不接受外部资源地址。 */
export function parseSmartBuildScene(content: string, base: Director3DPersistedState, mode: SmartBuildMode = 'scene', style: SmartBuildStyle = 'auto'): Director3DPersistedState {
    if (content.length > 160000) throw new Error('场景内容过大，请简化描述');
    const raw = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    let data: Record<string, unknown>;
    try { data = record(JSON.parse(raw)); } catch { throw new Error('模型未返回完整的场景数据，请重新搭建'); }
    if (mode === 'camera') return applySmartCameraPlans(data.cameraPlans, base);
    if (!Array.isArray(data.objects) || data.objects.length < 1 || data.objects.length > 80) {
        throw new Error('场景需要包含 1–80 个物体，请调整描述后重试');
    }
    const prefix = `build-${crypto.randomUUID()}`;
    const objects: SceneObject[] = data.objects.map((rawObject, index) => {
        const item = record(rawObject);
        if (style === 'blockout' && item.kind !== 'geometry' && item.kind !== 'light') {
            throw new Error('几何雏形需要由基础形体组合，模型返回了预设素材，请重新生成');
        }
        const common = {
            id: `${prefix}-${index}`,
            name: typeof item.name === 'string' ? item.name.trim().slice(0, 60) || `物体 ${index + 1}` : `物体 ${index + 1}`,
            position: vector(item.position),
            rotation: vector(item.rotation ?? [0, 0, 0], -3600, 3600),
            color: color(item.color, '#b8b4ac'),
        };
        const scale = vector(item.scale ?? [1, 1, 1], 0.01, 100);
        switch (item.kind) {
            case 'prop': {
                const model = PROP_MODELS.find(m => m.id === item.modelId);
                if (!model) throw new Error('模型使用了不存在的道具，请重新搭建');
                return { ...common, kind: 'prop', prop: model.kind, modelId: model.id, scale };
            }
            case 'geometry': {
                if (!geometries.includes(item.geometry as GeometryKind)) throw new Error('模型使用了不支持的几何体');
                return { ...common, kind: 'geometry', geometry: item.geometry as GeometryKind, scale };
            }
            case 'character': {
                const pose = item.pose ?? 'stand';
                if (!POSE_PRESETS.includes(pose as PosePreset)) throw new Error('模型使用了不支持的角色姿势');
                return { ...common, kind: 'character', pose: pose as PosePreset, scale };
            }
            case 'light': {
                const light = item.light;
                if (light !== 'point' && light !== 'directional' && light !== 'spot') throw new Error('灯光类型不正确');
                return { ...common, kind: 'light', light, intensity: number(item.intensity ?? 2, 0, 20), distance: number(item.distance ?? 20, 0, 200) };
            }
            default: throw new Error('模型使用了不支持的场景物体');
        }
    });
    if (objects.every(o => o.kind === 'light')) throw new Error('场景缺少主体，请重新搭建');
    const c = record(data.camera);
    const camera: CameraObject = {
        id: `${prefix}-camera`, kind: 'camera', name: '主机位', position: vector(c.position),
        rotation: [0, 0, 0], color: '#60a5fa', lookAt: vector(c.lookAt), fov: number(c.fov ?? 45, 15, 100),
        screenshots: [], lookAtMode: 'coordinate',
    };
    if (Math.hypot(...camera.position.map((v, i) => v - camera.lookAt[i])) < 0.1) throw new Error('机位与注视点过近，请重新搭建');
    const environment = record(data.environment ?? {});
    const shotId = `${prefix}-shot`;
    const scene: Director3DPersistedState = {
        version: 1,
        settings: {
            ...base.settings, position: [0, 0, 0], rotation: [0, 0, 0], scale: 1, groundHeight: 0,
            panoramaImageUrl: undefined, referenceImageUrl: undefined, showGround: true, showGrid: false,
            skyColor: color(environment.skyColor, '#181b24'),
            ambientIntensity: number(environment.ambientIntensity ?? 0.6, 0, 5),
            keyIntensity: number(environment.keyIntensity ?? 1.4, 0, 10),
            keyColor: color(environment.keyColor, '#ffffff'),
        },
        objects: [camera, ...objects], selectedId: null, viewMode: 'camera', aspectRatio: '16:9', tool: 'select',
        shots: [{ id: shotId, cameraId: camera.id, name: camera.name, aspectRatio: '16:9' }], activeShotId: shotId,
        timeline: { fps: 24, durationSeconds: 15, loop: false, interpolation: 'linear', keyframes: [], objectKeyframes: [], characterAnimationClips: [] },
    };
    if (!data.cameraPlans) return scene;
    const animated = applySmartCameraPlans(data.cameraPlans, { ...scene, timeline: { ...scene.timeline!, durationSeconds: 0 } });
    return { ...animated, objects: animated.objects.filter(o => o.id !== camera.id), shots: animated.shots?.filter(s => s.cameraId !== camera.id) };
}

/** 在一个可撤销的场景提交中新增机位；原机位、物体与关键帧保持不变。 */
export function applySmartCameraPlans(raw: unknown, base: Director3DPersistedState, startSeconds = 0): Director3DPersistedState {
    if (!Array.isArray(raw) || raw.length < 1 || raw.length > 6) throw new Error('需要 1–6 个有效的镜头方案');
    const cameras = base.objects.filter((o): o is CameraObject => o.kind === 'camera');
    const activeCameraId = base.shots?.find(s => s.id === base.activeShotId)?.cameraId;
    const currentCamera = cameras.find(c => c.id === base.selectedId) ?? cameras.find(c => c.id === activeCameraId) ?? cameras[0];
    if (!currentCamera) throw new Error('请先添加一个机位，再编排镜头');
    const timeline = base.timeline ?? { fps: 24, durationSeconds: 15, loop: false, interpolation: 'linear' as const, keyframes: [] };
    const fps = number(timeline.fps, 1, 120);
    const addedCameras: CameraObject[] = [];
    const addedKeys: CameraKeyframe[] = [];
    let durationSeconds = timeline.durationSeconds;
    let nextStartSeconds = Math.max(0, startSeconds);
    for (const entry of raw) {
        const plan = record(entry);
        const source = plan.sourceCameraId === undefined ? currentCamera : cameras.find(c => c.id === plan.sourceCameraId);
        if (!source) throw new Error('镜头方案引用了不存在的机位');
        const camera: CameraObject = {
            ...source, id: `camera-${crypto.randomUUID()}`,
            name: typeof plan.name === 'string' ? plan.name.trim().slice(0, 60) || '智能机位' : '智能机位', screenshots: [],
        };
        let keys: CameraKeyframe[];
        if (plan.copyKeyframes === true) {
            if (plan.segments !== undefined || plan.position !== undefined || plan.lookAt !== undefined || plan.fov !== undefined) throw new Error('复制关键帧不能同时重新编排运镜');
            keys = timeline.keyframes.filter(k => k.cameraId === source.id).map(k => ({ ...k, id: `kf-${crypto.randomUUID()}`, cameraId: camera.id }));
            if (!keys.length) throw new Error('源机位没有可复制的关键帧，请改为生成运镜');
        } else {
            const worldSource = reparentObjects(base.objects, source.id, null).find(o => o.id === source.id) as CameraObject;
            camera.position = vector(plan.position ?? worldSource.position);
            camera.lookAt = vector(plan.lookAt ?? worldSource.lookAt);
            camera.fov = number(plan.fov ?? source.fov, 15, 100);
            camera.parentId = null; camera.followTargetId = null; camera.lookAtTargetId = null; camera.lookAtMode = 'coordinate';
            camera.visible = true; camera.locked = false; camera.inFrame = 0; camera.outFrame = undefined; camera.clips = undefined;
            if (Math.hypot(...camera.position.map((v, i) => v - camera.lookAt[i])) < 0.1) throw new Error('机位与注视点过近');
            if (!Array.isArray(plan.segments) || !plan.segments.length || plan.segments.length > 8) throw new Error('运镜需要 1–8 个连续片段');
            keys = [];
            let seconds = nextStartSeconds;
            camera.inFrame = Math.round(seconds * fps);
            let pose = camera;
            plan.segments.forEach((rawSegment, index, segments) => {
                const segment = record(rawSegment);
                const start = Math.round(seconds * fps);
                seconds += number(segment.durationSeconds ?? 12, 1, 60);
                if (seconds - nextStartSeconds > 180) throw new Error('单个镜头的总时长不能超过 180 秒');
                const end = Math.round(seconds * fps) - (index === segments.length - 1 ? 1 : 0);
                if (end <= start) throw new Error('运镜时长过短，请增加时长或提高帧率');
                let baked: CameraKeyframe[];
                if (segment.kind === 'orbit') {
                    const degrees = number(segment.degrees ?? 360, 15, 720);
                    if (segment.direction !== undefined && segment.direction !== 'clockwise' && segment.direction !== 'counterclockwise') throw new Error('环绕方向无效');
                    const offset = pose.position.map((v, i) => v - pose.lookAt[i]);
                    if (Math.hypot(offset[0], offset[2]) < 0.1) throw new Error('环绕机位需要与主体保持水平距离');
                    const count = Math.min(Math.ceil(degrees / 22.5) + 1, end - start + 1);
                    if (degrees / (count - 1) >= 180) throw new Error('环绕时长过短，请增加时长或提高帧率');
                    baked = Array.from({ length: count }, (_, i) => {
                        const angle = degrees * Math.PI / 180 * i / (count - 1) * (segment.direction === 'counterclockwise' ? 1 : -1);
                        return { id: `kf-${crypto.randomUUID()}`, cameraId: camera.id, frame: Math.round(start + (end - start) * i / (count - 1)),
                            position: [pose.lookAt[0] + offset[0] * Math.cos(angle) + offset[2] * Math.sin(angle), pose.position[1], pose.lookAt[2] - offset[0] * Math.sin(angle) + offset[2] * Math.cos(angle)] as Vec3,
                            lookAt: pose.lookAt, fov: pose.fov, channels: ['position', 'lookAt', 'fov'] };
                    });
                } else if (segment.kind === 'path' || segment.kind === 'hold') {
                    const points = (value: unknown, first: Vec3): Vec3[] => {
                        if (segment.kind === 'hold') return [first, first];
                        if (!Array.isArray(value) || value.length < 2 || value.length > 24) throw new Error('连续路径需要 2–24 个坐标点');
                        const path = value.map(p => vector(p));
                        // 以上一段终点作为路径首点，避免模型取整导致衔接跳变。
                        return [first, ...path.slice(1)];
                    };
                    baked = bakePathKeyframes({ cameraId: camera.id, fov: pose.fov, startFrame: start, endFrame: end,
                        cameraPoints: points(segment.cameraPoints, pose.position), targetPoints: points(segment.targetPoints, pose.lookAt),
                        fallbackPosition: pose.position, fallbackLookAt: pose.lookAt });
                } else {
                    if (!['dolly_in', 'dolly_out', 'crane_up', 'crane_down'].includes(String(segment.kind))) throw new Error('不支持的运镜类型');
                    baked = bakeCameraMoveKeyframes({ camera: pose, kind: segment.kind as CameraMoveKind, lookAt: pose.lookAt, startFrame: start, endFrame: end });
                }
                baked = baked.filter((k, i) => i === baked.length - 1 || k.frame !== baked[i + 1].frame);
                baked.forEach(k => {
                    vector(k.position); vector(k.lookAt);
                    if (Math.hypot(...k.position.map((v, i) => v - k.lookAt[i])) < 0.1) throw new Error('运镜路径穿过注视点，请重新规划');
                });
                if (keys.length) keys.pop();
                keys.push(...baked.map(k => ({ ...k, channels: ['position', 'lookAt', 'fov'] as CameraKeyframe['channels'] })));
                const last = baked[baked.length - 1];
                pose = { ...camera, position: last.position, lookAt: last.lookAt, fov: last.fov };
            });
            durationSeconds = Math.max(durationSeconds, seconds);
            camera.outFrame = Math.round(seconds * fps);
            nextStartSeconds = seconds;
        }
        addedCameras.push(camera); addedKeys.push(...keys);
    }
    const shots = addedCameras.map(camera => ({ id: `shot-${camera.id}`, name: camera.name, cameraId: camera.id, aspectRatio: base.aspectRatio }));
    // 新机位置于上层，沿用时间轴“上层优先”的播放与导出规则。
    return { ...base, objects: [...addedCameras, ...base.objects], shots: [...(base.shots ?? []), ...shots], activeShotId: shots[0].id,
        selectedId: addedCameras[0].id, viewMode: 'camera',
        timeline: { ...timeline, durationSeconds, interpolation: raw.some(p => record(p).copyKeyframes !== true) ? 'linear' : timeline.interpolation,
            keyframes: [...timeline.keyframes, ...addedKeys], workAreaStart: Math.min(...addedKeys.map(k => k.frame)), workAreaEnd: Math.max(...addedKeys.map(k => k.frame)) } };
}

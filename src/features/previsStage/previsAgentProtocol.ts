import type { Director3DPersistedState } from '../director3d/director3dPersistence';
import { applyDirectorAgentOps, defaultDirectorScene, DIRECTOR_AGENT_ASPECTS, DIRECTOR_AGENT_GEOMETRY, DIRECTOR_AGENT_LIGHTS, DIRECTOR_AGENT_POSES, DIRECTOR_AGENT_PROPS, summarizeDirectorScene } from '../director3d/directorAgentScene';
import { applySmartCameraPlans } from '../director3d/smartBuildScene';
import { bakeObjectPathKeyframes, replaceObjectKeysInRange } from '../director3d/cameraMovePresets';
import { DIRECTOR_CHARACTER_ANIMATIONS, getDirectorCharacterAnimation } from '../director3d/characterAnimationLibrary';
import { PROP_MODELS } from '../director3d/propCatalog';
import { resolvePropName } from './previsPropAliases';
import { seatedTransform, seatSlotCount, seatSlotPositions, seatSpecOf } from './previsSeating';
import type { CameraObject, CharacterAnimationClip, CharacterObject, DirectorTimeline, ObjectKeyframe, PropObject, SceneObject, Vec3 } from '../director3d/types';

/** 场景快照注入上限：与参考实现一致，超出时截断对象并明确告知模型。 */
export const PREVIS_CONTEXT_LIMIT = 6000;
const MAX_OPS = 64;
const MAX_SECONDS = 180;

export const PREVIS_SYSTEM_PROMPT = `你是「预演片场」的导演助手。白模预演只负责空间布局、尺度、人物站位与动线、动作时序和镜头语言；造型细节、服装、材质交给后续生成。
你不能直接改场景，只能返回一个完整JSON，由编辑器校验后整批执行：任一操作无效则整批不写入。一次成功的回复 = 一个撤销步。
单位：米，Y轴向上，地面y=0，旋转为角度，fov为10-120度，时间为秒。角色与道具position为脚底，几何体position为中心；有朝向的物体面向+Z。
返回格式（字段都可省略，至少包含reply）：
{"reply":"一两句中文说明你做了什么或需要用户确认什么","ops":[...],"motions":[...],"cameraPlans":[...],"shotStartSeconds":0}
ops按顺序执行，后面的操作（以及motions、cameraPlans）可用"$N"引用 ops[N] 新建对象的id，N就是那条add操作在ops数组里的下标（从0开始，reset、update等操作也占下标）：
- {"op":"reset"} 清空为只有一个默认机位的空场景（没有角色），仅在用户要求重搭时使用
- {"op":"add_character","name":"主角","position":[0,0,0],"rotation":[0,180,0],"pose":"stand","color":"#e8e8e8"} pose可选${DIRECTOR_AGENT_POSES.join('/')}
- {"op":"add_prop","prop":"chair","modelId":"可选，见目录","position":[...],"rotation":[...],"scale":[1,1,1],"clayTone":"body"} prop只能是${DIRECTOR_AGENT_PROPS.join('/')}这几个英文词之一（盆栽写plant+modelId:potted-plant，凳子写chair+modelId:stool-bar）；目录里没有的物体（杯子、灯具、柜子等）用add_geometry组合
- {"op":"add_geometry","geometry":"box","name":"建筑·主楼","position":[...],"scale":[4,3,6],"clayTone":"body"} geometry可选${DIRECTOR_AGENT_GEOMETRY.join('/')}；box尺寸1米，cylinder半径0.5高1轴沿Y
- {"op":"add_light","light":"point","position":[...],"intensity":2} light可选${DIRECTOR_AGENT_LIGHTS.join('/')}
- {"op":"add_camera","name":"机位A","position":[6,1.6,8],"lookAt":[0,1.2,0],"fov":40}
- {"op":"sit","id":"角色id或$N","seatId":"椅子/沙发/凳子id或$N","slot":0} 让角色坐到座具上：编辑器按实测座面高度和朝向算好位置，不要自己写坐姿角色的position/rotation；长椅、沙发可坐多人，slot从0开始从左到右
- {"op":"update_object","id":"已有id或$N", 以上任意可写字段}
- {"op":"delete_object","id":"已有id"}
- {"op":"set_aspect_ratio","aspectRatio":"16:9"} 可选${DIRECTOR_AGENT_ASPECTS.join('/')}
- {"op":"update_settings","skyColor":"#181b24","exposure":1,"ambientIntensity":0.6,"keyIntensity":1.4,"keyAzimuth":40,"keyElevation":50,"showGround":true}
motions让角色或物体动起来，按同一时钟排布：
- {"kind":"move","targetId":"id或$N","points":[[0,0,0],[3,0,2]],"startSeconds":0,"durationSeconds":4} 位移路径，2-24个点
- {"kind":"anim","targetId":"角色id或$N","animationId":"动作id","startSeconds":2,"durationSeconds":3,"mode":"once"} mode为once或loop
动作库（id/名称）：${DIRECTOR_CHARACTER_ANIMATIONS.map(a => `${a.id}/${a.name}`).join('，')}
cameraPlans编排运镜，每个plan新增一个机位与镜头，按数组顺序接续播放（一镜到底就用一个plan的多个segments），默认接在已有镜头之后；shotStartSeconds可指定第一个镜头的起点：
{"name":"推进","sourceCameraId":"可省略，默认当前机位","position":[6,1.6,8],"lookAt":[0,1.2,0],"fov":40,"segments":[{"kind":"dolly_in","durationSeconds":4}]}
segments每段durationSeconds为1-60，kind可选orbit（degrees 15-720，direction clockwise/counterclockwise）、dolly_in、dolly_out、crane_up、crane_down、hold、path（cameraPoints与targetPoints各2-24点，首点等于上一段终点）。
白模：除角色外，道具和几何体的颜色、贴图、透明度、金属度都不会保留，统一渲染成白色哑光材质，只保留 clayTone 材质角色的 4 档低饱和灰：
- light：浅色面板、镶边、顶盖等需要提亮的部分
- body：主体体块（默认，不写即为 body）
- secondary：与主体相邻、需要拉开一档明暗的次要结构
- detail：框架、腿、把手、缝隙、路面等深色细节
用多个geometry组合一个物体时，相邻部件交替使用 body / secondary / detail / light 拉开层次，不要全部同一档；色相一律不保留，不要靠颜色区分部件，不要写 color。
规则：
1. 先读当前场景，复用已有对象id；不要臆造id。用户只要调整时用update_object，不要重建。
2. 主角与重要配角用character，每人一色（只有角色保留颜色）；场景物体优先用目录道具，目录没有的用多个geometry组合，命名“主体·部件”。
3. 坐着的人一律先add_character再用sit操作坐上座具，不要只把pose设成sit。要两人面对面，就让两把椅子的rotation[1]相差180度、正面（+Z）朝向桌子；座具转好后再sit，人会跟着朝向。场景快照里座具带seat字段（座面高度、可坐人数）。
4. 机位不能放进物体内部或贴在人物身上；每个镜头都要让主体在画面内。
5. 无法完成的要求在reply里如实说明，不要用删掉要求的方式凑成功。只返回JSON，不要代码块以外的文字。
道具目录（modelId/名称）：${PROP_MODELS.map(m => `${m.id}/${m.label}`).join('，')}`;

/** 预演的空场景：只保留默认机位，不放导演台默认的“角色A”，人物都由用户或助手按剧情添加。 */
export function defaultPrevisScene(): Director3DPersistedState {
    const scene = defaultDirectorScene();
    return { ...scene, aspectRatio: '16:9', objects: scene.objects.filter(o => o.kind !== 'character') };
}

export type PrevisAgentResult = {
    scene: Director3DPersistedState;
    reply: string;
    /** 编辑器自动纠正过的道具，显示给用户知道 */
    substitutions: string[];
    /** 每类改动的数量，用于在对话里显示执行结果 */
    applied: { ops: number; motions: number; shots: number };
    createdIds: string[];
};

type Raw = Record<string, unknown>;
const isRecord = (value: unknown): value is Raw => !!value && typeof value === 'object' && !Array.isArray(value);
const fail = (message: string): never => { throw new Error(message); };

const seconds = (value: unknown, label: string, min = 0, max = MAX_SECONDS) => {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) fail(`${label} 需要 ${min}-${max} 秒`);
    return value as number;
};

const point = (value: unknown, label: string): Vec3 => {
    if (!Array.isArray(value) || value.length !== 3 || !value.every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 500)) {
        fail(`${label} 必须是 [x, y, z]`);
    }
    return value as Vec3;
};

/** 模型回复里的 JSON 可能包在代码块或带前后说明，只取第一个完整对象。 */
export function extractPrevisJson(content: string): Raw {
    if (content.length > 200000) fail('回复内容过大，请拆小要求');
    const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ?? content;
    const start = fenced.indexOf('{');
    const end = fenced.lastIndexOf('}');
    if (start < 0 || end <= start) fail('模型没有返回可执行的 JSON');
    let data: unknown;
    try { data = JSON.parse(fenced.slice(start, end + 1)); } catch { fail('模型返回的 JSON 不完整'); }
    if (!isRecord(data)) fail('模型返回的 JSON 不是对象');
    return data as Raw;
}

/** 道具名不在目录时先按别名纠正；仍认不出就换成同名方块占位，保证整批能写入。 */
/** sit 操作换算成一次 update_object：位置、朝向、坐姿一起写入。 */
function sitOp(op: Raw, scene: Director3DPersistedState, refs: BatchRefs, index: number): Raw {
    const label = `ops[${index}]`;
    const id = resolveRef(op.id, refs, label);
    const seatId = resolveRef(op.seatId, refs, `${label}.seatId`);
    const character = scene.objects.find(o => o.id === id);
    const seat = scene.objects.find(o => o.id === seatId);
    if (character?.kind !== 'character') fail(`${label} 的 id 需要是角色`);
    const spec = seatSpecOf(seat) ?? fail(`${label} 的 seatId 需要是椅子、凳子、长椅或沙发`);
    const slot = typeof op.slot === 'number' ? op.slot : 0;
    if (slot < 0 || slot >= seatSlotCount(spec)) fail(`${label}.slot 只能是 0-${seatSlotCount(spec) - 1}`);
    const transform = seatedTransform(character as CharacterObject, seat as PropObject, slot)!;
    return { op: 'update_object', id, pose: 'sit', position: transform.position, rotation: transform.rotation };
}

/** 设成坐姿却没坐到座具上的角色，吸附到 1.2 米内最近的空座位。 */
function snapLooseSitters(scene: Director3DPersistedState, seated: Set<string>): { scene: Director3DPersistedState; notes: string[] } {
    const seats = scene.objects.filter((o): o is PropObject => !!seatSpecOf(o));
    if (!seats.length) return { scene, notes: [] };
    const flat = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[2] - b[2]);
    const slots = seats.flatMap(seat => seatSlotPositions(seat).map((position, slot) => ({ seat, slot, position })));
    const taken = new Set<number>();
    const sitters = scene.objects.filter((o): o is CharacterObject => o.kind === 'character' && o.pose === 'sit');
    // 已经坐准的（本批 sit 或原本就在座位上）先占位。
    for (const person of sitters) {
        slots.forEach((s, i) => { if (seated.has(person.id) ? flat(s.position, person.position) < 0.3 : flat(s.position, person.position) < 0.05) taken.add(i); });
    }
    const notes: string[] = [];
    let objects = scene.objects;
    for (const person of sitters) {
        if (seated.has(person.id) || slots.some((s, i) => taken.has(i) && flat(s.position, person.position) < 0.05)) continue;
        let best = -1;
        slots.forEach((s, i) => {
            const d = flat(s.position, person.position);
            if (d < 1.2 && !taken.has(i) && (best < 0 || d < flat(slots[best].position, person.position))) best = i;
        });
        if (best < 0) continue;
        const { seat, slot } = slots[best];
        const t = seatedTransform(person, seat, slot)!;
        taken.add(best);
        objects = objects.map(item => item.id === person.id ? { ...item, position: t.position, rotation: t.rotation } as SceneObject : item);
        notes.push(`${person.name}坐到${seat.name}`);
    }
    return { scene: notes.length ? { ...scene, objects } : scene, notes };
}

function normalizePropOp(op: Raw): { op: Raw; note?: string } {
    if (op.op !== 'add_prop') return { op };
    const resolved = resolvePropName(op.prop, op.modelId);
    if (resolved) {
        const next: Raw = { ...op, prop: resolved.prop };
        if (resolved.modelId) next.modelId = resolved.modelId; else delete next.modelId;
        return { op: next, ...(resolved.prop !== op.prop ? { note: `${String(op.prop)}→${resolved.prop}` } : {}) };
    }
    const name = typeof op.name === 'string' && op.name.trim() ? op.name : `道具·${String(op.prop ?? '未知')}`;
    const { prop: _prop, modelId: _model, ...rest } = op;
    return { op: { ...rest, op: 'add_geometry', geometry: 'box', name, scale: op.scale ?? [0.5, 0.5, 0.5], color: op.color ?? '#9aa3ad' },
        note: `${String(op.prop)}→方块占位` };
}

/** $N 引用：byOp[N] 是 ops[N] 新建的对象；ops[N] 没有新建对象时，按旧约定当作第 N 个新建对象。 */
type BatchRefs = { byOp: Array<string | undefined>; created: string[] };

const resolveRef = (value: unknown, refs: BatchRefs, label: string) => {
    if (typeof value !== 'string') return value;
    const match = value.match(/^\$(\d+)$/);
    if (!match) return value;
    const n = Number(match[1]);
    const id = refs.byOp[n] ?? refs.created[n];
    return id ?? fail(`${label} 引用的 ${value} 不是本批新建的对象（$N 指 ops[N] 新建的对象）`);
};

const timelineOf = (scene: Director3DPersistedState): DirectorTimeline => scene.timeline
    ?? { fps: 24, durationSeconds: 15, loop: false, interpolation: 'linear', keyframes: [], objectKeyframes: [], characterAnimationClips: [] };

/** 镜头、位移与动作片段中最晚的结束时间。 */
export function contentEndSeconds(scene: Director3DPersistedState) {
    const timeline = timelineOf(scene);
    const fps = timeline.fps || 24;
    const frames = [
        ...(timeline.objectKeyframes ?? []).map(k => k.frame),
        ...(timeline.characterAnimationClips ?? []).map(c => c.startFrame + c.durationFrames),
    ];
    return Math.max(shotsEndSeconds(scene), frames.length ? Math.max(...frames) / fps : 0);
}

/** 已有编排镜头的结束时间；默认机位覆盖整条时间线，不算编排镜头。 */
export function shotsEndSeconds(scene: Director3DPersistedState) {
    const fps = timelineOf(scene).fps || 24;
    const ends = scene.objects
        .filter((o): o is CameraObject => o.kind === 'camera' && typeof o.outFrame === 'number')
        .map(o => (o.outFrame as number) / fps);
    return ends.length ? Math.max(...ends) : 0;
}

function applyMotions(scene: Director3DPersistedState, raw: unknown, refs: BatchRefs): { scene: Director3DPersistedState; count: number } {
    if (raw === undefined) return { scene, count: 0 };
    if (!Array.isArray(raw) || raw.length > 40) fail('motions 需要 0-40 项');
    let timeline = timelineOf(scene);
    const fps = timeline.fps || 24;
    let objectKeyframes: ObjectKeyframe[] = [...(timeline.objectKeyframes ?? [])];
    let clips: CharacterAnimationClip[] = [...(timeline.characterAnimationClips ?? [])];
    let duration = timeline.durationSeconds;
    (raw as unknown[]).forEach((entry, index) => {
        const label = `motions[${index}]`;
        if (!isRecord(entry)) fail(`${label} 必须是对象`);
        const motion = entry as Raw;
        const targetId = resolveRef(motion.targetId, refs, label);
        const target = scene.objects.find((o): o is SceneObject => o.id === targetId);
        if (!target) fail(`${label} 找不到对象 ${String(motion.targetId)}`);
        const start = seconds(motion.startSeconds ?? 0, `${label}.startSeconds`);
        if (motion.kind === 'move') {
            if (target!.kind === 'camera' || target!.kind === 'crowd') fail(`${label} 机位运动请用 cameraPlans`);
            const length = seconds(motion.durationSeconds ?? 3, `${label}.durationSeconds`, 0.5, 120);
            if (!Array.isArray(motion.points) || motion.points.length < 2 || motion.points.length > 24) fail(`${label}.points 需要 2-24 个点`);
            const points = (motion.points as unknown[]).map((p, i) => point(p, `${label}.points[${i}]`));
            const startFrame = Math.round(start * fps);
            const endFrame = Math.round((start + length) * fps);
            const scale = 'scale' in target! && target!.scale ? target!.scale : [1, 1, 1] as Vec3;
            const baked = bakeObjectPathKeyframes({ objectId: target!.id, points, rotation: target!.rotation, scale, startFrame, endFrame,
                makeId: () => `kf-${crypto.randomUUID()}` });
            objectKeyframes = replaceObjectKeysInRange(objectKeyframes, target!.id, startFrame, endFrame, baked);
            duration = Math.max(duration, start + length);
            return;
        }
        if (motion.kind === 'anim') {
            if (target!.kind !== 'character') fail(`${label} 动作只能加给角色`);
            const animation = getDirectorCharacterAnimation(typeof motion.animationId === 'string' ? motion.animationId : null)
                ?? fail(`${label} 动作库里没有 ${String(motion.animationId)}`);
            const length = seconds(motion.durationSeconds ?? animation.durationSeconds, `${label}.durationSeconds`, 0.2, 120);
            const mode = motion.mode === 'loop' ? 'loop' : 'once';
            const startFrame = Math.round(start * fps);
            // 同一角色同一时刻只保留一个片段，后加的覆盖重叠部分。
            clips = clips.filter(c => c.objectId !== target!.id || c.startFrame + c.durationFrames <= startFrame || c.startFrame >= startFrame + Math.round(length * fps));
            clips.push({ id: `anim-${crypto.randomUUID()}`, objectId: target!.id, animationId: animation.id, name: animation.name,
                startFrame, durationFrames: Math.max(1, Math.round(length * fps)), sourceDurationSeconds: animation.durationSeconds, mode });
            duration = Math.max(duration, start + length);
            return;
        }
        fail(`${label}.kind 只能是 move 或 anim`);
    });
    timeline = { ...timeline, objectKeyframes, characterAnimationClips: clips, durationSeconds: Math.min(MAX_SECONDS, Math.ceil(duration)) };
    return { scene: { ...scene, timeline }, count: (raw as unknown[]).length };
}

/** 把一次回复整批应用到场景草稿上；任何一步失败都抛错，调用方不写入。 */
export function applyPrevisAgentReply(content: string, base: Director3DPersistedState): PrevisAgentResult {
    const data = extractPrevisJson(content);
    const reply = typeof data.reply === 'string' ? data.reply.trim().slice(0, 1200) : '';
    let scene = base;
    const created: string[] = [];
    const refs: BatchRefs = { byOp: [], created };
    const substitutions: string[] = [];
    const seated = new Set<string>();
    if (data.ops !== undefined) {
        if (!Array.isArray(data.ops) || data.ops.length > MAX_OPS) fail(`ops 需要 0-${MAX_OPS} 项`);
        (data.ops as unknown[]).forEach((rawOp, index) => {
            if (!isRecord(rawOp)) fail(`ops[${index}] 必须是对象`);
            const raw = rawOp as Raw;
            const normalized: { op: Raw; note?: string } = raw.op === 'sit' ? { op: sitOp(raw, scene, refs, index) } : normalizePropOp({ ...raw });
            const op = normalized.op;
            if (normalized.note) substitutions.push(normalized.note);
            if (op.id !== undefined) op.id = resolveRef(op.id, refs, `ops[${index}]`);
            if (raw.op === 'sit') seated.add(String(op.id));
            try {
                const result = applyDirectorAgentOps(scene, [op]);
                scene = op.op === 'reset' ? { ...defaultPrevisScene(), settings: result.scene.settings } : result.scene;
                created.push(...result.createdIds);
                refs.byOp[index] = result.createdIds[0];
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                fail(message.replace('ops[0]', `ops[${index}]`).replace(/^director_op_invalid: /, ''));
            }
        });
    }
    const snapped = snapLooseSitters(scene, seated);
    scene = snapped.scene;
    substitutions.push(...snapped.notes);
    const motions = applyMotions(scene, data.motions, refs);
    scene = motions.scene;
    let shots = 0;
    if (data.cameraPlans !== undefined) {
        if (!Array.isArray(data.cameraPlans)) fail('cameraPlans 必须是数组');
        const plans = (data.cameraPlans as unknown[]).map((plan, index) => {
            if (!isRecord(plan)) fail(`cameraPlans[${index}] 必须是对象`);
            const next = { ...(plan as Raw) };
            if (next.sourceCameraId !== undefined) next.sourceCameraId = resolveRef(next.sourceCameraId, refs, `cameraPlans[${index}]`);
            return next;
        });
        if (plans.length) {
            // 编排镜头需要一个起始机位；场景里没有机位时（比如本批 reset 或删掉了机位）先补一个，而不是整批失败。
            if (!scene.objects.some(o => o.kind === 'camera')) {
                const first = plans[0];
                const seed = applyDirectorAgentOps(scene, [{ op: 'add_camera', name: '机位 1',
                    ...(Array.isArray(first.position) ? { position: first.position } : { position: [6, 1.6, 8] }),
                    ...(Array.isArray(first.lookAt) ? { lookAt: first.lookAt } : { lookAt: [0, 1.2, 0] }) }]);
                scene = seed.scene;
                created.push(...seed.createdIds);
            }
            const start = data.shotStartSeconds === undefined ? shotsEndSeconds(scene) : seconds(data.shotStartSeconds, 'shotStartSeconds');
            const camerasBefore = new Set(scene.objects.filter(o => o.kind === 'camera').map(o => o.id));
            scene = applySmartCameraPlans(plans, scene, start);
            shots = plans.length;
            // 预演是一条线性镜头序列：每个镜头只对应自己的机位。生成镜头后，之前没有运镜关键帧的旧机位
            // （默认机位、补出来的起始机位）只是方案的起点，留着会在视口里多出一个机位，这里一并清掉。
            const keyedCameras = new Set((timelineOf(scene).keyframes ?? []).map(k => k.cameraId));
            const prunedObjects = scene.objects.filter(o => !(o.kind === 'camera' && camerasBefore.has(o.id) && !keyedCameras.has(o.id)));
            if (prunedObjects.length !== scene.objects.length) {
                const keptIds = new Set(prunedObjects.map(o => o.id));
                scene = { ...scene, objects: prunedObjects, shots: (scene.shots ?? []).filter(s => keptIds.has(s.cameraId)) };
            }
            // 有编排镜头后，时间线长度跟随实际内容，不留默认机位的空尾巴。
            const timeline = timelineOf(scene);
            scene = { ...scene, timeline: { ...timeline, durationSeconds: Math.min(MAX_SECONDS, Math.max(1, Math.ceil(contentEndSeconds(scene) * 10) / 10)) } };
        }
    }
    const opsCount = Array.isArray(data.ops) ? data.ops.length : 0;
    if (!opsCount && !motions.count && !shots && !reply) fail('回复里没有可执行的内容');
    return { scene, reply, substitutions, applied: { ops: opsCount, motions: motions.count, shots }, createdIds: created };
}

/** 注入给模型的场景快照，超过上限时截断对象列表并标记。 */
export function buildPrevisSceneContext(scene: Director3DPersistedState, limit = PREVIS_CONTEXT_LIMIT): string {
    const summary = summarizeDirectorScene(scene);
    const timeline = timelineOf(scene);
    const fps = timeline.fps || 24;
    const cameras = scene.objects.filter((o): o is CameraObject => o.kind === 'camera').map(c => ({
        id: c.id, name: c.name, startSeconds: Number(((c.inFrame ?? 0) / fps).toFixed(2)),
        endSeconds: typeof c.outFrame === 'number' ? Number((c.outFrame / fps).toFixed(2)) : null,
        keyframes: timeline.keyframes.filter(k => k.cameraId === c.id).length,
    }));
    const anims = (timeline.characterAnimationClips ?? []).map(c => ({ targetId: c.objectId, animationId: c.animationId,
        startSeconds: Number((c.startFrame / fps).toFixed(2)), durationSeconds: Number((c.durationFrames / fps).toFixed(2)) }));
    const movers = [...new Set((timeline.objectKeyframes ?? []).map(k => k.objectId))];
    const selected = scene.selectedId;
    // 座具附上座面高度和可坐人数，模型据此安排谁坐哪。
    let objects = summary.objects.map(o => {
        const spec = seatSpecOf(scene.objects.find(item => item.id === o.id));
        return spec ? { ...o, seat: { height: spec.height, slots: seatSlotCount(spec) } } : o;
    }) as typeof summary.objects;
    let truncated = false;
    const render = () => JSON.stringify({
        selectedId: selected, aspectRatio: summary.aspectRatio, durationSeconds: timeline.durationSeconds,
        shotsEndSeconds: Number(shotsEndSeconds(scene).toFixed(2)), settings: summary.settings,
        objects, ...(truncated ? { objectsTruncated: true, objectCount: summary.objects.length } : {}),
        shots: cameras, animations: anims, movingObjectIds: movers,
    });
    let text = render();
    while (text.length > limit && objects.length > 1) {
        truncated = true;
        objects = objects.slice(0, Math.max(1, Math.floor(objects.length * 0.75)));
        text = render();
    }
    return text;
}

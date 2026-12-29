import Zip from 'jszip';
import type { HistoryItem } from '../../types';
import type { MatteMedia } from '../imageMatte/imageMatte';
import { parseProcessDraft, resizeProcessImage, type ProcessImage } from '../gameImageProcess/gameImageProcess';
import { encodeGifFrames } from '../videoToGif/encodeGifFrames';

/** 标准 HD2D 角色：固定 64² 动作格。384×832 是日常动作，640×896 是武器动作。 */
export const CELL = 64;
export const HD2D_FPS = 8;
export const HD2D_SIZES = {
    standard: { id: 'standard', width: 384, height: 832, cols: 6, rows: 13, label: '标准动作' },
    weapon: { id: 'weapon', width: 640, height: 896, cols: 10, rows: 14, label: '武器动作' },
} as const;
export type Hd2dSizeId = keyof typeof HD2D_SIZES;
export type Hd2dAction = { label: string; row: number; column: number; frames: number };
export type Hd2dMatte = { mode: 'off' | 'chroma' | 'white' | 'black'; color: string; tolerance: number; quantize: boolean; colors: number };
export type Hd2dDraft = { size: Hd2dSizeId; description: string; reference?: MatteMedia; matte: Hd2dMatte; modelId: string; group: string; savedApiKeyId: string; resolution: string; resultId: string };
export type Hd2dRecipe = { draft: Hd2dDraft; original: MatteMedia; sheet: MatteMedia; prompt: string };
export type Hd2dAnimation = { name: string; label: string; fps: number; loop: boolean; frames: { x: number; y: number; width: number; height: number; duration: number }[] };
export type Hd2dAnimationData = { version: 1; image: { file: string; width: number; height: number }; pivot: { x: number; y: number }; animations: Hd2dAnimation[] };

type ClipRow = readonly [label: string, row: number, column: number, frames: number];
const clip = ([label, row, column, frames]: ClipRow): Hd2dAction => ({ label, row, column, frames });
const travel = (kind: string, row: number): ClipRow[] => ['朝下', '朝左', '朝上'].map((facing, step) => [`${kind} · ${facing}`, row + step, 0, 6] as const);
const DAILY: ClipRow[] = [
    ['待机', 5, 0, 6], ['攻击', 1, 0, 6], ['使用道具', 0, 4, 2], ['休息', 6, 0, 3],
    ...travel('奔跑', 7), ...travel('行走', 10),
];
const STILL_ROWS: Record<number, readonly string[]> = {
    0: ['受伤', '眩晕', '防御', '疲惫'],
    2: ['开心眨眼', '站立 · 朝下', '站立闭眼 · 朝下', '站立 · 朝上', '跳跃 · 朝下', '跳跃 · 朝上'],
    3: ['休息姿态一', '休息姿态二', '休息姿态二闭眼', '休息姿态三闭眼', '休息姿态一闭眼', '坐姿'],
    4: ['席地而坐', '说话一', '说话二', '倒地'],
};
const STILLS: ClipRow[] = Object.entries(STILL_ROWS).flatMap(([row, labels]) => labels.map((label, column) => [label, Number(row), column, 1] as const));
const WEAPON_NAMES = ['弓箭攻击', '匕首攻击', '重锤攻击', '长枪攻击', '长剑攻击', '闪避', '斧头准备', '弓箭准备', '匕首准备', '长枪准备', '长剑准备', '奔跑 · 左下', '奔跑 · 左上', '行走 · 左上'] as const;
const WEAPON_FRAMES = [9, 8, 10, 8, 8, 6, 3, 6, 6, 6, 6, 6, 6, 6] as const;
const WEAPON: ClipRow[] = WEAPON_NAMES.map((label, row) => [label, row, 0, WEAPON_FRAMES[row]]);

const clamp = (value: unknown, initial: number, low: number, high: number) => typeof value === 'number' && Number.isFinite(value) ? Math.max(low, Math.min(high, Math.round(value))) : initial;
const text = (value: unknown, initial = '') => typeof value === 'string' ? value : initial;
const keyColor = (mode: Hd2dMatte['mode'], color: string) => mode === 'white' ? '#ffffff' : mode === 'black' ? '#000000' : color;
const rgbOf = (color: string) => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));

export function sheetSpec(size: Hd2dSizeId) { return HD2D_SIZES[size] || HD2D_SIZES.standard; }
const wrapIndex = (index: number, count: number) => { const span = Math.max(1, count); return index - span * Math.floor(index / span); };
export function actionsFor(width: number, height: number): Hd2dAction[] {
    if (width === 384 && height === 832) return DAILY.map(clip);
    if (width === 640 && height === 896) return WEAPON.map(clip);
    return [];
}
export function actionsWithPoses(width: number, height: number): Hd2dAction[] {
    const moving = actionsFor(width, height);
    return width === 384 && height === 832 ? [...moving, ...STILLS.map(clip)] : moving;
}
export function frameRect(action: Hd2dAction, frameIndex: number) {
    const column = action.column + wrapIndex(frameIndex, action.frames);
    return { x: column * CELL, y: action.row * CELL, size: CELL, width: CELL, height: CELL };
}
export function actionAtFrame(actions: Hd2dAction[], index: number, pinnedAction?: number) {
    if (pinnedAction !== undefined && actions[pinnedAction]) return { action: pinnedAction, frame: wrapIndex(index, actions[pinnedAction].frames) };
    const ends = actions.reduce<number[]>((marks, action) => { marks.push((marks.at(-1) ?? 0) + Math.max(1, action.frames)); return marks; }, []);
    const at = wrapIndex(index, ends.at(-1) || 1);
    const action = Math.max(0, ends.findIndex(end => at < end));
    return { action, frame: at - (action > 0 ? ends[action - 1] : 0) };
}
export function hd2dRatio(size: Hd2dSizeId, supported: string[] = []) {
    const preferred = size === 'weapon' ? ['3:4', '2:3', '9:16', '1:1'] : ['9:16', '2:3', '3:4', '1:1'];
    return preferred.find(ratio => !supported.length || supported.includes(ratio)) || supported[0] || preferred[0];
}
export function hd2dPrompt(draft: Hd2dDraft) {
    const spec = sheetSpec(draft.size);
    const color = keyColor(draft.matte.mode, draft.matte.color);
    const rows = Array.from({ length: spec.rows }, (_, row) => {
        const cells = Array.from({ length: spec.cols }, () => '空白底色');
        for (const action of actionsWithPoses(spec.width, spec.height).filter(action => action.row === row)) {
            for (let frame = 0; frame < action.frames; frame += 1) cells[action.column + frame] = action.frames === 1 ? action.label : `${action.label} 第 ${frame + 1} 帧`;
        }
        return `第 ${row} 行：${cells.join('，')}`;
    });
    return [
        `绘制一张标准 HD2D 像素角色动作图集。整图严格按 ${spec.cols} 列 × ${spec.rows} 行排列，每格 ${CELL}×${CELL} 像素，目标尺寸 ${spec.width}×${spec.height}。`,
        draft.reference ? '附带的角色图只决定身份。保留轮廓、发型、服装、标志物和主配色，画成同一角色的像素动作；不要复制参考图的场景、边框和排版。' : '没有角色参考。按文字设计一个原创角色，不要借用常见成名角色。',
        `角色设定：${draft.description.trim() || '以参考图中的角色为准。'}`,
        '每个格子只放该动作的一帧。角色脚底对齐格子底边中心，头和武器留在格子内。同一角色、同一比例、硬边像素、有限配色。空白格不画任何内容。',
        draft.matte.mode === 'off' ? '保留角色周围干净的纯色空底，方便按底色去背。不要画地面、阴影、网格线、数字、文字、箭头或边框。' : `所有空白区域使用统一纯色 ${color}。角色尽量避开这个底色。不要画地面、阴影、网格线、数字、文字、箭头或边框。`,
        '动作表从第 0 行、第 0 列开始，必须按下面的格子画，不能自行换行或改帧数：',
        rows.join('\n'),
        '成图会在本地按最近邻对齐到精确像素后再切帧。不要输出多张图，不要输出九宫格说明图。',
    ].join('\n\n');
}
export function parseHd2dDraft(raw: string | null): Hd2dDraft {
    let value: Record<string, unknown> = {}; try { value = JSON.parse(raw || '{}') || {}; } catch { /* 空草稿 */ }
    const matte = (value.matte && typeof value.matte === 'object' ? value.matte : {}) as Record<string, unknown>;
    const mode = matte.mode === 'off' || matte.mode === 'white' || matte.mode === 'black' || matte.mode === 'chroma' ? matte.mode : 'chroma';
    return {
        size: value.size === 'weapon' ? 'weapon' : 'standard',
        description: text(value.description).slice(0, 2000),
        reference: parseProcessDraft(JSON.stringify({ source: value.reference })).source,
        matte: { mode, color: /^#[\da-f]{6}$/i.test(String(matte.color || '')) ? String(matte.color) : '#00ff00', tolerance: clamp(matte.tolerance, 32, 0, 120), quantize: matte.quantize === true, colors: clamp(matte.colors, 32, 2, 256) },
        modelId: text(value.modelId), group: text(value.group) === 'auto' ? '' : text(value.group), savedApiKeyId: text(value.savedApiKeyId), resolution: text(value.resolution, '1K'), resultId: text(value.resultId),
    };
}
export function hd2dProblem(draft: Hd2dDraft) { return !draft.reference && !draft.description.trim() ? '请填写角色描述，或添加一张参考图。' : ''; }
export function parseHd2dRecipe(value: unknown): Hd2dRecipe | null {
    const recipe = value as Hd2dRecipe;
    const original = parseProcessDraft(JSON.stringify({ source: recipe?.original })).source;
    const sheet = parseProcessDraft(JSON.stringify({ source: recipe?.sheet })).source;
    if (!recipe?.draft || !original || !sheet || !actionsFor(sheet.width, sheet.height).length) return null;
    return { draft: parseHd2dDraft(JSON.stringify(recipe.draft)), original, sheet, prompt: text(recipe.prompt).slice(0, 20000) };
}

export function removeKeyedBackground(image: ProcessImage, color: string, tolerance: number): ProcessImage {
    const key = rgbOf(color), limit = tolerance * tolerance, out = new Uint8ClampedArray(image.data);
    const dominant = key.indexOf(Math.max(...key));
    for (let i = 0; i < out.length; i += 4) {
        if (!out[i + 3]) continue;
        const distance = key.reduce((sum, value, channel) => sum + (out[i + channel] - value) ** 2, 0);
        if (distance <= limit) { out[i + 3] = 0; continue; }
        const cap = Math.max(...[0, 1, 2].filter(channel => channel !== dominant).map(channel => out[i + channel]));
        if (out[i + dominant] > cap) out[i + dominant] = Math.round(out[i + dominant] - (out[i + dominant] - cap) * 0.5);
    }
    return { ...image, data: out };
}
export function quantizePixels(image: ProcessImage, colors = 32): ProcessImage {
    const buckets = new Map<number, { r: number; g: number; b: number; n: number }>();
    for (let i = 0; i < image.data.length; i += 4) {
        if (!image.data[i + 3]) continue;
        const key = ((image.data[i] >> 3) << 10) | ((image.data[i + 1] >> 3) << 5) | (image.data[i + 2] >> 3);
        const entry = buckets.get(key) || { r: 0, g: 0, b: 0, n: 0 };
        entry.r += image.data[i]; entry.g += image.data[i + 1]; entry.b += image.data[i + 2]; entry.n += 1;
        buckets.set(key, entry);
    }
    const palette = [...buckets.values()].sort((a, b) => b.n - a.n).slice(0, Math.max(2, Math.min(256, colors))).map(entry => [Math.round(entry.r / entry.n), Math.round(entry.g / entry.n), Math.round(entry.b / entry.n)]);
    const out = new Uint8ClampedArray(image.data);
    if (!palette.length) return { ...image, data: out };
    for (let i = 0; i < out.length; i += 4) {
        if (!out[i + 3]) continue;
        let best = palette[0], bestDistance = Infinity;
        for (const color of palette) {
            const distance = (out[i] - color[0]) ** 2 + (out[i + 1] - color[1]) ** 2 + (out[i + 2] - color[2]) ** 2;
            if (distance < bestDistance) { bestDistance = distance; best = color; }
        }
        out[i] = best[0]; out[i + 1] = best[1]; out[i + 2] = best[2];
    }
    return { ...image, data: out };
}
export function composeHd2dSheet(source: ProcessImage, draft: Pick<Hd2dDraft, 'size' | 'matte'>): ProcessImage {
    const spec = sheetSpec(draft.size);
    if (!Number.isInteger(source.width) || !Number.isInteger(source.height) || source.width < 1 || source.height < 1 || source.width * source.height > 16777216 || source.data.length !== source.width * source.height * 4) throw new Error('图集原图尺寸无效或超过 1677 万像素。');
    let image = resizeProcessImage(source, spec.width, spec.height, false, true);
    if (draft.matte.mode !== 'off') image = removeKeyedBackground(image, keyColor(draft.matte.mode, draft.matte.color), draft.matte.tolerance);
    if (draft.matte.quantize) image = quantizePixels(image, draft.matte.colors);
    return image;
}
export function sliceFrame(image: ProcessImage, action: Hd2dAction, frameIndex: number): ProcessImage {
    const rect = frameRect(action, frameIndex);
    if (image.width < rect.x + CELL || image.height < rect.y + CELL || image.data.length !== image.width * image.height * 4) throw new Error('图集尺寸不足以切出这一帧。');
    const data = new Uint8ClampedArray(CELL * CELL * 4);
    for (let y = 0; y < CELL; y += 1) data.set(image.data.subarray(((rect.y + y) * image.width + rect.x) * 4, ((rect.y + y) * image.width + rect.x + CELL) * 4), y * CELL * 4);
    return { data, width: CELL, height: CELL };
}
export function actionGif(image: ProcessImage, action: Hd2dAction) {
    const frames = Array.from({ length: Math.max(1, action.frames) }, (_, frame) => sliceFrame(image, action, frame));
    return encodeGifFrames(frames, { width: CELL, height: CELL, delays: frames.map(() => Math.round(1000 / HD2D_FPS)), repeat: action.frames > 1 ? 0 : -1, scale: 2 });
}

export function buildAnimationData(width: number, height: number): Hd2dAnimationData {
    const actions = actionsWithPoses(width, height);
    if (!actions.length) throw new Error('Godot 导出只接受 384×832 或 640×896 的完整动作图。');
    return {
        version: 1,
        image: { file: 'character.png', width, height },
        pivot: { x: CELL / 2, y: CELL },
        animations: actions.map(action => ({
            name: action.label, label: action.label, fps: HD2D_FPS, loop: action.frames > 1,
            frames: Array.from({ length: action.frames }, (_, frame) => { const rect = frameRect(action, frame); return { x: rect.x, y: rect.y, width: CELL, height: CELL, duration: 1 / HD2D_FPS }; }),
        })),
    };
}
const quote = (value: string) => value.replace(/"/g, '\\"');
export function buildSpriteFramesTres(data: Hd2dAnimationData) {
    const regions: string[] = [];
    const clips = data.animations.map(anim => {
        const textures = anim.frames.map(frame => {
            const id = `AtlasTexture_${regions.length + 1}`;
            regions.push(`[sub_resource type="AtlasTexture" id="${id}"]\natlas = ExtResource("1")\nregion = Rect2(${frame.x}, ${frame.y}, ${frame.width}, ${frame.height})\n`);
            return `{\n"duration": ${anim.frames[0]?.duration ?? 1 / HD2D_FPS},\n"texture": SubResource("${id}")\n}`;
        });
        return `{\n"frames": [${textures.join(', ')}],\n"loop": ${anim.loop},\n"name": &"${quote(anim.name)}",\n"speed": ${anim.fps}.0\n}`;
    });
    return [`[gd_resource type="SpriteFrames" load_steps=${regions.length + 2} format=3]`, '', '[ext_resource type="Texture2D" path="res://character.png" id="1"]', '', ...regions, '[resource]', `animations = [${clips.join(', ')}]`, ''].join('\n');
}
function godotProject(firstAnimation: string, count: number, width: number, height: number, frames: string) {
    const name = quote(firstAnimation);
    return {
        'README.txt': [`标准 HD2D 角色 · Godot 4.3+ 示例项目`, '', `解压后导入 project.godot，按 F5。下拉框切换 ${count} 个动作，多帧按 ${HD2D_FPS} FPS 循环。`, `character.tscn 锚在格子底部中心。图集 ${width}×${height}，每帧 ${CELL}×${CELL}。`, ''].join('\n'),
        'project.godot': ['config_version=5', '', '[application]', 'config/name="标准 HD2D 角色"', 'run/main_scene="res://main.tscn"', 'config/features=PackedStringArray("4.3")', '', '[display]', 'window/size/viewport_width=512', 'window/size/viewport_height=512', 'window/stretch/mode="canvas_items"', '', '[rendering]', 'textures/canvas_textures/default_texture_filter=0', ''].join('\n'),
        'main.gd': ['extends Node2D', '', '@onready var character: AnimatedSprite2D = $Character', '', 'func _ready() -> void:', '\tvar names := character.sprite_frames.get_animation_names()', '\tvar option := OptionButton.new()', '\toption.position = Vector2(8, 8)', '\tfor anim in names:', '\t\toption.add_item(anim)', '\toption.item_selected.connect(func(i: int) -> void: character.play(names[i]))', '\tadd_child(option)', ''].join('\n'),
        'main.tscn': ['[gd_scene load_steps=2 format=3]', '', '[ext_resource type="PackedScene" path="res://character.tscn" id="1"]', '', '[node name="Main" type="Node2D"]', '', '[node name="Character" parent="." instance=ExtResource("1")]', 'position = Vector2(256, 400)', ''].join('\n'),
        'character.tscn': ['[gd_scene load_steps=3 format=3]', '', '[ext_resource type="SpriteFrames" path="res://character_frames.tres" id="1"]', '', '[node name="Character" type="AnimatedSprite2D"]', 'texture_filter = 1', 'sprite_frames = ExtResource("1")', `animation = &"${name}"`, `autoplay = "${name}"`, 'offset = Vector2(0, -32)', ''].join('\n'),
        'character_frames.tres': frames,
    };
}
export async function buildGodotZip(png: Blob, width: number, height: number) {
    const data = buildAnimationData(width, height);
    const zip = new Zip();
    for (const [name, body] of Object.entries(godotProject(data.animations[0]?.name || '待机', data.animations.length, width, height, buildSpriteFramesTres(data)))) zip.file(name, body);
    zip.file('animations.json', JSON.stringify(data));
    zip.file('character.png', await png.arrayBuffer());
    return zip.generateAsync({ type: 'blob' });
}
export function hd2dSheetItem(item: HistoryItem): HistoryItem {
    const media = item.hd2dCharacter?.sheet;
    if (!media) return item;
    return { ...item, url: media.url, originalUrl: media.url || undefined, _assetId: media.assetId, thumbnailUrl: media.thumbnailUrl, width: media.width, height: media.height, _ossRemoteUrl: media.assetId ? undefined : media.url, _ossThumbnailUrl: media.assetId ? undefined : media.thumbnailUrl, _globalOssUrlOnly: !media.assetId, ossUploaded: !media.assetId };
}

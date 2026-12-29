import type { ApiConfig } from '../../config/api.types';
import type { HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { loadLocalImage, localImageBlob } from '../localEdit/localEditRuntime';
import { directionPixelBounds, type DirectionMedia } from '../eightDirections/eightDirections';
import { CHARACTER_ACTIONS, actionPages, actionFrameLayout, actionPrompt, type ActionDraft, type CharacterAction } from './characterActions';
import { actionPoseUrl } from './characterActionPoses';
import { actionSourceFrameRects, clearActionBackground } from './characterActionFrames';

const canvas = (width: number, height = width) => Object.assign(document.createElement('canvas'), { width, height });
export async function generateActionFrames(action: CharacterAction, draft: ActionDraft, config: ApiConfig, run: EditImageRunner,
    valid: () => boolean, onProgress: (progress: number) => void, onTaskId: (id: string) => void) {
    const layout = actionFrameLayout(action, draft.cellSize), sheet = canvas(layout.columns * draft.cellSize, layout.rows * draft.cellSize);
    const context = sheet.getContext('2d')!;
    const check = () => { if (!valid()) throw new Error('已停止生成，已完成的动作仍保留在历史中。'); };
    check();
    let identity = draft.reference ? await loadLocalImage(draft.reference) : null, anchor: HTMLCanvasElement | null = null;
    check();
    const poseUrl = actionPoseUrl(action), pose = poseUrl ? await loadLocalImage({ url: poseUrl }) : null;
    check();
    const pages = actionPages(action), prompts: string[] = [];
    if (draft.background === 'color') { context.fillStyle = draft.color; context.fillRect(0, 0, sheet.width, sheet.height); }
    for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
        check();
        const page = pages[pageIndex], blank = canvas(page.grid * draft.cellSize);
        blank.getContext('2d')!.fillStyle = draft.color; blank.getContext('2d')!.fillRect(0, 0, blank.width, blank.height);
        const prompt = actionPrompt(action, draft, page, Boolean(identity)); prompts.push(prompt);
        const guide = canvas(page.grid * 80), guideContext = guide.getContext('2d')!;
        guideContext.fillStyle = draft.color; guideContext.fillRect(0, 0, guide.width, guide.height);
        if (pose) page.counts.forEach((count, direction) => {
            for (let frame = 0; frame < count; frame++) {
                const poseIndex = Math.round((page.start + frame) / Math.max(1, action.frames[direction] - 1) * Math.max(0, (action.poseFrames || 1) - 1));
                const sourceWidth = pose.width / (action.poseFrames || 1);
                guideContext.drawImage(pose, poseIndex * sourceWidth, 0, sourceWidth, pose.height,
                    frame % page.columns * 80, (direction * page.blockRows + Math.floor(frame / page.columns)) * 80, 80, 80);
            }
        });
        let receiving = true;
        let urls: string[] | null;
        try {
            urls = await run((identity || blank).toDataURL('image/png'), prompt, { ...config }, '1:1', draft.resolution, {
                rawPrompt: true, platformGroup: draft.group, savedApiKeyId: draft.savedApiKeyId || undefined,
                refImages: pose ? [guide.toDataURL('image/png')] : [],
                sourceSettings: { gptImageOutputFormat: 'png', gptImageBackground: 'opaque' },
                onRemoteTaskId: onTaskId, onProgress: value => { if (receiving && valid()) onProgress((pageIndex + Math.min(90, Math.max(0, value)) / 100) / pages.length * 94); },
            });
        } finally { receiving = false; blank.width = blank.height = guide.width = guide.height = 1; }
        check();
        if (!urls?.[0]) throw new Error('模型没有返回图片，角色设置和已完成动作已保留。');
        const image = await loadLocalImage({ url: urls[0] }); check();
        if (Math.abs(image.width / image.height - 1) > .03) throw new Error('模型未返回方形帧图，已停止切帧。请检查模型的 1:1 比例设置。');
        const imageContext = image.getContext('2d', { willReadFrequently: true })!, imagePixels = imageContext.getImageData(0, 0, image.width, image.height);
        clearActionBackground(imagePixels.data, image.width, image.height, [1, 3, 5].map(offset => parseInt(draft.color.slice(offset, offset + 2), 16)));
        imageContext.putImageData(imagePixels, 0, 0);
        const sourceFrames = actionSourceFrameRects(imagePixels.data, image.width, image.height, page);
        for (let direction = 0; direction < page.counts.length; direction++) for (let frame = 0; frame < page.counts[direction]; frame++) {
            const rect = sourceFrames[direction][frame], cell = canvas(draft.cellSize), ctx = cell.getContext('2d', { willReadFrequently: true })!;
            ctx.imageSmoothingEnabled = draft.style !== 'pixel';
            const scale = Math.min(cell.width / rect.width, cell.height / rect.height), w = rect.width * scale, h = rect.height * scale;
            ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height, (cell.width - w) / 2, (cell.height - h) / 2, w, h);
            const pixels = ctx.getImageData(0, 0, cell.width, cell.height);
            const bounds = directionPixelBounds(pixels.data, cell.width, cell.height);
            if (!bounds || bounds.count / (cell.width * cell.height) < .003) throw new Error(`「${action.name}」第 ${direction + 1} 个方向第 ${page.start + frame + 1} 帧为空，已保留之前的动作。`);
            const target = layout.frames[direction][page.start + frame]; context.drawImage(cell, target.x, target.y);
            if (!anchor) { anchor = cell; if (!identity) identity = anchor; }
            else cell.width = cell.height = 1;
        }
        image.width = image.height = 1;
        onProgress((pageIndex + 1) / pages.length * 94);
        await new Promise(resolve => setTimeout(resolve, 0)); check();
    }
    if (pose) pose.width = pose.height = 1;
    return { sheet, anchor: anchor!, layout, prompt: prompts.join('\n\n—— 下一页 ——\n\n') };
}

export async function actionArchive(items: HistoryItem[]) {
    const { default: JSZip } = await import('jszip'), archive = new JSZip();
    const animations: unknown[] = [], resources: string[] = [], godotAnimations: string[] = [];
    let nextResource = 0;
    for (let index = 0; index < items.length; index++) {
        const item = items[index], recipe = item.characterActions!;
        const media: DirectionMedia = { url: item.originalUrl || item._ossRemoteUrl || item.url, assetId: item._assetId };
        const image = await loadLocalImage(media), name = `${recipe.actionId}-${index}`;
        archive.file(`sprites/${name}.png`, await localImageBlob(image)); image.width = image.height = 1;
        recipe.frames.forEach((frames, direction) => {
            const frameIds = frames.map(rect => {
                const id = `frame_${nextResource++}`;
                resources.push(`[sub_resource type="AtlasTexture" id="${id}"]\natlas = ExtResource("image_${index}")\nregion = Rect2(${rect.x}, ${rect.y}, ${rect.width}, ${rect.height})`);
                return `{ "duration": 1.0, "texture": SubResource("${id}") }`;
            });
            const actionName = `${recipe.actionId}_${['front', 'right', 'back'][direction]}`;
            const action = { name: actionName, label: CHARACTER_ACTIONS.find(action => action.id === recipe.actionId)?.name,
                image: `sprites/${name}.png`, fps: recipe.draft.fps, loop: CHARACTER_ACTIONS.find(action => action.id === recipe.actionId)?.loop || false, frames };
            animations.push(action);
            godotAnimations.push(`{ "name": &"${actionName}", "loop": ${CHARACTER_ACTIONS.find(action => action.id === recipe.actionId)?.loop || false}, "speed": ${recipe.draft.fps}.0, "frames": [${frameIds.join(', ')}] }`);
        });
    }
    archive.file('animations.json', JSON.stringify({ version: 1, origin: 'top-left', animations }, null, 2));
    const images = items.map((item, index) => `[ext_resource type="Texture2D" path="res://sprites/${item.characterActions!.actionId}-${index}.png" id="image_${index}"]`);
    archive.file('character_frames.tres', `[gd_resource type="SpriteFrames" load_steps=${1 + images.length + resources.length} format=3]\n\n${images.join('\n')}\n\n${resources.join('\n\n')}\n\n[resource]\nanimations = [${godotAnimations.join(',\n')}]\n`);
    const firstAnimation = `${items[0].characterActions!.actionId}_front`;
    archive.file('character.tscn', `[gd_scene load_steps=2 format=3]\n[ext_resource type="SpriteFrames" path="res://character_frames.tres" id="1"]\n[node name="Character" type="AnimatedSprite2D"]\nposition = Vector2(320, 240)\nsprite_frames = ExtResource("1")\nanimation = &"${firstAnimation}"\nautoplay = "${firstAnimation}"\n`);
    archive.file('project.godot', 'config_version=5\n[application]\nconfig/name="Atelier Character Actions"\nrun/main_scene="res://character.tscn"\n[display]\nwindow/size/viewport_width=640\nwindow/size/viewport_height=480\n[rendering]\ntextures/canvas_textures/default_texture_filter=0\n');
    return archive.generateAsync({ type: 'blob' });
}

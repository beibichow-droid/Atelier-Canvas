import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, HistoryItem } from '../../types';
import { buildStudioGenerationRound, studioGenerationDraft, studioGenerationOptions } from '../../app/studioShell/studioGeneration';
import { PLATFORM_GROUP_AUTO } from '../../utils/platformGroupTokens';

export const SCENE_VIEWS = [
    { id: 'front', label: '正视角', hint: '俯视地图 · 建筑正向', example: '临河的中式小镇，青瓦木屋、石板路、水井与菜园，清晨薄雾。',
        direction: '采用 top-down 俯视地图构图，建筑立面统一朝向画面下方，道路与建筑轴线保持正交。用屋顶、地面和物件组织全景，不使用仰视或斜向等距构图。' },
    { id: 'isometric', label: '45°', hint: '等距地图 · 统一朝向', example: '林间的冒险者营地，木屋、铁匠铺、篝火与溪流，用小路连接。',
        direction: '采用 45° 等距俯视构图，建筑和道路共享一致的斜向坐标轴，平行线不向消失点收敛。地面延伸至画面边缘，不绘制天空、地平线或山体，避免悬空的小岛底座。' },
    { id: 'terraria', label: '泰拉', hint: '横版探索 · 地表剖面', example: '森林地表下连接发光矿洞，草坡、树根、石层、矿脉与地下水潭。',
        direction: '采用 2D 横版探索游戏的严格侧视剖面。地表与地下土石层形成连续结构，展示洞穴、矿脉和可通行的平台；地形轮廓便于辨认，通道留有活动空间。不要改成俯视地图或等距立体场景。' },
    { id: 'arcade', label: '街机', hint: '横版关卡 · 视差层次', example: '雨夜霓虹港口，潮湿码头、集装箱、蒸汽管道与远处的城市灯光。',
        direction: '采用 2D 横版动作关卡的侧视构图，建筑正对镜头，形成从左到右的行进路线。远景用简化地标建立氛围，中景放置清晰的道路与障碍，前景用少量栏杆或管线增强纵深，三层保持可辨识的视差关系。' },
] as const;
export const SCENE_STYLES = [
    { id: 'pixel', label: '像素', instruction: '统一为 pixel art 像素美术。使用清晰像素簇、稳定的像素尺度与有限色阶；避免模糊边缘、照片纹理和混杂画风。' },
    { id: 'cartoon', label: '卡通', instruction: '统一为卡通插画。轮廓流畅，形体概括，色彩与明暗简洁；不要点阵、像素块或低分辨率像素质感。' },
    { id: 'realistic', label: '写实', instruction: '统一为写实游戏环境美术。材质可信，光照自然，空间关系清晰；不要点阵、像素块或卡通描边。' },
] as const;
export type SceneDraft = {
    view: typeof SCENE_VIEWS[number]['id']; style: typeof SCENE_STYLES[number]['id'];
    description: string; model: string; ratio: string; resolution: string; count: number; platformGroup: string;
};
export type SceneRecipe = { draft: SceneDraft; batchId: string };
export const SCENE_DEFAULTS: SceneDraft = { view: 'front', style: 'pixel', description: '', model: '', ratio: '16:9', resolution: '1K', count: 1, platformGroup: PLATFORM_GROUP_AUTO };

export function parseSceneDraft(raw: string | null): SceneDraft {
    try {
        const value = JSON.parse(raw || 'null');
        if (!value || typeof value !== 'object') return { ...SCENE_DEFAULTS };
        const text = (key: keyof SceneDraft) => typeof value[key] === 'string' ? value[key] : SCENE_DEFAULTS[key];
        return {
            view: SCENE_VIEWS.some(v => v.id === value.view) ? value.view : 'front',
            style: SCENE_STYLES.some(v => v.id === value.style) ? value.style : 'pixel',
            description: String(text('description')).slice(0, 4000), model: String(text('model')),
            ratio: String(text('ratio')), resolution: String(text('resolution')), platformGroup: String(text('platformGroup')),
            count: Number.isInteger(value.count) ? Math.max(1, Math.min(8, value.count)) : 1,
        };
    } catch { return { ...SCENE_DEFAULTS }; }
}

/** Compose independent camera/style instructions without rewriting the user's scene description. */
export function scenePrompt(draft: SceneDraft): string {
    const view = SCENE_VIEWS.find(v => v.id === draft.view)!;
    const style = SCENE_STYLES.find(v => v.id === draft.style)!;
    return [
        '制作一张完整的游戏场景环境图，以以下视角与美术规范为准。',
        `镜头与布局：${view.direction}`,
        `美术风格：${style.instruction}`,
        '共同要求：不出现人物、角色、UI、文字、水印或边框；场景物件比例协调，光源统一，重要路线清楚，细节不要遮住可通行区域。',
        `场景内容：\n${draft.description.trim()}`,
        '若场景描述中的画风或镜头要求与以上设置冲突，以所选视角和美术风格为准；保留描述中的环境、物件与氛围。',
    ].join('\n\n');
}

export function sceneModelDraft(draft: SceneDraft, model: ApiConfig): SceneDraft {
    const options = studioGenerationOptions(model);
    const pick = (value: string, values: string[]) => values.includes(value) ? value : values[0] || '';
    return { ...draft, model: model.id, ratio: pick(draft.ratio, options.ratios), resolution: pick(draft.resolution, options.resolutions) };
}

export function buildSceneNodes(draft: SceneDraft, model: ApiConfig, id = () => crypto.randomUUID()): CanvasNode[] {
    if (!draft.description.trim()) throw new Error('先描述你想生成的场景。');
    if (!Number.isInteger(draft.count) || draft.count < 1 || draft.count > 8) throw new Error('每次可生成 1–8 张。');
    const snapshot = { ...draft }, batchId = id();
    const generation = { ...studioGenerationDraft(model), ...snapshot, kind: 'image' as const, prompt: scenePrompt(snapshot), count: 1, references: [] };
    return Array.from({ length: snapshot.count }, () => {
        const node = buildStudioGenerationRound({ draft: generation, model, nodes: [], sessionId: batchId, id }).nodes[0];
        return { ...node, nodeName: `场景生成 · ${SCENE_VIEWS.find(v => v.id === snapshot.view)!.label}`,
            settings: { ...node.settings, sceneGeneration: { draft: snapshot, batchId } satisfies SceneRecipe } };
    });
}

export function sceneRecipe(node: CanvasNode): SceneRecipe | undefined {
    return node.settings?.sceneGeneration as SceneRecipe | undefined;
}

/** Annotate the shared generator's own history; never create a second result or store credentials. */
export function tagSceneHistory(items: HistoryItem[], recipes: ReadonlyMap<string, SceneRecipe>): HistoryItem[] {
    let changed = false;
    const tagged = items.map(item => {
        const recipe = recipes.get(item.sourceNodeId || '');
        if (!recipe || item.studioTool === 'scene-generation' && item.sceneGeneration === recipe) return item;
        changed = true;
        return { ...item, studioTool: 'scene-generation' as const, sceneGeneration: recipe };
    });
    return changed ? tagged : items;
}

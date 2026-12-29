import type { ApiConfig } from '../../config/api.types';
import { studioGenerationOptions } from '../../app/studioShell/studioGeneration';
import { PLATFORM_GROUP_AUTO } from '../../utils/platformGroupTokens';

export const INTERIOR_TOOLS = [
    { id: 'interior-render', label: '一键渲染', description: '保留空间结构，调整材质、陈设与室内外光影。' },
    { id: 'interior-style', label: '风格迁移', description: '参考另一张图的材质与配色，保留原图的空间布局。' },
    { id: 'interior-lighting', label: '光线优化', description: '调整光线方向与强度，保持家具、材质和构图。' },
    { id: 'interior-outdoor', label: '室外转绘', description: '保留建筑设计与机位，将效果图转成真实建筑摄影。' },
] as const;
export const OUTDOOR_TOOLS = [
    { id: 'interior-outdoor', label: '室外转绘', description: '保留建筑设计与机位，将效果图转成真实建筑摄影。' },
    { id: 'outdoor-landscape', label: '景观改造', description: '参考景观风格，调整铺装、植物与庭院，保留建筑与地形。' },
    { id: 'outdoor-renovation', label: '旧房改造', description: '参考改造方案更新外立面，保留层数、结构与门窗洞口。' },
    { id: 'outdoor-material', label: '材质优化', description: '控制重绘强度，精修材质并按原图尺寸放大。' },
    { id: 'outdoor-render', label: '室外渲染', description: '调整人物、动态模糊、灯光、天气与远景，保留建筑设计。' },
    { id: 'outdoor-style', label: '建筑风格迁移', description: '参考建筑的材料、色彩与细部，保持原有建筑几何。' },
    { id: 'outdoor-entrance', label: '门头改造', description: '参考门头设计，更新招牌、材质和灯光，保留入口与通道。' },
] as const;
// Keep the existing outdoor ID and storage keys so saved drafts and history still open.
export const DESIGN_TOOLS = [...INTERIOR_TOOLS.filter(tool => tool.id !== 'interior-outdoor'), ...OUTDOOR_TOOLS];
export type InteriorToolId = typeof DESIGN_TOOLS[number]['id'];
export type InteriorMedia = { name: string; url: string; assetId?: string; width: number; height: number };
export type InteriorDraft = {
    source: InteriorMedia | null; reference: InteriorMedia | null; prompt: string;
    addFixture: boolean; addPerson: boolean; closedSpace: boolean; interiorLight: boolean; colorRef: boolean; autoPrompt: boolean; motionBlur: boolean;
    weather: string; time: string; exterior: string; filter: string; strength: number; scale: number;
    colorTemp: string; environment: string; distance: string;
    model: string; ratio: string; resolution: string; platformGroup: string;
};
export type InteriorRecipe = { tool: InteriorToolId; draft: InteriorDraft };
export const INTERIOR_DRAFT_KEY = 'qiaodoumayi_interior_design_v1';

export const INTERIOR_OPTIONS = {
    weather: [
        { value: 'sunny', label: '晴天', prompt: '晴朗天气，自然天光明亮，材质反射清晰' },
        { value: 'overcast', label: '阴天', prompt: '阴天的柔和漫射光，低反差，阴影过渡细腻' },
        { value: 'rainy', label: '雨天', prompt: '雨天，现有窗外细雨与湿润反射，室内光线偏冷' },
        { value: 'snowy', label: '雪天', prompt: '雪天的冷白环境光，现有窗外可见积雪，曝光自然' },
        { value: 'foggy', label: '雾天', prompt: '薄雾天气，远景对比柔和，空间层次清晰' },
    ],
    time: [
        { value: 'noon', label: '正午（无直射）', prompt: '正午，以明亮的漫射天光照明，无直射太阳与硬光斑' },
        { value: 'morning', label: '清晨', prompt: '清晨低角度侧光，长阴影与清透的空气感' },
        { value: 'dusk', label: '黄昏', prompt: '黄昏的金色侧光，温暖细腻的明暗过渡' },
        { value: 'night', label: '夜晚', prompt: '夜晚的深蓝环境光，保留可读的暗部细节' },
    ],
    exterior: [
        { value: 'none', label: '无', prompt: '现有窗外保持简洁，不额外编造外景' },
        { value: 'courtyard', label: '庭院', prompt: '仅在原有开口内呈现安静庭院、绿植与铺装' },
        { value: 'city', label: '城市街景', prompt: '仅在原有开口内呈现城市街景与自然的远近层次' },
        { value: 'forest', label: '自然山林', prompt: '仅在原有开口内呈现层次分明的自然山林' },
        { value: 'sea', label: '海景', prompt: '仅在原有开口内呈现连续的海面与海平线' },
    ],
    filter: [
        { value: 'none', label: '无', prompt: '自然色彩与真实白平衡，不叠加滤镜' },
        { value: 'film', label: '胶片', prompt: '细腻的胶片颗粒与柔和的高光宽容度' },
        { value: 'mono', label: '黑白', prompt: '黑白建筑摄影，丰富的灰阶与明暗层次' },
        { value: 'warm', label: '暖调', prompt: '温暖而克制的整体白平衡，不替换原有材质' },
        { value: 'cool', label: '冷调', prompt: '清冷干净的整体白平衡，不替换原有材质' },
    ],
};

export const OUTDOOR_OPTIONS = {
    colorTemp: [
        { value: '2700k', label: '2700K', prompt: '人工照明约 2700K，暖黄偏琥珀，冷暖对比克制' },
        { value: '3000k', label: '3000K', prompt: '人工照明约 3000K，暖白色，窗内灯光舒适自然' },
        { value: '4000k', label: '4000K', prompt: '人工照明约 4000K，中性白，不偏黄不偏蓝' },
        { value: '5000k', label: '5000K', prompt: '人工照明约 5000K，干净的偏冷白光' },
        { value: '6500k', label: '6500K', prompt: '人工照明约 6500K，接近日光的冷白色' },
    ],
    weather: [
        { value: 'sunny', label: '晴天', prompt: '晴朗天气，立面受光清楚，自然反射真实' },
        { value: 'overcast', label: '阴天', prompt: '阴天的柔和漫射光，低反差，没有硬阴影' },
        { value: 'rainy', label: '雨天', prompt: '雨天，地面湿润反射与玻璃雨痕自然，空气偏冷' },
        { value: 'snowy', label: '雪天', prompt: '雪天，屋面与场地适量积雪，冷白环境光曝光自然' },
        { value: 'foggy', label: '雾天', prompt: '薄雾天气，远景对比降低，建筑主体仍清晰可辨' },
    ],
    time: [
        { value: 'morning', label: '清晨', prompt: '清晨时段，空气清透，天光略冷' },
        { value: 'noon', label: '正午', prompt: '正午时段，环境亮度充足，立面明暗关系自然' },
        { value: 'dusk', label: '黄昏', prompt: '黄昏时段，天光温暖，明暗过渡柔和' },
        { value: 'night', label: '夜晚', prompt: '夜晚时段，深蓝环境光，立面与场地暗部保留层次' },
    ],
    environment: [
        { value: 'none', label: '无', prompt: '近景保留原有场地环境，不额外增加周边配景' },
        { value: 'urban', label: '城市', prompt: '周边为真实城市街道与建筑，尺度和透视协调' },
        { value: 'nature', label: '自然', prompt: '周边为自然树木与地形，场地边界衔接自然' },
        { value: 'community', label: '社区', prompt: '周边为社区绿化、铺装与活动设施，生活氛围克制' },
        { value: 'commercial', label: '商业街', prompt: '周边为商业街道，街景尺度真实，配景不过度抢眼' },
    ],
    distance: [
        { value: 'none', label: '无', prompt: '不额外虚构远景，保留原有背景' },
        { value: 'city', label: '城市天际线', prompt: '远处为低对比的城市天际线，不遮挡主体' },
        { value: 'mountain', label: '山景', prompt: '远处为自然山体，空气透视和层次清晰' },
        { value: 'sea', label: '海景', prompt: '远处为海面与连续海平线，反射自然' },
        { value: 'forest', label: '树林', prompt: '远处为层次自然的树林，避免重复树冠' },
    ],
};

export function designNeedsReference(tool: InteriorToolId): boolean {
    return ['interior-style', 'outdoor-landscape', 'outdoor-renovation', 'outdoor-style', 'outdoor-entrance'].includes(tool);
}

export function designHasPrompt(tool: InteriorToolId): boolean {
    return tool !== 'outdoor-renovation' && tool !== 'outdoor-material';
}

export function materialOutputSize(draft: InteriorDraft) {
    const factor = draft.scale > 1.7 ? 2 : draft.scale > 1.3 ? 1.5 : 1;
    return draft.source ? { width: Math.round(draft.source.width * factor), height: Math.round(draft.source.height * factor), factor } : null;
}

export function interiorDraft(tool: InteriorToolId): InteriorDraft {
    const outdoorRender = tool === 'outdoor-render';
    return { source: null, reference: null, prompt: tool === 'interior-lighting' ? '正午的柔和阳光透过现有窗户洒在地面与墙面上，明暗层次细腻。' : '',
        addFixture: false, addPerson: outdoorRender, closedSpace: false, interiorLight: outdoorRender, colorRef: false, autoPrompt: true, motionBlur: outdoorRender,
        weather: outdoorRender ? 'overcast' : 'sunny', time: outdoorRender ? 'morning' : 'noon', exterior: 'none', filter: 'none', strength: tool === 'outdoor-material' ? .5 : 1, scale: 1,
        colorTemp: '3000k', environment: 'none', distance: 'none',
        model: '', ratio: 'Auto', resolution: '2K', platformGroup: PLATFORM_GROUP_AUTO };
}

export function parseInteriorDraft(tool: InteriorToolId, raw: unknown): InteriorDraft {
    const draft = interiorDraft(tool);
    if (!raw || typeof raw !== 'object') return draft;
    const input = raw as Record<string, unknown>;
    for (const key of ['addFixture', 'addPerson', 'closedSpace', 'interiorLight', 'colorRef', 'autoPrompt', 'motionBlur'] as const) {
        if (typeof input[key] === 'boolean') draft[key] = input[key];
    }
    const optionSets = { ...INTERIOR_OPTIONS, ...OUTDOOR_OPTIONS };
    for (const key of ['weather', 'time', 'exterior', 'filter', 'colorTemp', 'environment', 'distance'] as const) {
        if (optionSets[key].some(option => option.value === input[key])) draft[key] = input[key] as string;
    }
    for (const key of ['prompt', 'model', 'ratio', 'resolution', 'platformGroup'] as const) {
        if (typeof input[key] === 'string') draft[key] = input[key].slice(0, key === 'prompt' ? 1200 : 200);
    }
    if (typeof input.strength === 'number' && Number.isFinite(input.strength)) draft.strength = Math.round(Math.min(1, Math.max(0, input.strength)) * 100) / 100;
    if (typeof input.scale === 'number' && Number.isFinite(input.scale)) draft.scale = Math.round(Math.min(2, Math.max(0, input.scale)) * 10) / 10;
    for (const key of ['source', 'reference'] as const) {
        const media = input[key] as InteriorMedia | undefined;
        if (media && typeof media.name === 'string' && typeof media.url === 'string'
            && (typeof media.assetId === 'string' && !!media.assetId || /^https?:\/\//i.test(media.url))
            && Number.isFinite(media.width) && media.width > 0 && Number.isFinite(media.height) && media.height > 0) {
            draft[key] = { name: media.name.slice(0, 240), url: /^https?:\/\//i.test(media.url) ? media.url : '',
                assetId: typeof media.assetId === 'string' ? media.assetId : undefined, width: media.width, height: media.height };
        }
    }
    return draft;
}

export function interiorModelDraft(draft: InteriorDraft, model: ApiConfig): InteriorDraft {
    const options = studioGenerationOptions(model);
    const pick = (values: string[], current: string) => values.includes(current) ? current : values[0] || current;
    return { ...draft, model: model.id, ratio: pick(options.ratios, draft.ratio), resolution: pick(options.resolutions, draft.resolution),
        platformGroup: draft.model === model.id ? draft.platformGroup : PLATFORM_GROUP_AUTO };
}

export function interiorProblem(tool: InteriorToolId, draft: InteriorDraft): string {
    if (!draft.source) return '请先添加原始图。';
    if (designNeedsReference(tool) && !draft.reference) return tool === 'interior-style' ? '请添加风格参考图。' : '请添加参考图。';
    if (designNeedsReference(tool) && (draft.source.assetId && draft.source.assetId === draft.reference?.assetId
        || draft.source.url && draft.source.url === draft.reference?.url)) return '请使用另一张图片作为参考。';
    const size = tool === 'outdoor-material' ? materialOutputSize(draft) : null;
    if (size && size.width * size.height > 16_777_216) return '放大后超过 1600 万像素，请降低放大系数或缩小原始图。';
    return '';
}

export function interiorPrompt(tool: InteriorToolId, input: InteriorDraft): string {
    const d = parseInteriorDraft(tool, input), parts: string[] = [];
    const closed = '保持封闭空间，不增加或扩大门窗，不引入天空、庭院或街道等室外元素。';
    if (tool === 'interior-render') {
        parts.push('以第一张输入图为几何依据，完成真实感室内渲染。保持墙体、门窗、天花、地面、原有家具的位置与比例，以及相机机位和透视。',
            d.addFixture ? '可在空余位置适量补充灯具与软装，风格协调，不遮挡通道或主要界面。' : '不增加家具、灯具或陈设。',
            d.addPerson ? '加入一至两位自然活动的人物作为尺度参照，人物不遮挡空间主体。' : '画面中不出现人物。',
            d.closedSpace ? closed : '保留原有门窗开口与室内外关系。',
            d.interiorLight ? '开启原有室内灯具，人工光与环境光协调，亮度舒适。' : '室内灯具保持关闭，仅用自然光与环境光照明。');
        for (const key of ['weather', 'time', 'exterior', 'filter'] as const) {
            if (key === 'exterior' && d.closedSpace) continue;
            // Weather must not invent windows or outdoors when the enclosure is locked.
            if (key === 'weather' && d.closedSpace) { parts.push('天气只影响间接环境光，不呈现外景。'); continue; }
            parts.push(INTERIOR_OPTIONS[key].find(option => option.value === d[key])!.prompt + '。');
        }
    } else if (tool === 'interior-style') {
        parts.push('第一张输入图是原始空间，第二张输入图是风格参考。仅以第一张图确定建筑结构、家具位置、空间比例、相机与透视；第二张图仅提供材质、色彩和光照风格，不搬入其中的家具或户型。',
            d.closedSpace ? closed : '保留原始空间的门窗开口与室内外关系。',
            d.autoPrompt ? '从第二张图提取主辅色、木石金属织物的材质关系、表面光泽与光线软硬，协调应用于原始空间。' : '参考第二张图并以用户补充描述为风格重点，避免扩展用户未描述的设计元素。');
    } else if (tool === 'interior-lighting') {
        parts.push('仅优化第一张图的光照、曝光、阴影与反射。保持结构、家具、材质固有色、构图与机位，不新增或移除物体。',
            d.closedSpace ? closed : '保留原有门窗与光线进入空间的路径。',
            d.colorRef ? '锁定原图主色与白平衡，只调整照度和明暗层次。' : '允许随光照微调白平衡与色温，材质固有色保持一致。',
            d.strength <= .25 ? '轻微优化：只校正曝光与局部对比，保留原光线方向与氛围。'
                : d.strength <= .6 ? '中度优化：调整主光与阴影关系，增强材质层次，保留原场景氛围。'
                    : '强力优化：重塑主光方向、窗光投射与接触阴影，明显增强空间层次，避免过曝或死黑。',
            `优化强度为 ${d.strength.toFixed(2)}（0 为最轻，1 为最强）。`);
    } else if (tool === 'outdoor-render') {
        parts.push('以第一张输入图为几何依据，完成室外建筑渲染。保持建筑体量、层数、立面比例、开窗位置、入口、屋顶、地形、机位与透视，不重新设计建筑。',
            d.addPerson ? '加入一至两位自然活动的人物作为尺度参照，不遮挡建筑主体。' : '画面中不出现人物，保留空镜氛围。',
            d.motionBlur ? '仅对运动的行人、车辆或树叶加入轻微动态模糊，建筑主体保持清晰。' : '全画面保持静态清晰，不使用动态模糊。',
            d.interiorLight ? '开启原有室内灯光，光线透过原有门窗自然溢出，窗面不过曝。' : '关闭室内灯光，门窗保留自然反射与暗部。');
        for (const key of ['colorTemp', 'weather', 'time', 'environment', 'distance'] as const) {
            if (key === 'colorTemp' && !d.interiorLight) continue;
            parts.push(OUTDOOR_OPTIONS[key].find(option => option.value === d[key])!.prompt + '。');
        }
    } else if (tool === 'outdoor-material') {
        const factor = materialOutputSize(d)?.factor || (d.scale > 1.7 ? 2 : d.scale > 1.3 ? 1.5 : 1);
        parts.push('对第一张输入图做材质精修。保持建筑结构、物体位置、构图、透视与原有色彩关系，改善木材、石材、金属、玻璃与混凝土的微纹理、粗糙度及真实反射。',
            `按原始图 ${factor}× 尺寸输出，边缘清楚，纹理尺度一致，不凭空增加结构。`,
            d.strength <= .25 ? '保守修复：仅去噪、清理压缩痕迹与调整局部对比，不重新生成材质。'
                : d.strength <= .6 ? '轻度重绘：修复模糊并补充微纹理，保留原有颜色与图案。'
                    : d.strength <= .85 ? '中度重绘：重建材质表面的细节、粗糙度与反射，保持物体形状。'
                        : '强力重绘：明显强化材质真实感，保持建筑结构、物体形状与色彩关系。',
            `重绘强度为 ${d.strength.toFixed(2)}。`);
    } else if (designNeedsReference(tool)) {
        parts.push('第一张输入图是待改造的建筑或场地，第二张输入图仅提供设计参考。以第一张图确定结构、尺度、场地边界、相机与透视，不复制第二张图的建筑体量或场地。');
        const rules = {
            'outdoor-landscape': ['只更新景观系统：铺装、植物、水景、景墙与户外家具。保留建筑立面、入口、场地边界、地形高差及主要道路。', '铺装模数、植物层次、水景形式、景观照明与疏密关系'],
            'outdoor-renovation': ['更新旧房外立面材料、门窗饰面、遮阳、入口与照明。保留层数、开间、承重结构、门窗洞口、楼梯、屋顶与建筑轮廓，不加建或推倒重建。', '新旧材料关系、立面细部、遮阳构件、入口雨棚与照明'],
            'outdoor-style': ['只迁移建筑材料、色彩、立面构成语言与细部风格。保留原建筑层数、体量、开间、门窗洞口与屋顶形式，不把参考建筑直接搬入原图。', '材料比例、主辅色、立面节奏、细部做法与光线气质'],
            'outdoor-entrance': ['仅改造入口门头、门套、招牌材质与灯光。保留建筑结构、门洞位置、入口开间、雨棚尺度、台阶和无障碍通道，不遮挡入口。招牌只有在用户提供准确文字时才写入，避免乱码。', '招牌比例、门套、材质、照明色温、雨棚与入口动线'],
        };
        const rule = rules[tool as keyof typeof rules];
        parts.push(rule[0], d.autoPrompt ? `自动从第二张图提取${rule[1]}，只应用到允许改造的部位。` : '直接参考第二张图执行，避免扩大改造范围或添加未经指定的设计元素。');
    } else {
        parts.push('将第一张建筑效果图转绘为真实建筑摄影。保持建筑体量、立面设计、开窗、入口、屋顶、场地高差、机位与透视，只提升材质、光影和配景真实度。',
            d.colorRef ? '保留原图的主色、白平衡与材质色关系。' : '按真实材料与自然光平衡色彩，保留建筑固有色。');
    }
    if (designHasPrompt(tool) && d.prompt.trim()) parts.push(`补充要求：${d.prompt.trim()}`);
    parts.push('成像要求：真实建筑摄影，材质尺度正确，物理合理的照明与反射，横平竖直，细节清晰，高光与暗部均有层次。',
        `避免：结构变形、墙体扭曲、门窗错位、透视错误、物体漂浮或重复、穿模、${tool === 'outdoor-entrance' ? '无关文字、招牌乱码' : '文字'}、水印、模糊、噪点、过度锐化与塑料质感。`);
    return parts.join('\n');
}

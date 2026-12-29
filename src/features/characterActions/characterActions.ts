import catalog from './actionCatalog.json';
import type { DirectionMedia } from '../eightDirections/eightDirections';

// Motion metadata and pose references are adapted from the supplied data; application logic is independent.
export type CharacterAction = { id: string; name: string; category: string; frames: number[]; loop: boolean; pose?: string; poseFrames?: number };
export const CHARACTER_ACTIONS: CharacterAction[] = catalog;
export const ACTION_CATEGORIES = ['基础动作', '基础攻击动作', '强化攻击', '施法动作', '技能动作', '战斗辅助', '道具使用', '表情互动', '日常姿态', '场景动作', '剧情动作', '其他'];
export const ACTION_DIRECTIONS = ['正面朝向镜头', '严格右侧面', '背面朝向远方'];
export type ActionDraft = {
    version: 1; description: string; reference?: DirectionMedia; selected: string[]; notes: Record<string, string>;
    style: 'pixel' | 'reference'; background: 'transparent' | 'color'; color: string; cellSize: 128 | 256;
    fps: number; unarmed: boolean; modelId: string; group: string; savedApiKeyId: string; resolution: string;
};
export type ActionPage = { start: number; counts: number[]; columns: number; blockRows: number; grid: number };
export type ActionFrame = { x: number; y: number; width: number; height: number };
export type ActionRecipe = { batchId: string; actionId: string; draft: ActionDraft; columns: number; rows: number; frames: ActionFrame[][] };

export function defaultActionDraft(): ActionDraft {
    return { version: 1, description: '', selected: ['motion-001', 'motion-005', 'motion-012'], notes: {},
        style: 'pixel', background: 'transparent', color: '#00ff00', cellSize: 128, fps: 8, unarmed: false,
        modelId: '', group: 'auto', savedApiKeyId: '', resolution: '2K' };
}
export function parseActionDraft(raw: string | null): ActionDraft {
    const initial = defaultActionDraft();
    try {
        const value = JSON.parse(raw || 'null');
        if (value?.version !== 1) return initial;
        const ids = new Set(CHARACTER_ACTIONS.map(action => action.id));
        const reference = value.reference;
        return { ...initial, description: typeof value.description === 'string' ? value.description.slice(0, 2000) : '',
            reference: reference && (typeof reference.assetId === 'string' && reference.assetId || /^https?:/.test(reference.url || ''))
                ? { url: reference.url || '', assetId: reference.assetId, name: reference.name, thumbnailUrl: reference.thumbnailUrl } : undefined,
            selected: Array.isArray(value.selected) ? [...new Set(value.selected.filter((id: unknown): id is string => typeof id === 'string' && ids.has(id)))] as string[] : initial.selected,
            notes: Object.fromEntries(Object.entries(value.notes || {}).filter(([id, note]) => ids.has(id) && typeof note === 'string').map(([id, note]) => [id, (note as string).slice(0, 1000)])),
            style: value.style === 'reference' ? 'reference' : 'pixel', background: value.background === 'color' ? 'color' : 'transparent',
            color: /^#[\da-f]{6}$/i.test(value.color) ? value.color : initial.color, cellSize: value.cellSize === 256 ? 256 : 128,
            fps: [6, 8, 12, 16].includes(value.fps) ? value.fps : 8, unarmed: value.unarmed === true,
            ...Object.fromEntries(['modelId', 'group', 'savedApiKeyId', 'resolution'].map(key => [key, typeof value[key] === 'string' ? value[key] : initial[key as keyof ActionDraft]])) };
    } catch { return initial; }
}
export function actionPages(action: CharacterAction): ActionPage[] {
    const capacity = Math.floor(36 / action.frames.length), pages: ActionPage[] = [];
    for (let start = 0; start < Math.max(...action.frames); start += capacity) {
        const counts = action.frames.map(count => Math.max(0, Math.min(capacity, count - start)));
        const columns = Math.min(6, Math.max(...counts));
        const blockRows = Math.ceil(Math.max(...counts) / columns);
        pages.push({ start, counts, columns, blockRows, grid: Math.max(columns, blockRows * counts.length) });
    }
    return pages;
}
export function actionFrameLayout(action: CharacterAction, cellSize: number) {
    const columns = Math.min(6, Math.max(...action.frames));
    const blockRows = Math.ceil(Math.max(...action.frames) / columns), rows = blockRows * action.frames.length;
    return { columns, rows, frames: action.frames.map((count, direction) => Array.from({ length: count }, (_, index) => ({
        x: index % columns * cellSize, y: (direction * blockRows + Math.floor(index / columns)) * cellSize, width: cellSize, height: cellSize,
    }))) };
}
export function actionInputProblem(draft: ActionDraft) {
    if (!draft.reference && !draft.description.trim()) return '添加角色参考图，或填写角色描述。';
    return draft.selected.some(id => CHARACTER_ACTIONS.some(action => action.id === id)) ? '' : '至少选择一个动作。';
}
export function actionPrompt(action: CharacterAction, draft: ActionDraft, page: ActionPage, hasReference = Boolean(draft.reference)) {
    const movement = action.name.includes('行走') ? '双腿交替迈步，依次表现落脚、承重、蹬地与摆腿，双臂自然反向摆动；不能只画站立或转头。'
        : /跑步|奔跑/.test(action.name) ? '双腿交替蹬地与腾空，身体前倾，摆臂配合步频，各帧清楚区分支撑和腾空。'
        : action.name.includes('爬梯') ? '双手交替抓住梯级、双脚交替蹬级，身体随攀爬推进；梯子位置固定。'
        : action.name.includes('待机') ? '保持站姿和脚底落点，只让呼吸、肩部与衣物轻微起伏，不迈步、不转向。'
        : `完整执行「${action.name}」的身体动作，不能用站立待机、转身或整张角色平移缩放来代替。`;
    const cells = page.counts.map((count, direction) => {
        const startRow = direction * page.blockRows;
        return count ? `${ACTION_DIRECTIONS[direction]}：从第 ${startRow + 1} 行第 1 格开始，按行从左到右排列本方向第 ${page.start + 1} 至 ${page.start + count} 帧，共 ${count} 帧；每行只用前 ${page.columns} 格。`
            : `${ACTION_DIRECTIONS[direction]}：本页没有后续帧，该方向的格位全部保持空白。`;
    }).join('\n');
    return [
        `制作游戏角色的「${action.name}」动作帧图。本页是这个动作的连续片段，不是不同角色的拼贴。`,
        hasReference ? '第一张输入图只负责角色身份：保持脸、发型、服饰、体型、配色与非对称装备一致，只改变动作。不要沿用输入图的格子布局。' : '输入的纯色图只是空白工作底。请按角色描述创建一个原创角色，所有格位使用同一个角色。',
        action.pose ? '第二张输入图是灰阶动作和格位参考，只读取肢体姿态、动作节奏与格位顺序，绝不能复制轮廓人物的外观、灰色或背景。为每个方向重新转向并补足流畅动作；最终角色身份由第一张角色图或角色描述决定。' : '',
        `角色描述：${draft.description.trim() || '以角色参考图为准。'}`,
        `动作要求：${draft.notes[action.id]?.trim() || `表现${action.name}的起势、执行和收势，让动作含义可辨认。编号只用于区分动作，不能画进图片。`}`,
        `动作本体：${movement} 姿态参考用于辅助，不得把同一姿势原样复制到所有帧。`,
        `整图必须为正方形，严格等分成 ${page.grid} × ${page.grid} 个正方格，格子之间没有空隙。每格最终输出 ${draft.cellSize} × ${draft.cellSize} 像素。`,
        cells,
        '所有未指定格位留纯色空白；禁止在空格补画角色。每个有效格位只有一个完整角色，头发、手脚和装备都在格内，四边留出约 10% 空间。格子只是不可见的布局约束，不画格线。',
        action.loop ? '动作按时间均匀取样，帧与帧自然递进；整段动作首尾相接，适合循环播放，不重复末帧。' : '动作按时间单向推进，包含可读的准备、发力和结束，结束姿态保持合理；不要强行把最后一帧变回待机。',
        '固定相机、角色比例、镜头高度与格内原点。保持同一脚底参考线；跳跃、倒地等动作允许角色按动作需要离开参考线，不能逐帧自动居中。',
        draft.style === 'pixel' ? '像素游戏画风：像素簇清晰，调色板稳定，硬边、无平滑和运动模糊。' : '沿用角色参考的渲染方式、线条与材质，每帧细节密度保持一致。',
        draft.unarmed ? '角色空手，不携带武器或手持道具；涉及武器的动作改为相同身体运动的徒手动作。' : '保留参考角色已有的装备与持握侧；动作需要的道具应在各帧保持同一外观。',
        `背景仅使用均匀的 ${draft.color}，用于后续去底；服饰不要新增该颜色。不画地面、阴影、环境、渐变或棋盘格。`,
        '画面中禁止出现文字、序号、方向箭头、界面、外框、网格线、水印和多余人物。只返回一张帧图。',
    ].join('\n\n');
}
export function actionSelectionJson(draft: ActionDraft) {
    return JSON.stringify({ format: 'atelier-character-actions', version: 1, selected: draft.selected, notes: draft.notes }, null, 2);
}
export function readActionSelection(raw: string) {
    if (raw.length > 256 * 1024) throw new Error('动作选择文件不能超过 256 KB。');
    const value = JSON.parse(raw);
    if (value?.format !== 'atelier-character-actions' || value.version !== 1 || !Array.isArray(value.selected)) throw new Error('请选择本工具导出的动作选择 JSON。');
    const draft = parseActionDraft(JSON.stringify({ ...defaultActionDraft(), selected: value.selected, notes: value.notes }));
    if (!draft.selected.length) throw new Error('文件里没有当前可用的动作，已保留原选择。');
    return { selected: draft.selected, notes: draft.notes };
}

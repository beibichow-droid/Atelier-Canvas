/**
 * 微信小游戏 UI 资产套件预设
 * 每个条目对应一个画布节点，携带 ratio / resolution / prompt 默认值。
 * 调用 createGameUiPresetNodes 可一次性在画布上建好全套节点。
 */

export type GameUiSlot = {
    /** 节点显示名 */
    name: string;
    /** 节点创建类型，始终为 gen-image */
    type: 'gen-image';
    /** 画幅比例 */
    ratio: string;
    /** 生成分辨率 */
    resolution: string;
    /** 节点默认提示词骨架，AI 会结合风格参考补全 */
    promptSkeleton: string;
    /** 资产类别标签，供排版分组 */
    group: GameUiGroup;
};

export type GameUiGroup =
    | 'hud'          // 战斗 HUD
    | 'lobby'        // 大厅主界面
    | 'popup'        // 弹窗 / 对话框
    | 'button'       // 按钮与图标
    | 'resource'     // 资源栏 / 状态条
    | 'loading';     // 加载 / 过渡

/** 微信小游戏标准画布尺寸 750×1334（iPhone 6 逻辑点）的常用画幅 */
const R_FULL   = '9:16';   // 全屏背景、加载页
const R_WIDE   = '16:9';   // 横版 HUD 条
const R_SQUARE = '1:1';    // 图标、头像框、按钮
const R_CARD   = '3:4';    // 卡牌、奖励弹窗
const R_BANNER = '3:1';    // 顶/底栏、资源条

const RES_1K = '1K';
const RES_2K = '2K';

export const WECHAT_MINIGAME_UI_SLOTS: GameUiSlot[] = [
    // ── 大厅主界面 ───────────────────────────────────────────────
    {
        name: '主界面背景',
        type: 'gen-image',
        ratio: R_FULL,
        resolution: RES_2K,
        promptSkeleton: '微信小游戏主界面全屏背景，游戏风格，无文字，无UI元素，高质量插画',
        group: 'lobby',
    },
    {
        name: '标题 Logo 底板',
        type: 'gen-image',
        ratio: '2:1',
        resolution: RES_1K,
        promptSkeleton: '游戏标题Logo装饰底板，横幅形状，华丽边框，透明背景，游戏风格',
        group: 'lobby',
    },
    {
        name: '开始按钮',
        type: 'gen-image',
        ratio: R_SQUARE,
        resolution: RES_1K,
        promptSkeleton: '游戏开始按钮，椭圆形，立体质感，发光效果，无文字，游戏UI风格',
        group: 'button',
    },
    {
        name: '设置按钮图标',
        type: 'gen-image',
        ratio: R_SQUARE,
        resolution: RES_1K,
        promptSkeleton: '游戏设置齿轮图标，圆形，立体金属质感，透明背景，游戏UI风格',
        group: 'button',
    },
    {
        name: '排行榜按钮图标',
        type: 'gen-image',
        ratio: R_SQUARE,
        resolution: RES_1K,
        promptSkeleton: '游戏排行榜奖杯图标，圆形，金色，透明背景，游戏UI风格',
        group: 'button',
    },

    // ── 战斗 HUD ─────────────────────────────────────────────────
    {
        name: 'HUD 顶部状态条',
        type: 'gen-image',
        ratio: R_BANNER,
        resolution: RES_1K,
        promptSkeleton: '游戏战斗界面顶部HUD状态栏背景，横幅，半透明暗色，游戏UI风格，无文字',
        group: 'hud',
    },
    {
        name: '血量条底框',
        type: 'gen-image',
        ratio: '4:1',
        resolution: RES_1K,
        promptSkeleton: '游戏HP血量条底部框架，圆角矩形，红色渐变，游戏UI风格，无文字',
        group: 'resource',
    },
    {
        name: '经验条底框',
        type: 'gen-image',
        ratio: '4:1',
        resolution: RES_1K,
        promptSkeleton: '游戏经验值EXP进度条底部框架，圆角矩形，蓝色/紫色渐变，游戏UI风格，无文字',
        group: 'resource',
    },
    {
        name: '金币图标',
        type: 'gen-image',
        ratio: R_SQUARE,
        resolution: RES_1K,
        promptSkeleton: '游戏金币图标，圆形，金色光泽，透明背景，游戏UI风格',
        group: 'resource',
    },
    {
        name: '宝石/钻石图标',
        type: 'gen-image',
        ratio: R_SQUARE,
        resolution: RES_1K,
        promptSkeleton: '游戏钻石宝石图标，蓝色/紫色，透明背景，游戏UI风格',
        group: 'resource',
    },
    {
        name: '摇杆底座',
        type: 'gen-image',
        ratio: R_SQUARE,
        resolution: RES_1K,
        promptSkeleton: '手机游戏虚拟摇杆底座，圆形，半透明，游戏UI风格，透明背景',
        group: 'hud',
    },
    {
        name: '技能按钮',
        type: 'gen-image',
        ratio: R_SQUARE,
        resolution: RES_1K,
        promptSkeleton: '游戏技能快捷按钮，圆形，发光边框，立体质感，透明背景，游戏UI风格',
        group: 'button',
    },

    // ── 弹窗 / 对话框 ─────────────────────────────────────────────
    {
        name: '通用弹窗底板',
        type: 'gen-image',
        ratio: R_CARD,
        resolution: RES_2K,
        promptSkeleton: '游戏通用弹窗底板，竖版，华丽边框，内部深色半透明，透明背景，游戏UI风格',
        group: 'popup',
    },
    {
        name: '奖励弹窗底板',
        type: 'gen-image',
        ratio: R_CARD,
        resolution: RES_2K,
        promptSkeleton: '游戏奖励获得弹窗底板，竖版，金色边框，发光效果，透明背景，游戏UI风格',
        group: 'popup',
    },
    {
        name: '关闭按钮图标',
        type: 'gen-image',
        ratio: R_SQUARE,
        resolution: RES_1K,
        promptSkeleton: '游戏弹窗关闭X按钮，圆形，红色，立体质感，透明背景，游戏UI风格',
        group: 'button',
    },
    {
        name: '确认按钮',
        type: 'gen-image',
        ratio: '2:1',
        resolution: RES_1K,
        promptSkeleton: '游戏确认/领取按钮，椭圆横版，金色渐变，立体质感，无文字，游戏UI风格',
        group: 'button',
    },

    // ── 加载 / 过渡 ───────────────────────────────────────────────
    {
        name: '加载页背景',
        type: 'gen-image',
        ratio: R_FULL,
        resolution: RES_2K,
        promptSkeleton: '游戏加载页全屏背景，氛围感强，无文字，无UI，高质量插画',
        group: 'loading',
    },
    {
        name: '加载进度条底框',
        type: 'gen-image',
        ratio: '4:1',
        resolution: RES_1K,
        promptSkeleton: '游戏加载进度条底部框架，圆角矩形，金属质感，游戏UI风格，无文字',
        group: 'loading',
    },
];

/** 按 group 分组，返回有序分组列表，用于批量排版 */
export function groupGameUiSlots(slots: GameUiSlot[]): Map<GameUiGroup, GameUiSlot[]> {
    const map = new Map<GameUiGroup, GameUiSlot[]>();
    for (const slot of slots) {
        if (!map.has(slot.group)) map.set(slot.group, []);
        map.get(slot.group)!.push(slot);
    }
    return map;
}

/** group 显示名 */
export const GAME_UI_GROUP_LABELS: Record<GameUiGroup, string> = {
    lobby:    '大厅主界面',
    hud:      '战斗 HUD',
    popup:    '弹窗对话框',
    button:   '按钮与图标',
    resource: '资源栏状态条',
    loading:  '加载过渡',
};

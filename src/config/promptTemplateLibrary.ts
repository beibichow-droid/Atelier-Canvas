/**
 * 系统提示词模板库
 * + 画布常用提示词库（config/prompts.ts）
 * 不含平台参数建议，仅保留正向 / 负向提示词。
 */

import type { PromptItem } from '../types';
import {
    BLOCKING_STORYBOARD_PROMPT_TEXT,
    CANVAS_PROMPT_TEXT,
    CHARACTER_3VIEW_PROMPT_TEXT,
    CHARACTER_SETTING_SHEET_PROMPT_TEXT,
    CHARACTER_SHEET_PROMPT_TEXT,
    CINEMATIC_CHARACTER_IDENTITY_BOARD_PROMPT_TEXT,
    CINEMATIC_SCENE_IDENTITY_BOARD_PROMPT_TEXT,
    DEFAULT_PROMPTS,
    BLUR_TO_HD_PROMPT_TEXT,
    CLUTTER_REMOVAL_PROMPT_TEXT,
    FRAME_MINUS_5S_PROMPT_TEXT,
    FRAME_PLUS_3S_PROMPT_TEXT,
    GPT_DENOISE_PROMPT_TEXT,
    GRID_PROMPT_TEXT,
    MOOD_BOARD_PROMPT_TEXT,
    NARRATIVE_STORYBOARD_PROMPT_TEXT,
    PRODUCT_SETTING_SHEET_PROMPT_TEXT,
    PRODUCT_TO_LINEART_PROMPT_TEXT,
    PRODUCT_COMPOSITE_PROMPT_TEXT,
    PRODUCT_RETOUCH_PROMPT_TEXT,
    SCENE_3VIEW_PROMPT_TEXT,
    SCENE_SETTING_SHEET_PROMPT_TEXT,
    STORYBOARD_PROMPT_TEXT,
    STYLE_REPLICATION_PROMPT_TEXT,
    UPSCALE_PROMPT_TEXT,
} from './prompts';

export type PromptTemplateCategoryId =
    | 'view'
    | 'storyboard'
    | 'character'
    | 'product'
    | 'lighting'
    | 'common';

/** 下拉菜单项左侧图标标识 */
export type PromptTemplateIconId =
    | 'grid3x3'
    | 'grid3x3-hd'
    | 'layout-grid'
    | 'scan-face'
    | 'package'
    | 'film'
    | 'sun'
    | 'users'
    | 'smile'
    | 'globe'
    | 'upscale'
    | 'palette'
    | 'clapperboard'
    | 'user-circle'
    | 'pen-tool';

export interface PromptTemplateItem {
    id: string;
    name: string;
    category: PromptTemplateCategoryId;
    icon: PromptTemplateIconId;
    scene: string;
    positive: string;
    negative?: string;
}

export interface PromptTemplateCategory {
    id: PromptTemplateCategoryId;
    name: string;
}

export const PROMPT_TEMPLATE_CATEGORIES: PromptTemplateCategory[] = [
    { id: 'character', name: '角色' },
    { id: 'storyboard', name: '分镜' },
    { id: 'view', name: '视角' },
    { id: 'product', name: '产品' },
    { id: 'lighting', name: '光影' },
    { id: 'common', name: '常用' },
];

/** 内置系统模板 */
export const SYSTEM_PROMPT_TEMPLATES: PromptTemplateItem[] = [
    {
        id: 'builtin_md_1',
        name: '多机位九宫格',
        category: 'character',
        icon: 'grid3x3',
        scene: '同一主体/场景，9个不同机位/角度同时呈现，用于角色多角度参考、产品展示、空间勘测',
        positive:
            'A multi-camera angle reference sheet in 3x3 grid layout, showing [主体] from 9 different perspectives simultaneously: top-left front view, top-center 3/4 front view, top-right side profile, middle-left low angle, middle-center eye-level straight-on, middle-right high angle, bottom-left back view, bottom-center 3/4 back view, bottom-right top-down overhead view. [主体详细描述]. Consistent lighting across all 9 frames, uniform light warm gray background color F0EDE8, subjects softly blending with background with natural edge transition, no hard edges no white halo no light bleed, professional studio photography, clean grid layout with thin white dividers between frames, character consistency maintained across all angles, absolutely no visible numbers text labels frame counters corner marks or annotations anywhere on the image',
        negative:
            'numbers, text, letters, labels, frame numbers, corner marks, annotations, captions, watermarks, signatures, logos, readable text, font, typography, grid numbers, sequence markers, page numbers, index, hard edge, glowing edge, white halo, light bleed, overexposed edge, cutout look, pasted on background, floating subject, disconnected shadow, pure white background, stark white, cold gray, bad anatomy, distorted face, extra fingers, deformed hands, inconsistent character design, lighting mismatch between frames, blurry, low quality, cropped, out of frame',
    },
    {
        id: 'builtin_md_2',
        name: '多机位九宫格4K',
        category: 'storyboard',
        icon: 'grid3x3-hd',
        scene: '高分辨率版本的多机位九宫格，用于印刷级输出、大屏展示、精细材质参考',
        positive:
            'Ultra high resolution multi-camera angle reference sheet in 3x3 grid layout, 4K quality, showing [主体] from 9 different perspectives simultaneously: top-left front view, top-center 3/4 front view, top-right side profile, middle-left low angle, middle-center eye-level straight-on, middle-right high angle, bottom-left back view, bottom-center 3/4 back view, bottom-right top-down overhead view. [主体详细描述]. Consistent cinematic lighting across all 9 frames, uniform light warm gray background color F0EDE8, subjects softly blending with background with natural edge transition, no hard edges no white halo no light bleed, professional studio photography with medium format film aesthetic, clean grid layout with thin white dividers between frames, character consistency maintained across all angles, fine organic film grain, zero digital sharpening, absolutely no visible numbers text labels frame counters corner marks or annotations anywhere on the image',
        negative:
            'numbers, text, letters, labels, frame numbers, corner marks, annotations, captions, watermarks, signatures, logos, readable text, font, typography, grid numbers, sequence markers, page numbers, index, hard edge, glowing edge, white halo, light bleed, overexposed edge, cutout look, pasted on background, floating subject, disconnected shadow, pure white background, stark white, cold gray, bad anatomy, distorted face, extra fingers, deformed hands, inconsistent character design, lighting mismatch between frames, blurry, low quality, cropped, out of frame, digital sharpening, oversharpened, plastic skin, over-smoothing',
    },
    {
        id: 'builtin_md_3',
        name: '剧情推演四宫格',
        category: 'storyboard',
        icon: 'layout-grid',
        scene: '同一事件的4个连续阶段/情绪递进，用于故事板预览、情绪弧线设计、叙事节奏测试',
        positive:
            'A 4-panel storyboard sequence in 2x2 grid, showing narrative progression of [事件/场景]: top-left [阶段1描述], top-right [阶段2描述], bottom-left [阶段3描述], bottom-right [阶段4描述]. Consistent character design across all panels, coherent lighting and color palette, uniform light warm gray background color F0EDE8, subjects softly blending with background with natural edge transition, no hard edges no white halo no light bleed, cinematic composition, emotional arc from [情绪A] to [情绪B], film grain texture, clean thin white grid dividers, absolutely no visible numbers text labels frame counters corner marks or annotations anywhere on the image',
        negative:
            'numbers, text, letters, labels, frame numbers, corner marks, annotations, captions, watermarks, signatures, logos, readable text, font, typography, grid numbers, sequence markers, page numbers, index, hard edge, glowing edge, white halo, light bleed, overexposed edge, cutout look, pasted on background, floating subject, disconnected shadow, pure white background, stark white, cold gray, bad anatomy, distorted face, extra fingers, deformed hands, inconsistent character design, lighting mismatch between frames, discontinuous action, jump cut feel, blurry, low quality, cropped, out of frame',
    },
    {
        id: 'builtin_md_4',
        name: '角色脸部三视图',
        category: 'character',
        icon: 'scan-face',
        scene: '角色面部正面/侧面/四分之三侧面的设定参考，用于Actor ID锁定、表情一致性控制',
        positive:
            'Character face reference sheet, three views side by side in single row: left panel front view straight-on, center panel 3/4 angle view, right panel side profile view. [角色面部详细描述]. Consistent lighting from 45-degree top-side across all three views, light warm gray background color F0EDE8, subjects softly blending with background with natural edge transition, no hard edges no white halo no light bleed, neutral clean backdrop, professional character design sheet, clean linework, subtle skin texture, identical facial features maintained across all angles, absolutely no visible numbers text labels frame counters corner marks or annotations anywhere on the image',
        negative:
            'numbers, text, letters, labels, frame numbers, corner marks, annotations, captions, watermarks, signatures, logos, readable text, font, typography, grid numbers, sequence markers, page numbers, index, hard edge, glowing edge, white halo, light bleed, overexposed edge, cutout look, pasted on background, floating subject, disconnected shadow, pure white background, stark white, cold gray, bad anatomy, distorted face, asymmetrical eyes, crossed eyes, extra fingers, deformed hands, inconsistent facial features between panels, lighting mismatch, blurry, low quality, cropped, out of frame',
    },
    {
        id: 'builtin_md_5',
        name: '产品三视图',
        category: 'product',
        icon: 'package',
        scene: '产品设计的正面/侧面/顶面展示，用于工业设计、电商详情、技术文档',
        positive:
            'Product design reference sheet, three orthographic views in single row: front view, side view, top view. [产品详细描述]. Light warm gray background color F0EDE8, products softly blending with background with natural edge transition, no hard edges no white halo no light bleed, studio lighting with soft shadows, technical drawing aesthetic, precise proportions, material texture visible, no perspective distortion, professional product photography, absolutely no visible numbers text labels frame counters corner marks or annotations anywhere on the image',
        negative:
            'numbers, text, letters, labels, frame numbers, corner marks, annotations, captions, watermarks, signatures, logos, readable text, font, typography, grid numbers, sequence markers, page numbers, index, hard edge, glowing edge, white halo, light bleed, overexposed edge, cutout look, pasted on background, floating subject, disconnected shadow, pure white background, stark white, cold gray, distorted proportions, perspective distortion, blurry, low quality, cropped, out of frame, cluttered background, random objects, inconsistent material texture between views',
    },
    {
        id: 'builtin_md_6',
        name: '25宫格连贯分镜',
        category: 'storyboard',
        icon: 'film',
        scene: '完整场景/动作的25帧连续分镜，5×5网格承载9个叙事节拍，用于电影分镜预览、动作连贯性测试、Seedance分段参考',
        positive:
            'A 5x5 cinematic storyboard grid, 25 sequential frames showing continuous narrative flow of [主体/场景/动作], naturally divided into 9 story beats progressing through beginning, development, escalation, twist, climax, and resolution. Scene transitions conveyed purely through visual continuity and character motion, absolutely no visible numbers, text, labels, frame counters, corner marks, or annotations anywhere on the image. Consistent character and environment across all 25 frames, smooth motion continuity between adjacent frames, uniform cinematic lighting and color palette, light warm gray background color F0EDE8, subjects softly blending with background with natural edge transition, no hard edges no white halo no light bleed, varied shot progression from wide to close-up, professional film storyboard aesthetic, subtle film grain, clean thin white grid dividers',
        negative:
            'numbers, text, letters, labels, frame numbers, corner marks, annotations, captions, watermarks, signatures, logos, readable text, font, typography, grid numbers, sequence markers, page numbers, index, hard edge, glowing edge, white halo, light bleed, overexposed edge, cutout look, pasted on background, floating subject, disconnected shadow, pure white background, stark white, cold gray, bad anatomy, distorted face, extra fingers, deformed hands, inconsistent character design, lighting mismatch between frames, discontinuous action, jump cut feel, blurry, low quality, cropped, out of frame, different hairstyle between frames, different clothing between frames',
    },
    {
        id: 'builtin_md_7',
        name: '电影级光影校正',
        category: 'lighting',
        icon: 'sun',
        scene: '同一场景在不同光影条件下的对比展示，用于灯光方案测试、色调选择、情绪对照',
        positive:
            'Cinematic lighting comparison sheet, 6 panels showing the same [主体/场景] under different lighting conditions: top-left golden hour warm backlight, top-center overcast soft diffused light, top-right neon night city light, bottom-left harsh midday direct sun, bottom-center Rembrandt 45-degree side light with triangle shadow, bottom-right dramatic low-key chiaroscuro. Consistent composition and subject across all panels, only lighting changes, light warm gray background color F0EDE8, subjects softly blending with background with natural edge transition, no hard edges no white halo no light bleed, professional cinematography reference, absolutely no visible numbers text labels frame counters corner marks or annotations anywhere on the image',
        negative:
            'numbers, text, letters, labels, frame numbers, corner marks, annotations, captions, watermarks, signatures, logos, readable text, font, typography, grid numbers, sequence markers, page numbers, index, hard edge, glowing edge, white halo, light bleed, overexposed edge, cutout look, pasted on background, floating subject, disconnected shadow, pure white background, stark white, cold gray, inconsistent subject between panels, different pose between panels, different costume between panels, cluttered background, blurry, low quality, cropped, out of frame',
    },
    {
        id: 'builtin_md_8',
        name: '角色设定参考表',
        category: 'character',
        icon: 'users',
        scene: '角色一致性设定参考：左侧1/3脸部大特写锚定面部，右侧2/3三格横排全身三视图（正/侧/背）锚定服装与身形，用于Actor ID锁定、服装一致性控制、Seedance Canvas故事板',
        positive:
            'Character reference sheet, left-right split layout: left one-third area is chest-up close-up front view portrait (shoulder-up framing, extreme facial detail clarity, gentle natural expression, bright eyes looking straight at camera, realistic skin texture with visible pores and subtle imperfections, refined classical makeup); right two-thirds area is three full-body views in horizontal row, from left to right: full-body front standing pose (arms hanging naturally, feet together, complete front costume and body proportions), full-body side profile view (weight slightly shifted, waist-hip curve and silhouette visible, complete side costume and footwear), full-body back view (complete back neckline, hairstyle from behind, back costume details). Consistent front-top-side lighting across all panels, soft diffused light quality, light warm gray background color F0EDE8, subjects softly blending with background with natural edge transition, no hard edges no white halo no light bleed, identical character design, costume, hairstyle and accessories across all panels, professional character design sheet style, clean edges, accurate proportions, material texture visible from all angles, absolutely no visible numbers, text, labels, frame counters, corner marks or annotations anywhere on the image',
        negative:
            'numbers, text, letters, labels, frame numbers, corner marks, annotations, captions, watermarks, signatures, logos, readable text, font, typography, grid numbers, sequence markers, page numbers, index, hard edge, glowing edge, white halo, light bleed, overexposed edge, cutout look, pasted on background, floating subject, disconnected shadow, pure white background, stark white, cold gray, dividing line labels, panel markers, bad anatomy, distorted face, extra fingers, deformed hands, inconsistent character design, lighting mismatch between frames, different hairstyle between panels, different clothing between panels, blurry, low quality, cropped, out of frame, asymmetrical eyes, crossed eyes, plastic skin, over-smoothing, textureless skin, uniform skin tone, digital sharpening, filter look, CG look, retouched, airbrushed, multiple heads, mutated limbs, floating limbs, disconnected limbs, uneven panel sizes, broken layout',
    },
    {
        id: 'builtin_md_9',
        name: '6种基础表情胸像',
        category: 'character',
        icon: 'smile',
        scene: '同一角色六种基础表情同时呈现，用于表情一致性控制、情绪基准设定、Seedance Talk to Edit表情参考',
        positive:
            'Character expression reference sheet in 2x3 grid layout, six basic expressions of the same character: top row from left to right: calm neutral expression (relaxed face, eyes looking straight ahead, lips naturally closed), gentle smile (corners of mouth slightly raised, eyes with smile lines, warm and approachable), joyful laugh (eyebrows and eyes curved upward, mouth open showing teeth, exuberant happiness); bottom row from left to right: sad tearful expression (slight furrow between brows, downturned outer eye corners, tears welling in eyes about to fall), angry stern expression (brows tightly locked, sharp piercing eyes with pressure, jaw slightly set), surprised astonished expression (eyes wide open, eyebrows raised high, mouth slightly open in O shape). All six expressions are chest-up close-up portraits of the same character, shoulder-up framing, extreme facial detail clarity, realistic skin texture preserved, no additional light source, light warm gray background color F0EDE8, subjects softly blending with background with natural edge transition, no hard edges no white halo no light bleed, identical character styling, hairstyle, makeup and accessories across all six panels, only facial expression changes, professional character expression sheet style, clean edges, absolutely no visible numbers, text, labels, frame counters, corner marks or annotations anywhere on the image',
        negative:
            'numbers, text, letters, labels, frame numbers, corner marks, annotations, captions, watermarks, signatures, logos, readable text, font, typography, grid numbers, sequence markers, page numbers, index, expression name labels, emotion text, hard edge, glowing edge, white halo, light bleed, overexposed edge, cutout look, pasted on background, floating subject, disconnected shadow, pure white background, stark white, cold gray, bad anatomy, distorted face, extra fingers, deformed hands, inconsistent character design, different hairstyle between panels, different clothing between panels, lighting mismatch between panels, blurry, low quality, cropped, out of frame, asymmetrical eyes, crossed eyes, plastic skin, over-smoothing, textureless skin, uniform skin tone, digital sharpening, filter look, CG look, retouched, airbrushed, multiple heads, mutated limbs, floating limbs, disconnected limbs, uneven panel sizes, broken layout, extra rows, extra columns, missing panel, shadows on face, directional light, dramatic lighting, colored light',
    },
    {
        id: 'builtin_md_10',
        name: '360全景图',
        category: 'view',
        icon: 'globe',
        scene: '用于生成360全景、VR全景、可左右循环拼接的空间视角图，适合室内空间、展厅、场景漫游、环境概念设计；封闭场景需要具备合理出入口。',
        positive:
            '生成一个720度的全景VR图，左右边缘100%像素级无缝衔接，可无限循环拼接；上下极点(南北极)自然过渡，无明显断层或拉伸，场景一致性，以及场景的逻辑性，封闭场景需要有门',
        negative:
            'seam, visible seam, hard seam, broken panorama, discontinuous edge, mismatched left and right edges, distorted poles, stretched ceiling, stretched floor, warped horizon, inconsistent scene logic, impossible space, no exit in closed room, text, letters, labels, watermark, logo, blurry, low quality',
    },
];

/** 画布「常用提示词库」内置项（与 GenImage 节点 DEFAULT_PROMPTS 同源） */
export const COMMON_PROMPT_TEMPLATES: PromptTemplateItem[] = [
    {
        id: 'common_grid-default',
        name: '九宫格分镜脚本',
        category: 'common',
        icon: 'grid3x3',
        scene: '基于参考图生成九宫格分镜，保持角色一致并展示多角度动作与表情',
        positive: GRID_PROMPT_TEXT,
    },
    {
        id: 'common_upscale-default',
        name: '高清放大',
        category: 'common',
        icon: 'upscale',
        scene: '无损高清放大，保持构图色彩不变，仅提升分辨率与锐度',
        positive: UPSCALE_PROMPT_TEXT,
    },
    {
        id: 'common_gpt-denoise-default',
        name: 'GPT噪点消除',
        category: 'common',
        icon: 'upscale',
        scene: '基于原图整体修复与画质优化，去噪提亮统一风格，不改变构图与故事内容',
        positive: GPT_DENOISE_PROMPT_TEXT,
    },
    {
        id: 'common_blur-to-hd-default',
        name: '糊图变高清',
        category: 'common',
        icon: 'upscale',
        scene: '智能去除杂物与混乱阴影，像素级重建背景纹理并统一光照，拒绝涂抹痕迹',
        positive: BLUR_TO_HD_PROMPT_TEXT,
    },
    {
        id: 'common_product-to-lineart-default',
        name: '产品转线稿',
        category: 'common',
        icon: 'package',
        scene: '提取产品三维轮廓转为工业设计黑白线稿，含透视网格与尺寸标注排版',
        positive: PRODUCT_TO_LINEART_PROMPT_TEXT,
    },
    {
        id: 'common_style-replication-default',
        name: '风格复刻',
        category: 'common',
        icon: 'palette',
        scene: '提取参考图环境特效与遮挡蒙版，将产品融入场景并匹配复杂环境光',
        positive: STYLE_REPLICATION_PROMPT_TEXT,
    },
    {
        id: 'common_product-composite-default',
        name: '产品融图',
        category: 'common',
        icon: 'package',
        scene: '产品无缝置入新场景，全局光照与玻璃焦散阴影，消除抠图感',
        positive: PRODUCT_COMPOSITE_PROMPT_TEXT,
    },
    {
        id: 'common_clutter-removal-default',
        name: '杂物消失',
        category: 'common',
        icon: 'upscale',
        scene: '识别并移除画面杂物，重建背景纹理与光照统一',
        positive: CLUTTER_REMOVAL_PROMPT_TEXT,
    },
    {
        id: 'common_product-retouch-default',
        name: '精修产品',
        category: 'common',
        icon: 'package',
        scene: '白底电商主图精修，重塑材质光影并去除磨损污渍',
        positive: PRODUCT_RETOUCH_PROMPT_TEXT,
    },
    {
        id: 'common_moodboard-default',
        name: '情绪版',
        category: 'common',
        icon: 'palette',
        scene: '8 宫格叙事情绪版拼贴，适合概念设计与视觉方向探索',
        positive: MOOD_BOARD_PROMPT_TEXT,
    },
    {
        id: 'common_storyboard-default',
        name: '分镜版',
        category: 'common',
        icon: 'clapperboard',
        scene: '好莱坞分镜师风格 3×3 精确宫格，基于上传角色与场景生成多角度分镜',
        positive: STORYBOARD_PROMPT_TEXT,
    },
    {
        id: 'common_character-sheet-default',
        name: '角色板',
        category: 'common',
        icon: 'user-circle',
        scene: '角色设定参考板：多视角、服装拆解与道具陈列标注',
        positive: CHARACTER_SHEET_PROMPT_TEXT,
    },
    {
        id: 'common_cinematic-character-identity-board-default',
        name: '电影级角色身份板',
        category: 'common',
        icon: 'film',
        scene: '电影感不对称角色身份板：多视角研究、表情与轮廓细节，适合角色一致性参考',
        positive: CINEMATIC_CHARACTER_IDENTITY_BOARD_PROMPT_TEXT,
    },
    {
        id: 'common_cinematic-scene-identity-board-default',
        name: '电影级场景身份板',
        category: 'common',
        icon: 'film',
        scene: '电影感不对称空间身份板：多机位景别研究、材质光线与动线示意，适合场景一致性参考',
        positive: CINEMATIC_SCENE_IDENTITY_BOARD_PROMPT_TEXT,
    },
    {
        id: 'common_canvas-default',
        name: '画板提示词',
        category: 'common',
        icon: 'pen-tool',
        scene: '解读草图与标注，在保持构图姿态的前提下生成成稿',
        positive: CANVAS_PROMPT_TEXT,
    },
    {
        id: 'common_character-setting-sheet-default',
        name: '角色设定图',
        category: 'common',
        icon: 'users',
        scene: '角色主视觉与设定拆解：白底四视图（面部特写 + 全身正/侧/背）',
        positive: CHARACTER_SETTING_SHEET_PROMPT_TEXT,
    },
    {
        id: 'common_scene-setting-sheet-default',
        name: '场景设定图',
        category: 'common',
        icon: 'globe',
        scene: '同一场景 2×2 四视角大全景设定图，空场景、光线材质锁定',
        positive: SCENE_SETTING_SHEET_PROMPT_TEXT,
    },
    {
        id: 'common_product-setting-sheet-default',
        name: '产品设定图',
        category: 'common',
        icon: 'package',
        scene: '产品/道具六视图正交投影设定图，白底影棚、无透视畸变',
        positive: PRODUCT_SETTING_SHEET_PROMPT_TEXT,
    },
    {
        id: 'common_character-3view-default',
        name: '角色三视图',
        category: 'common',
        icon: 'user-circle',
        scene: '白底角色三视图：左侧正面肖像特写，右侧全身正/侧/背',
        positive: CHARACTER_3VIEW_PROMPT_TEXT,
    },
    {
        id: 'common_scene-3view-default',
        name: '场景三视图',
        category: 'common',
        icon: 'layout-grid',
        scene: '同一场景三视角（正面中心线 / 左前45° / 右前45°），空场景',
        positive: SCENE_3VIEW_PROMPT_TEXT,
    },
    {
        id: 'common_narrative-storyboard-default',
        name: '故事板',
        category: 'common',
        icon: 'clapperboard',
        scene: '整理为 4–8 个连续分镜网格长图，10–15 秒内可演完',
        positive: NARRATIVE_STORYBOARD_PROMPT_TEXT,
    },
    {
        id: 'common_blocking-storyboard-default',
        name: '调度故事板',
        category: 'common',
        icon: 'clapperboard',
        scene: '4–6 个中文调度分镜手绘版，标注机位、走位与运动轨迹',
        positive: BLOCKING_STORYBOARD_PROMPT_TEXT,
    },
    {
        id: 'common_frame-plus-3s-default',
        name: '画面推演 - 3秒后',
        category: 'common',
        icon: 'film',
        scene: '基于物理逻辑，生成同一机位 3 秒后的动作结果',
        positive: FRAME_PLUS_3S_PROMPT_TEXT,
    },
    {
        id: 'common_frame-minus-5s-default',
        name: '画面推演 - 5秒前',
        category: 'common',
        icon: 'film',
        scene: '基于物理逻辑，反推同一机位 5 秒前的动作起因',
        positive: FRAME_MINUS_5S_PROMPT_TEXT,
    },
];

/** 下拉菜单完整列表：系统库 + 常用库 */
export const ALL_PROMPT_TEMPLATES: PromptTemplateItem[] = [
    ...SYSTEM_PROMPT_TEMPLATES,
    ...COMMON_PROMPT_TEMPLATES,
];

const categoryNameMap = Object.fromEntries(
    PROMPT_TEMPLATE_CATEGORIES.map((c) => [c.id, c.name]),
) as Record<PromptTemplateCategoryId, string>;

export function getPromptTemplateCategoryName(category: PromptTemplateCategoryId): string {
    return categoryNameMap[category] || category;
}

/** 按分类分组，供下拉菜单渲染 */
export function getGroupedPromptTemplates(): Array<{
    category: PromptTemplateCategory;
    items: PromptTemplateItem[];
}> {
    return PROMPT_TEMPLATE_CATEGORIES.map((category) => ({
        category,
        items: ALL_PROMPT_TEMPLATES.filter((item) => item.category === category.id),
    })).filter((group) => group.items.length > 0);
}

/** 完整应用：正向 + 负向 */
export function buildPromptTemplateFullText(template: Pick<PromptTemplateItem, 'positive' | 'negative'>): string {
    const positive = String(template.positive || '').trim();
    const negative = String(template.negative || '').trim();
    if (!negative) return positive;
    return `${positive}\n\nNegative prompt:\n${negative}`;
}

/** 系统「工具提示词」→ 绘画节点常用提示词库条目（与图片输入节点提示词模板同源） */
export function promptTemplateToLibraryItem(template: PromptTemplateItem): PromptItem {
    return {
        id: template.id,
        name: template.name,
        prompt: buildPromptTemplateFullText(template),
    };
}

export const TOOL_PROMPT_LIBRARY_ITEMS: PromptItem[] = SYSTEM_PROMPT_TEMPLATES.map(promptTemplateToLibraryItem);

/** 画布内置提示词库：工具模板 + 常用六项（初始化 localStorage 时合并） */
export const BUILTIN_PROMPT_LIBRARY_ITEMS: PromptItem[] = [
    ...TOOL_PROMPT_LIBRARY_ITEMS,
    ...DEFAULT_PROMPTS,
];

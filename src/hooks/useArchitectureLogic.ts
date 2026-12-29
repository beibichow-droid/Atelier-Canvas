import type { MultiAngleConfig } from '../types';

/**
 * 建筑摄影专业术语映射
 * 核心理念：破坏性空间重组，打破原有建筑几何结构
 * 严禁使用人像词汇（subject, profile, face 等）
 */

interface ArchitecturePromptResult {
    augmentedPrompt: string;
    angleMetadata: {
        rotation: number;
        tilt: number;
        scale: number;
    } | null;
    needsControlNetReduction: boolean; // 是否需要降低 ControlNet 权重
}

/**
 * 将角度参数映射为建筑摄影专业术语
 * 核心理念：破坏性指令 + 消失点变换 + 空间透视重组
 */
export const getArchitecturePrompt = (
    angleSettings?: MultiAngleConfig
): ArchitecturePromptResult => {
    if (!angleSettings || !angleSettings.isActive) {
        return {
            augmentedPrompt: '',
            angleMetadata: null,
            needsControlNetReduction: false,
        };
    }

    const { rotation, tilt, scale } = angleSettings;
    const spatialInstructions: string[] = [];

    // 标准化 rotation 到 0-360，并取反用于提示词（使「往右滑」出图为从右侧拍摄）
    const normalizedRotation = ((rotation % 360) + 360) % 360;
    const rotationForPrompt = (360 - normalizedRotation) % 360;

    // 判断是否需要降低 ControlNet 权重（旋转角度超过 15°）
    const needsControlNetReduction = Math.abs(rotation) > 15 || Math.abs(rotation - 360) > 15;

    // === 水平旋转映射：破坏性消失点变换（使用取反后的角度，与人物模式一致） ===
    if (rotationForPrompt >= 30 && rotationForPrompt <= 150) {
        // 30° ~ 150°: 激进的两点透视变换
        spatialInstructions.push(
            '(Two-point perspective:1.4), dramatically shifting the vanishing point to the far diagonal corner, re-modeling the interior structure from a corner view, architectural wide-angle lens'
        );
    } else if (rotationForPrompt > 150 && rotationForPrompt < 210) {
        // 150° ~ 210°: 完全背面重组
        spatialInstructions.push(
            '(Complete 180-degree spatial flip:1.4), rotating the architectural perspective to reveal the opposite wall, dramatic rear view reconstruction'
        );
    } else if (rotationForPrompt >= 210 && rotationForPrompt <= 330) {
        // 210° ~ 330°: 激进的对角两点透视
        spatialInstructions.push(
            '(Two-point perspective:1.4), dramatically shifting the vanishing point to the opposite far diagonal corner, re-modeling the interior from alternate corner view, architectural wide-angle lens'
        );
    } else if (rotationForPrompt > 15 && rotationForPrompt < 30) {
        // 15° ~ 30°: 轻微偏转
        spatialInstructions.push(
            '(Slightly angled perspective:1.2), subtle shift in vanishing point, revealing more depth'
        );
    } else if (rotationForPrompt > 330 && rotationForPrompt < 345) {
        // 330° ~ 345°: 轻微偏转
        spatialInstructions.push(
            '(Slightly angled perspective:1.2), subtle shift in vanishing point from opposite side, revealing more depth'
        );
    } else {
        // 0° ~ 15° 或 345° ~ 360°: 单点透视正面
        spatialInstructions.push(
            '(One-point perspective:1.2), frontal architectural view, centered vanishing point'
        );
    }

    // === 俯仰映射：垂直空间重组 ===
    if (tilt > 20) {
        // 高角度俯视：无人机俯拍
        spatialInstructions.push(
            '(Aerial architectural drone view:1.4), looking down at the spatial layout and furniture arrangement, high-angle interior visualization'
        );
    } else if (tilt < -20) {
        // 低角度仰视：强调天花板结构
        spatialInstructions.push(
            '(Dramatic low-angle architectural shot:1.3), looking up at the ceiling and vertical lines to emphasize height, heroic structural perspective'
        );
    } else if (tilt > 5) {
        // 轻微俯视
        spatialInstructions.push(
            'slightly elevated camera position, gentle downward angle on the interior layout'
        );
    } else if (tilt < -5) {
        // 轻微仰视
        spatialInstructions.push(
            'slightly lowered camera position, gentle upward angle emphasizing ceiling height'
        );
    }

    // === 缩放映射：空间范围变换 ===
    if (scale > 1.3) {
        // 推进：建筑细节特写
        spatialInstructions.push(
            '(Architectural detail close-up:1.2), zooming in on textures and material finishes'
        );
    } else if (scale < 0.7) {
        // 拉远：超广角全景
        spatialInstructions.push(
            '(Ultra-wide 14mm lens:1.3), extreme interior perspective, expanding the sense of space'
        );
    } else if (scale > 1.1) {
        // 轻微推进
        spatialInstructions.push(
            'medium architectural framing, focusing on key spatial elements'
        );
    } else if (scale < 0.9) {
        // 轻微拉远
        spatialInstructions.push(
            'wider architectural framing, revealing more spatial context'
        );
    }

    // 组合成完整的建筑摄影指令
    // 使用"破坏性"封装模板，引导 AI 重组空间
    const spatialPrompt = spatialInstructions.join(', ');
    const augmentedPrompt = `(Complete spatial reconstruction:1.3), ${spatialPrompt}, maintaining the aesthetic and materials of the reference image, professional architectural photography, 8k resolution`;

    return {
        augmentedPrompt,
        angleMetadata: {
            rotation,
            tilt,
            scale,
        },
        needsControlNetReduction,
    };
};

/**
 * 根据场景模式获取推荐的 denoising 强度
 * 建筑场景需要更高的重绘强度以实现透视变换和空间重组
 * 参考成功案例：建筑旋转需要 denoising >= 0.8
 */
export const getArchitectureDenoisingStrength = (
    sceneMode: 'character' | 'architecture' | undefined,
    baseDenoising: number
): number => {
    if (sceneMode === 'architecture') {
        // 建筑模式：强制提升到 0.80 - 0.85 之间
        // 确保有足够的空间重组能力（建筑旋转需要重组大量像素）
        return Math.max(baseDenoising, 0.80 + Math.random() * 0.05);
    }
    return baseDenoising;
};

/**
 * 获取建筑模式下的 ControlNet 权重
 * 当旋转角度较大时，需要降低 ControlNet 权重以允许空间重组
 * 理由：建筑结构的线条极其顽固，不降低权重，AI 无法移动"墙壁"
 */
export const getArchitectureControlNetWeight = (
    needsReduction: boolean,
    baseWeight: number = 1.0
): number => {
    if (needsReduction) {
        // 降低到 0.35 - 0.45 之间，打破原有几何结构
        return 0.35 + Math.random() * 0.1;
    }
    return baseWeight;
};

/**
 * 自动检测场景模式（基于提示词内容）
 * 用于智能默认值
 */
export const detectSceneMode = (prompt: string): 'character' | 'architecture' => {
    const lowerPrompt = prompt.toLowerCase();
    
    // 建筑/室内关键词
    const architectureKeywords = [
        'room', 'interior', 'building', 'architecture', 'house', 'apartment',
        'office', 'lobby', 'hall', 'kitchen', 'bedroom', 'bathroom',
        'living room', 'dining room', 'corridor', 'staircase',
        '房间', '室内', '建筑', '房子', '公寓', '办公室', '大厅',
        '厨房', '卧室', '浴室', '客厅', '餐厅', '走廊', '楼梯'
    ];
    
    // 人物关键词
    const characterKeywords = [
        'person', 'character', 'man', 'woman', 'boy', 'girl', 'people',
        'portrait', 'face', 'body', 'figure',
        '人物', '角色', '男', '女', '人', '肖像', '脸', '身体'
    ];
    
    const hasArchitecture = architectureKeywords.some(kw => lowerPrompt.includes(kw));
    const hasCharacter = characterKeywords.some(kw => lowerPrompt.includes(kw));
    
    // 如果同时包含，优先判断为人物（因为可能是"房间里的人"）
    if (hasCharacter) return 'character';
    if (hasArchitecture) return 'architecture';
    
    // 默认为人物模式
    return 'character';
};

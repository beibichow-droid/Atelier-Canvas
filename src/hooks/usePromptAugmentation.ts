import type { MultiAngleConfig } from '../types';
import {
    buildWaveSpeedMultiAngleFallbackPrompt,
    jimengPitchToZh,
    jimengYawToZh,
    matchJimengPreset,
    normalizeWaveSpeedMultiAngleConfig,
    toJimengViewControl,
    toWaveSpeedMultiAngleParams,
    waveSpeedDistanceToLabel,
} from '../utils/qwenMultiangleCamera';
import { getArchitecturePrompt } from './useArchitectureLogic';

// ============================================================
// 多角度通用模式：即梦 view_control（yaw / pitch）+ 面板景别
// ============================================================

function buildCharacterMultiAngleAugmentation(config: MultiAngleConfig): string {
    return buildWaveSpeedMultiAngleFallbackPrompt(config);
}

// ===================== 导出函数 =====================

/**
 * 角度-提示词映射：通用模式为即梦 yaw/pitch 机位句；建筑模式不变。
 */
export const getAugmentedPrompt = (
    originalPrompt: string,
    angleSettings?: MultiAngleConfig
): string => {
    if (!angleSettings || !angleSettings.isActive) {
        return originalPrompt;
    }

    const sceneMode = angleSettings.sceneMode || 'character';

    if (sceneMode === 'architecture') {
        const { augmentedPrompt } = getArchitecturePrompt(angleSettings);
        return augmentedPrompt ? `${augmentedPrompt}, ${originalPrompt}` : originalPrompt;
    }

    const segment = buildCharacterMultiAngleAugmentation(angleSettings);
    return `${segment}, ${originalPrompt}`;
};

/**
 * 多角度通用模式：面板 Rotation/Tilt/Scale → 即梦 view_control + 英文机位提示
 */
export const augmentPromptWithAngle = (multiAngle?: MultiAngleConfig): {
    augmentedPrompt: string;
    angleMetadata: {
        rotation: number;
        tilt: number;
        scale: number;
        viewMode: 'subject' | 'camera';
        generator_name: 'jimeng/view-control';
        horizontal_angle: number;
        vertical_angle: number;
        distance: 0 | 1 | 2;
        yaw: number;
        pitch: number;
        view_control: { yaw: number; pitch: number };
    } | null;
} => {
    if (!multiAngle || !multiAngle.isActive) {
        return {
            augmentedPrompt: '',
            angleMetadata: null,
        };
    }

    const normalized = normalizeWaveSpeedMultiAngleConfig(multiAngle);
    const params = toWaveSpeedMultiAngleParams(normalized);
    const view = toJimengViewControl(normalized);
    const augmentedPrompt = buildCharacterMultiAngleAugmentation(normalized);

    return {
        augmentedPrompt,
        angleMetadata: {
            rotation: normalized.rotation,
            tilt: normalized.tilt,
            scale: normalized.scale,
            viewMode: normalized.viewMode,
            generator_name: 'jimeng/view-control',
            ...params,
            yaw: view.yaw,
            pitch: view.pitch,
            view_control: view,
        },
    };
};

// ===================== UI 预览：中文摘要 + 英文机位句 =====================

/**
 * 供「多角度」面板展示：中文机位摘要 + 英文数据化机位句 + 完整附加句（与生成一致）
 */
export function getMultiAnglePromptPreview(config: MultiAngleConfig): {
    zhSummary: string;
    enCameraLayer: string;
    enFullLayers: string;
} {
    if (!config.isActive) {
        return {
            zhSummary:
                '开启「已启用」后，拖动画布或滑杆会生成机位描述，并在生图时附加到提示词。',
            enCameraLayer: '',
            enFullLayers: '',
        };
    }

    const sceneMode = config.sceneMode || 'character';
    if (sceneMode === 'architecture') {
        const { augmentedPrompt } = getArchitecturePrompt(config);
        const short =
            augmentedPrompt.length > 220
                ? `${augmentedPrompt.slice(0, 220)}…`
                : augmentedPrompt;
        return {
            zhSummary:
                '建筑/室内模式：使用建筑透视与空间重组类英文提示（与滑杆角度一致）。',
            enCameraLayer: short,
            enFullLayers: augmentedPrompt,
        };
    }

    const normalized = normalizeWaveSpeedMultiAngleConfig(config);
    const params = toWaveSpeedMultiAngleParams(normalized);
    const view = toJimengViewControl(normalized);
    const preset = matchJimengPreset(view.yaw, view.pitch);
    const segment = buildWaveSpeedMultiAngleFallbackPrompt(normalized);
    const distanceZh = params.distance === 0 ? '特写' : params.distance === 1 ? '中景' : '广角';
    const zhSummary = [
        preset
            ? `即梦机位 ${preset.zh}（yaw ${view.yaw}° / pitch ${view.pitch}°）`
            : `即梦机位 yaw ${view.yaw}°（${jimengYawToZh(view.yaw)}）`,
        preset ? null : `pitch ${view.pitch}°（${jimengPitchToZh(view.pitch)}）`,
        `景别 ${params.distance}（${distanceZh} / ${waveSpeedDistanceToLabel(params.distance)}）`,
    ].filter(Boolean).join('；');

    return {
        zhSummary,
        enCameraLayer: segment,
        enFullLayers: segment,
    };
}

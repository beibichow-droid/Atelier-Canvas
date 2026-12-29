/**
 * 功能可见性管理 Hook（开源版：无隐藏快捷键或密码门控）。
 */
import { useCallback } from 'react';

function getDefaultShowGeminiImageOfficial(): boolean {
    return !(import.meta as { env?: { PROD?: boolean } }).env?.PROD;
}

export function useFeatureVisibility() {
    const filterModels = useCallback(<T,>(items: T[]) => items, []);

    return {
        showBaseUrl: true,
        showWatermark: true,
        showGeminiImageOfficialModels: getDefaultShowGeminiImageOfficial(),
        filterModels,
    };
}

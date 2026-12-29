import {
    FOCUS_EDIT_DEFAULT_MODEL_ID,
    FOCUS_EDIT_DEFAULT_PLATFORM_GROUP,
} from '../services/focusEditRecognition';
import { resolveMergedChatModelSelection } from './reasoningEffort';

const STORAGE_KEY = 'qiaodoumayi_focus_edit_settings';

export type FocusEditSettings = {
    modelId: string;
    platformGroup: string;
};

export function loadFocusEditSettings(): FocusEditSettings {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as Partial<FocusEditSettings>;
            return {
                // 旧 Lite / thinking 变体已合并进底模，按合并后的 id 显示与发送
                modelId: resolveMergedChatModelSelection(String(parsed.modelId || '')).id || FOCUS_EDIT_DEFAULT_MODEL_ID,
                platformGroup:
                    String(parsed.platformGroup || FOCUS_EDIT_DEFAULT_PLATFORM_GROUP).trim() ||
                    FOCUS_EDIT_DEFAULT_PLATFORM_GROUP,
            };
        }
    } catch {
        /* ignore */
    }
    return {
        modelId: FOCUS_EDIT_DEFAULT_MODEL_ID,
        platformGroup: FOCUS_EDIT_DEFAULT_PLATFORM_GROUP,
    };
}

export function saveFocusEditSettings(settings: FocusEditSettings): void {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
        /* ignore */
    }
}

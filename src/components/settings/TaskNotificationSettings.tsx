import React, { useSyncExternalStore } from 'react';
import { SettingsPreferenceRow } from './SettingsPreferenceRow';
import { SettingsToggle } from './SettingsToggle';
import { isTauriEnvironment } from '../../utils/tauriProxy';
import {
    getTaskNotificationsEnabled,
    getTaskNotificationCategoryEnabled,
    setTaskNotificationCategoryEnabled,
    type TaskNotificationCategory,
    setTaskNotificationsEnabled,
    subscribeTaskNotifications,
} from '../../utils/taskCompletionNotification';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

const categories: [TaskNotificationCategory, string][] = [
    ['generation', 'API 生成'], ['analysis', '文字 / 视频分析'], ['agent', 'Agent / 分镜'], ['chat', '对话'],
];

function CategoryToggle({ category, label }: { category: TaskNotificationCategory; label: string }) {
    const enabled = useSyncExternalStore(subscribeTaskNotifications, () => getTaskNotificationCategoryEnabled(category), () => true);
    return <div className="settings-notify-row">
        <span className="settings-notify-label">{tUi(label)}</span>
        <SettingsToggle checked={enabled} label={tUi(label)} onChange={next => {
            try { setTaskNotificationCategoryEnabled(category, next); } catch { /* 保存失败时保持原开关 */ }
        }} />
    </div>;
}
export function TaskNotificationSettings() {
    useUiLanguage();
    const enabled = useSyncExternalStore(subscribeTaskNotifications, getTaskNotificationsEnabled, () => false);
    const supported = isTauriEnvironment();

    const toggle = (next: boolean) => {
        try {
            setTaskNotificationsEnabled(next);
        } catch { /* 保存失败时保持原开关 */ }
    };

    return (
        <SettingsPreferenceRow
            title={tUi("任务完成系统通知")}
            description={supported
                ? tUi("所选类型的任务完成后发送系统通知，显示任务、模型、完成时间与耗时。失败或取消不提醒。总开关默认关闭。")
                : tUi("系统通知仅在桌面版提供。")}
            action={<SettingsToggle checked={enabled} onChange={toggle} disabled={!supported} label={tUi("任务完成系统通知")} />}
        >
            {supported && enabled ? (
                <div className="settings-notify-list">
                    {categories.map(([category, label]) => <CategoryToggle key={category} category={category} label={label} />)}
                </div>
            ) : null}
        </SettingsPreferenceRow>
    );
}

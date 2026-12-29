import React, { useRef, useState } from 'react';
import { SettingsPreferenceRow } from '../../settings/SettingsPreferenceRow';
import { SettingsToggle } from '../../settings/SettingsToggle';
import { FeatureModeRow, FeatureMoreSection, FeatureSliderRow } from '../canvasFeatureRows';
import {
    playTaskSound,
    TASK_SOUND_CUSTOM_MAX_BYTES,
    updateTaskSoundSettings,
    useTaskSoundSettings,
    type TaskSoundKind,
    type TaskSoundPreset,
} from '../../../utils/taskCompletionSound';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


function readFileAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
}

export const CanvasFeatureSoundPane: React.FC = () => {
    useUiLanguage();
    const sound = useTaskSoundSettings();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [error, setError] = useState('');

    const preview = (kind: TaskSoundKind = 'success', preset?: TaskSoundPreset) => {
        void playTaskSound(kind, preset ? { preset } : {}).catch(() => setError(tUi("无法播放该音频。")));
    };

    const update = (patch: Parameters<typeof updateTaskSoundSettings>[0]) => {
        try {
            updateTaskSoundSettings(patch);
            setError('');
            return true;
        } catch {
            setError(tUi("保存失败，存储空间不足。"));
            return false;
        }
    };

    const handleFile = async (file: File | undefined) => {
        if (!file) return;
        if (!file.type.startsWith('audio/')) {
            setError(tUi("请选择音频文件。"));
            return;
        }
        if (file.size > TASK_SOUND_CUSTOM_MAX_BYTES) {
            setError(tUi("音频不能超过 1MB，建议裁成 2 秒以内。"));
            return;
        }
        try {
            const dataUrl = await readFileAsDataUrl(file);
            if (update({ preset: 'custom', customDataUrl: dataUrl, customName: file.name })) preview('success', 'custom');
        } catch {
            setError(tUi("读取音频失败。"));
        }
    };

    const presetOptions = [
        { id: 'crystal', label: tUi("水晶") },
        { id: 'droplet', label: tUi("水滴") },
        { id: 'chime', label: tUi("风铃") },
        { id: 'ding', label: tUi("叮") },
        ...(sound.customDataUrl ? [{ id: 'custom', label: tUi("自定义") }] : []),
    ];

    const moreSummary = [
        sound.customName ? tUi('自定义：{0}', sound.customName) : tUi('默认音色'),
        sound.onlyWhenHidden ? tUi('仅后台提醒') : tUi('前后台均提醒'),
    ].join(' · ');

    return (
        <div className="space-y-6">
            <SettingsPreferenceRow
                title={tUi("完成提示音")}
                description={tUi("任务完成时播放一声提示（同批仅响一次）。")}
                action={
                    <SettingsToggle
                        checked={sound.enabled}
                        onChange={() => update({ enabled: !sound.enabled })}
                        label={tUi("完成提示音")}
                    />
                }
            />
            <FeatureModeRow
                title={tUi("音色")}
                description={tUi("点选即试听。")}
                value={sound.preset}
                options={presetOptions}
                onChange={(id) => {
                    const preset = id as TaskSoundPreset;
                    update({ preset });
                    preview('success', preset);
                }}
            />
            <FeatureSliderRow
                title={tUi("音量")}
                description={tUi("仅调整提示音，松手后试听。")}
                min={0}
                max={100}
                step={1}
                value={sound.volume}
                valueLabel={`${sound.volume}%`}
                formatValue={(value) => `${Math.round(value)}%`}
                commitOnRelease
                onChange={(value) => {
                    update({ volume: value });
                    preview();
                }}
            />
            <SettingsPreferenceRow
                title={tUi("失败提示音")}
                description={tUi("任务失败时播放低音提醒。")}
                action={
                    <div className="settings-mode-pills">
                        <button type="button" className="settings-pill-btn" onClick={() => preview('failure')}>
                            {tUi("试听")}
                        </button>
                        <SettingsToggle
                            checked={sound.playOnFailure}
                            onChange={() => update({ playOnFailure: !sound.playOnFailure })}
                            label={tUi("失败提示音")}
                        />
                    </div>
                }
            />
            <FeatureMoreSection title={tUi("更多声音选项")} summary={moreSummary}>
                <SettingsPreferenceRow
                    title={tUi("自定义音频")}
                    description={
                        sound.customName
                            ? tUi("当前：{0}", sound.customName)
                            : tUi("上传 1MB 以内的 mp3 / wav / ogg。")
                    }
                    action={
                        <div className="settings-mode-pills">
                            <button type="button" className="settings-pill-btn" onClick={() => fileInputRef.current?.click()}>
                                {sound.customName ? tUi("更换") : tUi("上传")}
                            </button>
                            {sound.customDataUrl ? (
                                <button
                                    type="button"
                                    className="settings-pill-btn"
                                    onClick={() => update({ customDataUrl: '', customName: '' })}
                                >
                                    {tUi("移除")}
                                </button>
                            ) : null}
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept="audio/*"
                                hidden
                                aria-label={tUi("上传")}
                                onChange={(event) => {
                                    void handleFile(event.target.files?.[0]);
                                    event.target.value = '';
                                }}
                            />
                        </div>
                    }
                />
                <SettingsPreferenceRow
                    title={tUi("仅在后台时提示")}
                    description={tUi("窗口聚焦时不响，切到其他应用时提醒。")}
                    action={
                        <SettingsToggle
                            checked={sound.onlyWhenHidden}
                            onChange={() => update({ onlyWhenHidden: !sound.onlyWhenHidden })}
                            label={tUi("仅在后台时提示")}
                        />
                    }
                />
            </FeatureMoreSection>
            {error ? <p className="settings-pref-desc" role="alert">{error}</p> : null}
        </div>
    );
};

import React, { memo } from 'react';
import type { DirectorSceneSettings } from '../types';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


interface ViewSettingsPopoverProps {
    settings: DirectorSceneSettings;
    onChange: (patch: Partial<DirectorSceneSettings>) => void;
    children?: React.ReactNode;
}

const TOGGLES: Array<{ key: keyof DirectorSceneSettings; label: string; defaultOn: boolean }> = [
    { key: 'showGrid', label: '网格', defaultOn: true },
    { key: 'showGround', label: '地面', defaultOn: true },
    { key: 'showMotionPaths', label: '运动路径', defaultOn: true },
    { key: 'showHeightLines', label: '高度参考线', defaultOn: false },
    { key: 'showLabels', label: '对象名称', defaultOn: true },
    { key: 'showCanvasMask', label: '机位画幅遮罩', defaultOn: true },
];

const isOn = (settings: DirectorSceneSettings, key: keyof DirectorSceneSettings, fallback: boolean) => {
    const value = settings[key];
    return typeof value === 'boolean' ? value : fallback;
};

export const ViewSettingsPopover = memo<ViewSettingsPopoverProps>(({ settings, onChange, children }) => { useUiLanguage(); return ((
    <div className="w-52 rounded-xl border border-white/[0.08] bg-[#191919] p-2 shadow-[0_12px_32px_rgba(0,0,0,0.38)]">
        <div className="px-2 pb-1.5 pt-1 text-[10px] font-semibold text-zinc-200">{tUi("视图设置")}</div>
        <div className="space-y-0.5">
            {TOGGLES.map((item) => {
                const active = isOn(settings, item.key, item.defaultOn);
                return (
                    <button
                        key={item.key}
                        type="button"
                        onClick={() => onChange({ [item.key]: !active } as Partial<DirectorSceneSettings>)}
                        className="flex h-8 w-full items-center justify-between rounded-md px-2 text-left text-[11px] text-zinc-300 hover:bg-white/[0.06]"
                    >
                        <span>{tUi(item.label)}</span>
                        <span className={`h-3.5 w-3.5 rounded-sm border ${active ? 'border-cyan-300 bg-cyan-300' : 'border-white/25 bg-transparent'}`} />
                    </button>
                );
            })}
        </div>
        {children}
    </div>
)); });

ViewSettingsPopover.displayName = 'ViewSettingsPopover';

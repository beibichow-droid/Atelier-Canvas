import React from 'react';
import { getKlingOfficialModel, resolveKlingOfficialMode } from '../../config/klingOfficial';
import { GenSlidingSegmentedRow } from './SlidingSegmentedRow';

export function KlingOfficialSettings({ modelId, settings, isDark, hasReferenceVideo, onChange }: {
    modelId: string; settings: Record<string, unknown>; isDark: boolean; hasReferenceVideo?: boolean;
    onChange: (patch: Record<string, unknown>) => void;
}) {
    const model = getKlingOfficialModel(modelId);
    if (!model) return null;
    const motion = model.klingKind === 'motion';
    const mode = resolveKlingOfficialMode(modelId, settings);
    const elements = model.klingKind === 'omni' || model.type === 'Image' && model.modelName !== 'kling-v2-1' || model.modelName === 'kling-3.0';
    const voices = model.modelName === 'kling-4.0' || model.modelName === 'kling-2.6' && !motion;
    const row = (label: string, options: Array<{ value: string; label: string }>, value: string, change: (v: string) => void) =>
        <div className="mt-3"><div className="qiaodoumayi-gen-popover-label">{label}</div>
            <GenSlidingSegmentedRow isDark={isDark} ariaLabel={label} options={options} selected={value} onSelect={change} />
        </div>;
    const field = (label: string, key: string) => <label className="mt-3 block">
        <span className="qiaodoumayi-gen-popover-label block">{label}</span>
        <input aria-label={label} value={String(settings[key] || '')} placeholder="可选，多个 ID 用逗号分隔"
            onChange={e => onChange({ [key]: e.target.value })}
            className={`w-full rounded-lg border px-2 py-1.5 text-xs outline-none focus:ring-1 focus:ring-zinc-400 ${isDark ? 'border-white/10 bg-white/5 text-zinc-100' : 'border-black/10 bg-black/5 text-zinc-800'}`} />
    </label>;
    return <div className="qiaodoumayi-gen-size-section">
        {model.multiShot && mode !== 'edit' && !hasReferenceVideo && row('智能分镜', [{ value: 'on', label: '开启' }, { value: 'off', label: '关闭' }],
            settings.klingV3MultiShot !== false ? 'on' : 'off', v => onChange({ klingV3MultiShot: v === 'on', klingV3ShotType: 'intelligence' }))}
        {motion && row('人物朝向', [{ value: 'video', label: '跟随视频 · 最长 30 秒' }, ...(settings.klingOfficialElementIds ? [] : [{ value: 'image', label: '跟随图片 · 最长 10 秒' }])],
            !settings.klingOfficialElementIds && settings.characterOrientation === 'image' ? 'image' : 'video', v => onChange({ characterOrientation: v }))}
        {mode === 'edit' && !model.modelName.startsWith('kling-4.') && row('源视频声音', [{ value: 'yes', label: '保留' }, { value: 'no', label: '移除' }],
            settings.klingVideoKeepSound === 'no' ? 'no' : 'yes', v => onChange({ klingVideoKeepSound: v }))}
        {elements && field('官方主体 ID', 'klingOfficialElementIds')}
        {voices && field('官方音色 ID', 'klingOfficialVoiceIds')}
    </div>;
}

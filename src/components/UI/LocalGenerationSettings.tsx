import React from 'react';
import { GenSlidingSegmentedRow } from './SlidingSegmentedRow';
import { getLocalGenerationOptions, type LocalGenerationSettings as Settings } from '../../utils/localGenerationOptions';
import { tUi } from '../../i18n/uiLanguage';

export function localGenerationSummary(model: 'flux' | 'h3', settings: Settings) {
    const options = getLocalGenerationOptions(model, settings);
    const label = options.generationMode === 'fast' ? '快速' : options.generationMode === 'high' ? '高质量' : '标准';
    return model === 'h3' ? `${label} · ${options.generateAudio ? '有声音' : '无声音'}`
        : `${label}${options.faceOptimizationEnabled ? ' · 人脸优化' : ''}`;
}

export function LocalGenerationSettings({ model, settings, isDark, onChange }: {
    model: 'flux' | 'h3'; settings: Settings; isDark: boolean;
    onChange: (patch: Settings) => void;
}) {
    const options = getLocalGenerationOptions(model, settings);
    return <div className="qiaodoumayi-gen-size-section mt-3">
        <div className="qiaodoumayi-gen-popover-label">{tUi('生成模式')}</div>
        <GenSlidingSegmentedRow isDark={isDark} ariaLabel={tUi('生成模式')}
            options={[{ value: 'fast', label: '快速' }, { value: 'standard', label: '标准' },
                ...(model === 'flux' ? [{ value: 'high', label: '高质量' }] : [])]}
            selected={options.generationMode}
            onSelect={(value) => onChange(model === 'h3' ? { localVideoGenerationMode: value } : { localImageGenerationMode: value })} />
        {model === 'h3' ? <div className="mt-3">
            <div className="qiaodoumayi-gen-popover-label">{tUi('声音')}</div>
            <GenSlidingSegmentedRow isDark={isDark} ariaLabel={tUi('声音')}
                options={[{ value: 'on', label: '有声音' }, { value: 'off', label: '无声音' }]}
                selected={options.generateAudio ? 'on' : 'off'}
                onSelect={(value) => onChange({ localGenerateAudio: value === 'on' })} />
        </div> : <div className="mt-3">
            <div className="flex items-center justify-between gap-3">
                <span className="qiaodoumayi-gen-popover-label !mb-0">{tUi('人脸优化')}</span>
                <button type="button" role="switch" aria-label={tUi('人脸优化')}
                    aria-checked={options.faceOptimizationEnabled}
                    onClick={() => onChange({ localFaceOptimization: !options.faceOptimizationEnabled })}
                    className={`relative h-6 w-10 shrink-0 rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${options.faceOptimizationEnabled ? (isDark ? 'bg-zinc-400' : 'bg-zinc-700') : (isDark ? 'bg-zinc-700' : 'bg-zinc-300')}`}>
                    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${options.faceOptimizationEnabled ? 'left-0.5 translate-x-4' : 'left-0.5'}`} />
                </button>
            </div>
            <p className={`mt-2 text-[11px] leading-relaxed ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{tUi('耗时增加，容貌或表情可能变化')}</p>
        </div>}
    </div>;
}

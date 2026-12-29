import React from 'react';
import { X } from 'lucide-react';
import type { DirectorSceneSettings } from '../../director3d/types';
import { tUi } from '../../../i18n/uiLanguage';

const SLIDERS: { key: keyof DirectorSceneSettings; label: string; min: number; max: number; step: number; fallback: number }[] = [
    { key: 'exposure', label: '曝光', min: 0.2, max: 3, step: 0.05, fallback: 1 },
    { key: 'ambientIntensity', label: '环境光', min: 0, max: 3, step: 0.05, fallback: 0.58 },
    { key: 'keyIntensity', label: '主光', min: 0, max: 6, step: 0.05, fallback: 1.4 },
    { key: 'fillIntensity', label: '补光', min: 0, max: 3, step: 0.05, fallback: 0.5 },
    { key: 'keyAzimuth', label: '主光方位', min: -180, max: 180, step: 1, fallback: 39 },
    { key: 'keyElevation', label: '主光高度', min: 0, max: 90, step: 1, fallback: 51 },
];

interface Props {
    settings: DirectorSceneSettings;
    left: number;
    top: number;
    onChange: (patch: Partial<DirectorSceneSettings>, transient?: boolean) => void;
    onClose: () => void;
}

export function PrevisLightPanel({ settings, left, top, onChange, onClose }: Props) {
    return (
        <div className="previs-stage-panel" style={{ left, top }} role="dialog" aria-label={tUi('灯光与环境')} onPointerDown={e => e.stopPropagation()}>
            <div className="previs-stage-panel-head">
                <div className="previs-stage-panel-title">{tUi('灯光与环境')}</div>
                <button type="button" className="previs-icon-btn" onClick={onClose} aria-label={tUi('关闭')}><X size={16} strokeWidth={1.25} /></button>
            </div>
            <div style={{ paddingBottom: 10 }}>
                {SLIDERS.map(item => {
                    const value = Number(settings[item.key] ?? item.fallback);
                    return (
                        <label key={item.key} className="previs-field">
                            <span>{tUi(item.label)}</span>
                            <input type="range" min={item.min} max={item.max} step={item.step} value={value}
                                onChange={e => onChange({ [item.key]: Number(e.target.value) } as Partial<DirectorSceneSettings>, true)}
                                onPointerUp={e => onChange({ [item.key]: Number((e.target as HTMLInputElement).value) } as Partial<DirectorSceneSettings>)}
                                onKeyUp={e => onChange({ [item.key]: Number((e.target as HTMLInputElement).value) } as Partial<DirectorSceneSettings>)} />
                            <output>{item.step < 1 ? value.toFixed(2) : Math.round(value)}</output>
                        </label>
                    );
                })}
                <label className="previs-field">
                    <span>{tUi('背景色')}</span>
                    <input type="color" value={settings.skyColor} onChange={e => onChange({ skyColor: e.target.value })} />
                    <output />
                </label>
                <label className="previs-field">
                    <span>{tUi('地面网格')}</span>
                    <input type="checkbox" checked={settings.showGrid !== false} onChange={e => onChange({ showGrid: e.target.checked })} style={{ justifySelf: 'start' }} />
                    <output />
                </label>
            </div>
        </div>
    );
}

import { useEffect, useRef, useState } from 'react';
import { ImagePlus, RotateCcw, X } from 'lucide-react';
import { tUi } from '../../i18n/uiLanguage';
import { DEFAULT_MATERIAL, type LocalMark, type MaterialParams } from './localEdit';
import { loadLocalImage } from './localEditRuntime';
import { createMaterialRenderer } from './materialPreview';

const sliders = [
    ['textureScale', '纹理平铺', 25, 300], ['roughness', '粗糙度', 0, 100], ['bumpStrength', '凹凸', 0, 100],
    ['metalness', '金属度', 0, 100], ['specularIntensity', '高光', 0, 100], ['sheen', '柔光衰减', 0, 100],
] as const;

export function LocalMaterialEditor({ mark, disabled, onChange, onPickTexture }: {
    mark: LocalMark; disabled: boolean; onChange: (patch: Partial<LocalMark>) => void; onPickTexture: () => void;
}) {
    const preview = useRef<HTMLCanvasElement>(null), renderer = useRef<ReturnType<typeof createMaterialRenderer> | null>(null);
    const [texture, setTexture] = useState<HTMLCanvasElement>(), [error, setError] = useState('');
    const [ready, setReady] = useState(false);
    useEffect(() => {
        try { renderer.current = createMaterialRenderer(); setReady(true); }
        catch { setError('材质球预览不可用，请检查硬件加速。'); }
        return () => { renderer.current?.dispose(); renderer.current = null; };
    }, []);
    useEffect(() => {
        let active = true; setTexture(undefined); if (renderer.current) setError('');
        if (mark.texture) void loadLocalImage(mark.texture).then(image => { if (active) setTexture(image); }).catch(e => { if (active) setError(e.message); });
        return () => { active = false; };
    }, [mark.texture?.assetId, mark.texture?.url]);
    useEffect(() => {
        const timer = window.setTimeout(() => {
            if (!renderer.current || !preview.current) return;
            try {
                const card = renderer.current.render(mark.material, texture), canvas = preview.current;
                canvas.width = card.width; canvas.height = card.height; canvas.getContext('2d')!.drawImage(card, 0, 0);
            } catch { setError('材质预览失败，请重新打开此目标。'); }
        }, 50);
        return () => clearTimeout(timer);
    }, [mark.material, texture, ready]);
    const change = (key: keyof MaterialParams, value: string | number) => onChange({ material: { ...mark.material, [key]: value } });
    return <div className="le-material">
        <canvas ref={preview} className="le-material-preview" aria-label={tUi('材质参考：左侧纹理，右侧材质球')} />
        <div className="le-preview-labels"><span>{tUi('纹理与颜色')}</span><span>{tUi('表面质感')}</span></div>
        {error && <p role="alert" className="le-error">{tUi(error)}</p>}
        <div className="le-texture-row"><button onClick={onPickTexture} disabled={disabled}><ImagePlus size={14} />{mark.texture?.name || tUi('添加纹理')}</button>
            {mark.texture && <button aria-label={tUi('移除纹理')} disabled={disabled} onClick={() => onChange({ texture: undefined })}><X size={14} /></button>}
            <button aria-label={tUi('重置材质参数')} title={tUi('重置材质参数')} disabled={disabled} onClick={() => onChange({ material: { ...DEFAULT_MATERIAL } })}><RotateCcw size={14} /></button></div>
        <label className="le-color"><span>{tUi('基础色')}</span><input aria-label={tUi('材质基础色')} type="color" value={mark.material.color} disabled={disabled} onChange={e => change('color', e.target.value)} /><span>{mark.material.color.toUpperCase()}</span></label>
        {sliders.map(([key, label, min, max]) => <label className="le-slider" key={key}><span>{tUi(label)}</span>
            <input type="range" aria-label={tUi(label)} min={min} max={max} step={1} value={mark.material[key]} disabled={disabled} onChange={e => change(key, Number(e.target.value))} /><output>{Math.round(mark.material[key])}</output></label>)}
        {(['dirtiness', 'scratches'] as const).map(key => <div className="le-levels" key={key}><span>{tUi(key === 'dirtiness' ? '脏旧' : '划痕')}</span><div>
            {['无', '轻微', '少量', '明显', '强烈'].map((label, index) => <button key={label} disabled={disabled} aria-pressed={mark.material[key] === index * 25} onClick={() => change(key, index * 25)}>{tUi(label)}</button>)}</div></div>)}
    </div>;
}

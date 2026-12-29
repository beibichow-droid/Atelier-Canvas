import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { Mesh, Object3D, Texture } from 'three';
import { NodeParamDropdown, type NodeDropdownActive } from '../../components/UI/NodeParamDropdown';
import { commitPixelStyle, disposePixelStyle, parsePixelSettings, pixelPreset, pixelTargetMeshes, preparePixelStyle, readPixelSettings, updatePixelSettings, type Hd2dPixelSettings, type PreparedPixelStyle } from './hd2dPixelStyle';

export interface Hd2dPixelPanelProps {
    root: Object3D | null; mesh: Mesh | null; disabled: boolean;
    isDark: boolean; activeDropdown: NodeDropdownActive; setActiveDropdown: Dispatch<SetStateAction<NodeDropdownActive>>;
    settings?: Hd2dPixelSettings; onSettingsChange?: (settings: Hd2dPixelSettings) => void;
    mutate: (label: string, edit: (root: Object3D, signal: AbortSignal) => Promise<void>) => void;
}
function TextureThumb({ texture, label }: { texture: Texture; label: string }) {
    const ref = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const canvas = ref.current, context = canvas?.getContext('2d'); if (!canvas || !context) return;
        context.clearRect(0, 0, canvas.width, canvas.height); context.imageSmoothingEnabled = false;
        const source = texture.image as { width?: number; height?: number; data?: Uint8Array | Uint8ClampedArray }, width = source?.width || 0, height = source?.height || 0; if (!width || !height) return;
        const scale = Math.min(canvas.width / width, canvas.height / height), w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale)), x = Math.floor((canvas.width - w) / 2), y = Math.floor((canvas.height - h) / 2);
        if (source.data instanceof Uint8Array || source.data instanceof Uint8ClampedArray) {
            const pixels = context.createImageData(w, h);
            for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) { const index = (Math.min(height - 1, Math.floor(py / h * height)) * width + Math.min(width - 1, Math.floor(px / w * width))) * 4; pixels.data.set(source.data.subarray(index, index + 4), (py * w + px) * 4); }
            context.putImageData(pixels, x, y);
        } else try { context.drawImage(texture.image as CanvasImageSource, x, y, w, h); } catch { /* Unsupported images are reported by the processing step before this preview exists. */ }
    }, [texture]);
    return <figure style={{ margin: 0, minWidth: 0 }}><canvas ref={ref} width={256} height={192} aria-label={label} style={{ display: 'block', width: '100%', border: '1px solid var(--studio-border)', borderRadius: 6, background: 'var(--studio-bg)' }} /><figcaption style={{ textAlign: 'center', paddingTop: 5 }}>{label}</figcaption></figure>;
}

export function Hd2dPixelPanel({ root, mesh, disabled, isDark, activeDropdown, setActiveDropdown, settings, onSettingsChange, mutate }: Hd2dPixelPanelProps) {
    const [local, setLocal] = useState(() => settings ?? readPixelSettings(root)), [preview, setPreview] = useState<PreparedPixelStyle | null>(null), [previewIndex, setPreviewIndex] = useState(0), [message, setMessage] = useState(''), [progress, setProgress] = useState<{ done: number; total: number; name: string } | null>(null);
    const pending = useRef<AbortController | null>(null), currentPreview = useRef<PreparedPixelStyle | null>(null), options = parsePixelSettings(settings ?? local), signature = JSON.stringify(options), busy = disabled || !!progress;
    useEffect(() => { pending.current?.abort(); if (currentPreview.current) disposePixelStyle(currentPreview.current); currentPreview.current = null; setPreview(null); setProgress(null); setPreviewIndex(0); }, [root, mesh, signature]);
    useEffect(() => () => { pending.current?.abort(); if (currentPreview.current) disposePixelStyle(currentPreview.current); }, []);
    useEffect(() => { if (!settings) setLocal(readPixelSettings(root)); }, [root, settings]);
    const change = (patch: Partial<Hd2dPixelSettings>) => { const next = updatePixelSettings(options, patch); setLocal(next); onSettingsChange?.(next); setMessage('参数已更新，请重新生成预览。'); };
    const preset = (style: 'crisp' | 'classic') => { const next = pixelPreset(options, style); setLocal(next); onSettingsChange?.(next); setMessage('已锁定当前画风，处理前可先查看真实贴图预览。'); };
    let meshCount = 0; try { if (root) meshCount = pixelTargetMeshes(root, options.scope, mesh).length; } catch { /* The run action displays the selection guidance. */ }
    const dropdown = (label: string, key: keyof Hd2dPixelSettings, choices: [string, string][], read: (value: string) => unknown = value => value, inactive = false) => <div className="hd-editor-field"><span>{label}</span><NodeParamDropdown scopeId="hd2d-editor" dropdownType={`pixel-${key}`} ariaLabel={label} value={String(options[key])} options={choices.map(([value, label]) => ({ value, label }))} onSelect={value => change({ [key]: read(value) })} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={busy || inactive} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div>;
    const check = (label: string, key: 'unifiedPalette' | 'nearest' | 'mipmaps' | 'dither' | 'styleLocked', inactive = false) => <label><input type="checkbox" checked={options[key]} disabled={busy || inactive} onChange={event => change({ [key]: event.target.checked })} /> {label}</label>;
    const prepare = async () => {
        if (!root) return; pending.current?.abort(); const controller = new AbortController(); pending.current = controller;
        if (currentPreview.current) disposePixelStyle(currentPreview.current); currentPreview.current = null; setPreview(null); setProgress({ done: 0, total: meshCount, name: '' }); setMessage('');
        try {
            const result = await preparePixelStyle(root, options, controller.signal, mesh, (done, total, name) => { if (!controller.signal.aborted) setProgress({ done, total, name }); });
            if (controller.signal.aborted) { disposePixelStyle(result); return; }
            currentPreview.current = result; setPreview(result); setPreviewIndex(0); setMessage(`已完成 ${result.meshCount} 个网格的真实处理预览；当前模型尚未改变。`);
        } catch (error) { if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : '像素处理失败，当前模型已保留。'); }
        finally { if (!controller.signal.aborted) setProgress(null); }
    };
    const shown = preview?.previews[Math.min(previewIndex, Math.max(0, preview.previews.length - 1))];
    return <section className="hd-editor-section">
        <strong>像素画风</strong>
        <div className="hd-editor-row"><button disabled={busy} aria-pressed={options.blockSize === 4 && options.paletteSize === 32 && options.sampling === 'representative'} onClick={() => preset('crisp')}>清晰 · 4 px / 32 色</button><button disabled={busy} aria-pressed={options.blockSize === 8 && options.paletteSize === 16 && options.sampling === 'representative'} onClick={() => preset('classic')}>经典 · 8 px / 16 色</button></div>
        {check('锁定画风', 'styleLocked')}<small>预设锁定色块、颜色和取色方式；UV 安全建议不会覆盖这些选择。</small>
        {dropdown('作用范围', 'scope', [['all', `整个模型 · ${root ? (() => { try { return pixelTargetMeshes(root, 'all').length; } catch { return 0; } })() : 0} 个网格`], ['current', '当前网格']])}
        {dropdown('处理方式', 'mode', [['texture', '保留 UV · 仅像素化贴图'], ['align', '整理 UV · 同步重烘焙'], ['box', '盒式投影 · 统一像素方向']])}
        {dropdown('投影方向', 'direction', [['model', '整体方向 · 所有零件统一'], ['local', '零件方向 · 各自跟随旋转'], ['world', '世界方向 · 对齐场景坐标']], undefined, options.mode !== 'box')}
        {options.mode !== 'box' && <small>保留或整理原 UV 时不会改变模型的投影坐标系。</small>}
        {options.mode !== 'texture' && dropdown('重烘焙尺寸', 'atlasSize', [128, 256, 512, 1024, 2048, 4096].map(size => [String(size), `${size} × ${size}`]), Number)}
        <details><summary>像素与透明设置</summary><div className="hd-editor-section">
            <label className="hd-editor-field"><span>像素块</span><input aria-label="像素块尺寸" type="number" min={1} max={64} step={1} value={options.blockSize} disabled={busy} onChange={event => { const value = Number(event.target.value); if (Number.isFinite(value)) change({ blockSize: value }); }} /></label>
            {dropdown('颜色数量', 'paletteSize', [['0', '保留原色'], ['32', '自适应 32 色'], ['16', '自适应 16 色'], ['8', '自适应 8 色']], Number)}
            {dropdown('色块取色', 'sampling', [['representative', '原图代表色'], ['average', '平均色']])}
            {dropdown('透明边缘', 'alpha', [['preserve', '保留柔和透明'], ['cutout', '像素硬边']])}
            {check('多贴图共用调色板', 'unifiedPalette', !options.paletteSize)}{check('最近邻采样', 'nearest')}{check('远景 Mipmap', 'mipmaps')}{check('像素抖动', 'dither', !options.paletteSize)}
        </div></details>
        <div className="hd-editor-row"><button disabled={busy || !root} onClick={() => void prepare()}>生成处理预览</button>{progress && <button onClick={() => { pending.current?.abort(); setProgress(null); setMessage('已停止，当前模型没有改变。'); }}>停止</button>}</div>
        {progress && <div role="status"><progress aria-label="批量像素预览进度" max={Math.max(1, progress.total)} value={progress.done} style={{ width: '100%' }} /><small>{progress.done} / {progress.total} · {progress.name || '准备贴图'}</small></div>}
        {preview && shown && <>
            {preview.previews.length > 1 && <NodeParamDropdown scopeId="hd2d-editor" dropdownType="pixel-preview-texture" ariaLabel="对比贴图" value={String(previewIndex)} options={preview.previews.map((value, index) => ({ value: String(index), label: value.label }))} onSelect={value => setPreviewIndex(Number(value))} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={busy} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} />}
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 8 }}><TextureThumb texture={shown.before} label="处理前" /><TextureThumb texture={shown.after} label="处理后" /></div>
            <small>{preview.textureCount} 张颜色贴图 · {preview.settings.paletteSize ? `${preview.settings.unifiedPalette ? '统一' : '每张'}最多 ${preview.settings.paletteSize} 色` : '保留原色'} · 每块 {preview.settings.blockSize} px</small>
            <button disabled={busy} onClick={() => mutate('应用整批像素画风', async (target, signal) => { signal.throwIfAborted(); try { commitPixelStyle(target, preview); } catch (error) { setMessage(error instanceof Error ? error.message : '提交失败，请重试。'); throw error; } })}>应用到 {preview.meshCount} 个网格</button>
        </>}
        {message && <p role="status">{message}</p>}
    </section>;
}

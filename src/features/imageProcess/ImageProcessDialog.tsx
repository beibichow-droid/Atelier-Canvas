import { RoundedSelect } from '../../components/UI/RoundedSelect';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, LockKeyhole, X } from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { fitImageDimensions, formatImageBytes, loadProcessImage, processImage, type ImageFormat, type ImageProcessRequest, type ImageProcessResult } from './imageProcess';
import './imageProcess.css';

type Props = {
    request: ImageProcessRequest;
    isDark: boolean;
    isCurrent: () => boolean;
    onClose: () => void;
    onComplete: (result: ImageProcessResult) => void;
};

export default function ImageProcessDialog({ request, isDark, isCurrent, onClose, onComplete }: Props) {
    useUiLanguage();
    const dialogRef = useRef<HTMLDialogElement>(null);
    const activeRef = useRef(false);
    const busyRef = useRef(false);
    const [source, setSource] = useState<Awaited<ReturnType<typeof loadProcessImage>> | null>(null);
    const [width, setWidth] = useState('');
    const [height, setHeight] = useState('');
    const [format, setFormat] = useState<ImageFormat>('png');
    const [quality, setQuality] = useState(80);
    const [targetKB, setTargetKB] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        const dialog = dialogRef.current!;
        const previousFocus = document.activeElement as HTMLElement | null;
        dialog.showModal();
        activeRef.current = true;
        let disposed = false;
        let loaded: Awaited<ReturnType<typeof loadProcessImage>> | undefined;
        void request.loadSource().then(loadProcessImage).then(result => {
            loaded = result;
            if (disposed) { result.dispose(); return; }
            setSource(result);
            const size = fitImageDimensions(result.image.naturalWidth, result.image.naturalHeight, 1024);
            setWidth(String(size.width)); setHeight(String(size.height));
        }).catch(reason => { if (!disposed) setError(reason instanceof Error ? reason.message : '原图加载失败'); });
        return () => { disposed = true; activeRef.current = false; loaded?.dispose(); dialog.close(); previousFocus?.focus(); };
    }, [request]);

    const resize = (value: string, axis: 'width' | 'height') => {
        if (axis === 'width') setWidth(value); else setHeight(value);
        if (!source || !value || !Number.isFinite(Number(value))) return;
        const ratio = source.image.naturalWidth / source.image.naturalHeight;
        if (axis === 'width') setHeight(String(Math.max(1, Math.round(Number(value) / ratio))));
        else setWidth(String(Math.max(1, Math.round(Number(value) * ratio))));
    };
    const close = () => { if (!busyRef.current) onClose(); };
    const start = async () => {
        if (!source || busyRef.current) return;
        busyRef.current = true; setBusy(true); setError('');
        try {
            if (!isCurrent()) throw new Error('画布已切换，请重新打开缩图');
            const result = await processImage(source.image, { width: Number(width), height: Number(height), format, quality, targetKB: targetKB === '' ? undefined : Number(targetKB) });
            if (!activeRef.current || !isCurrent()) return;
            onComplete(result);
            onClose();
        } catch (reason) {
            if (activeRef.current) setError(reason instanceof Error ? reason.message : '图片处理失败，请重试');
        } finally {
            busyRef.current = false;
            if (activeRef.current) setBusy(false);
        }
    };

    return createPortal(<dialog ref={dialogRef} className={`image-process-dialog ${isDark ? 'is-dark' : ''}`}
        aria-labelledby="image-process-title" aria-describedby="image-process-description"
        onCancel={event => { event.preventDefault(); close(); }}
        onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
        onWheel={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
        <form onSubmit={event => { event.preventDefault(); void start(); }}>
            <header><div><h2 id="image-process-title">{tUi('图片处理')}</h2><p id="image-process-description">{tUi('调整图片尺寸、压缩大小或转换输出格式。')}</p></div>
                <button type="button" className="image-process-close" aria-label={tUi('关闭')} disabled={busy} onClick={close}><X size={19} /></button></header>
            <div className="image-process-body">
                <div className="image-process-source">
                    {source ? <img src={source.url} alt="" /> : <Loader2 className="animate-spin" size={24} />}
                    <div><strong title={request.name}>{request.name}</strong><p>{source ? `${source.image.naturalWidth} × ${source.image.naturalHeight} · ${formatImageBytes(source.bytes)}` : tUi(error ? '无法读取图片' : '正在读取原图…')}</p></div>
                </div>
                <fieldset disabled={busy || !source}>
                    <div className="image-process-field"><label htmlFor="image-process-format">{tUi('目标格式')}</label>
                        <RoundedSelect isDark={isDark} id="image-process-format" value={format} onValueChange={selectedValue => setFormat(selectedValue as ImageFormat)}><option value="png">PNG</option><option value="jpeg">JPEG</option><option value="webp">WebP</option></RoundedSelect>
                        <p>{tUi(format === 'png' ? '支持透明通道；质量 100 保留全色，降低质量会减少颜色以缩小文件。' : format === 'jpeg' ? '适合照片；不支持透明通道，透明区域将填充为白色。' : '支持透明通道；兼顾清晰度和文件大小。')}</p>
                    </div>
                    <div className="image-process-field"><div className="image-process-label"><span>{tUi('缩图尺寸')}</span><span className="image-process-muted"><LockKeyhole size={12} />{tUi('保持比例')}</span></div>
                        <div className="image-process-dimensions"><label>{tUi('宽')}<input aria-label={tUi('宽度')} type="number" min="1" max={source?.image.naturalWidth} step="1" required value={width} onChange={event => resize(event.target.value, 'width')} /><span>px</span></label><span>×</span><label>{tUi('高')}<input aria-label={tUi('高度')} type="number" min="1" max={source?.image.naturalHeight} step="1" required value={height} onChange={event => resize(event.target.value, 'height')} /><span>px</span></label></div>
                        <div className="image-process-presets">{[512, 1024, 2048, 0].map(edge => <button type="button" key={edge} onClick={() => {
                            if (!source) return;
                            const size = fitImageDimensions(source.image.naturalWidth, source.image.naturalHeight, edge || Infinity);
                            setWidth(String(size.width)); setHeight(String(size.height));
                        }}>{edge ? `${edge} px` : tUi('原尺寸')}</button>)}<span>{tUi('按最长边缩小')}</span></div>
                    </div>
                    <div className="image-process-field"><label className="image-process-label" htmlFor="image-process-quality">{tUi('压缩质量')}<output>{quality}</output></label>
                        <input id="image-process-quality" type="range" min="1" max="100" value={quality} style={{ '--image-process-progress': `${(quality - 1) / 99 * 100}%` } as CSSProperties} onChange={event => setQuality(Number(event.target.value))} />
                        <p>{tUi('值越高清晰度越高，文件通常越大。')}</p></div>
                    <div className="image-process-field"><label htmlFor="image-process-target">{tUi('目标文件大小')}</label>
                        <div className="image-process-target"><input id="image-process-target" type="number" min="1" step="1" placeholder={tUi('不限制')} value={targetKB} onChange={event => setTargetKB(event.target.value)} /><span>KB</span></div>
                        <p>{tUi('可选；保持设定尺寸，在所选质量以内寻找不超过目标大小的结果。')}</p></div>
                </fieldset>
                {error && <p className="image-process-error" role="alert">{tUi(error)}</p>}
            </div>
            <footer><span aria-live="polite">{tUi(busy ? '正在处理图片…' : '处理后作为新图片添加到画布')}</span><button type="button" disabled={busy} onClick={close}>{tUi('取消')}</button><button className="image-process-submit" type="submit" disabled={busy || !source}>{busy && <Loader2 size={14} className="animate-spin" />}{tUi(busy ? '处理中…' : '开始处理')}</button></footer>
        </form>
    </dialog>, document.body);
}

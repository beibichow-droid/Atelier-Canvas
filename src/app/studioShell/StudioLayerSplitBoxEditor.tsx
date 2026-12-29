import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { RectangleHorizontal, X } from 'lucide-react';
import { LayerSplitMarqueeOverlay } from '../../components/nodes/layerSplit/LayerSplitPanel';
import type { SplitBBox, SplitRegion } from '../../utils/layerSplit';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


/** 框选全屏：和标注工具同一套暗底、居中大图和顶部胶囊，只负责拉框和删除。 */
export function StudioLayerSplitBoxEditor({
    imageUrl, regions, onAdd, onRemove, onClose,
}: {
    imageUrl: string;
    regions: SplitRegion[];
    onAdd: (bbox: SplitBBox) => void;
    onRemove: (refId: string) => void;
    onClose: () => void;
}) {
    useUiLanguage();
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            onClose();
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [onClose]);

    return createPortal(
        <div className="fixed inset-0 z-[10050] overflow-hidden bg-black/55 backdrop-blur-[1px]" data-layer-split-box-editor onMouseDown={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-16 pb-10 pt-28">
                <div className="pointer-events-auto relative max-h-full max-w-full">
                    <div className="absolute bottom-full left-1/2 z-20 mb-4 flex -translate-x-1/2 items-center gap-1 rounded-full border border-white/10 bg-[#262626]/95 p-2 text-zinc-100 backdrop-blur-xl">
                        <button type="button" className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white" aria-label={tUi("关闭框选")} onClick={onClose}><X size={18} /></button>
                        <div className="mx-1 h-6 w-px bg-white/10" />
                        <div className="flex items-center gap-1 rounded-full bg-black/25 p-1">
                            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/16 text-white" aria-label={tUi("矩形框选")}><RectangleHorizontal size={18} /></span>
                        </div>
                        <button type="button" className="ml-1 flex h-8 shrink-0 items-center justify-center rounded-full bg-white px-4 text-xs font-medium text-zinc-900 hover:bg-zinc-200" onClick={onClose}>{tUi("保存")}</button>
                    </div>
                    <div className="relative max-h-[72vh] max-w-[78vw] overflow-hidden rounded-[30px] border border-white/10 bg-zinc-900">
                        <img src={imageUrl} alt={tUi("待框选图片")} draggable={false} className="block max-h-[72vh] max-w-[78vw] select-none object-contain" />
                        <LayerSplitMarqueeOverlay className="inset-0" regions={regions} isPicking onRegionAdd={onAdd} />
                        {regions.map((region, index) => {
                            const [x1, y1, x2, y2] = region.bbox;
                            return <button key={region.refId} type="button" className="absolute z-[90] flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full bg-black/70 text-white" style={{ left: `${x2 / 10}%`, top: `${y1 / 10}%` }} aria-label={tUi("删除框选 {0}", index + 1)} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); onRemove(region.refId); }}><X size={12} /></button>;
                        })}
                    </div>
                </div>
            </div>
        </div>,
        document.body,
    );
}

import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Plus, X } from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { useThumbnailHoverPreview } from '../../components/UI/useThumbnailHoverPreview';
import { useHorizontalWheelScroll } from '../../hooks/useHorizontalWheelScroll';


type ReferenceCard = {
    id: string; title: string; label: string; preview: ReactNode; details?: ReactNode;
    selectLabel: string; removeLabel: string; onSelect: () => void; onRemove: () => void;
};

/** 言绘和改图共用的参考图堆叠、展开与键盘交互。 */
export function StudioReferenceDeck({ items, expanded = false, disabled = false, onAdd }: {
    items: ReferenceCard[]; expanded?: boolean; disabled?: boolean; onAdd?: () => void;
}) {
    useUiLanguage();
    const scroll = useRef<HTMLDivElement>(null);
    useHorizontalWheelScroll(scroll, items.length > 0);
    const [target, setTarget] = useState<{ id: string; element: HTMLButtonElement; src: string; label: string } | null>(null);
    const { preview, isOpen } = useThumbnailHoverPreview(target && items.some(item => item.id === target.id) ? target : null);
    if (!items.length) return null;
    const rect = preview?.element.isConnected ? preview.element.getBoundingClientRect() : null;
    const hoverLabel = preview && /^@\d+$/.test(preview.label) ? '' : preview?.label || '';
    return <><div className={`sg-reference-deck${expanded ? ' is-expanded' : ''}`}
        style={{ '--sg-deck-width': `${Math.min(370, items.length * 72 + (onAdd ? 68 : 16))}px` } as CSSProperties}
        role="group" aria-label={tUi("{0} 个参考素材，悬停展开", items.length)}>
        <div className="sg-references" ref={scroll} onScroll={() => setTarget(null)}>{items.map(item => <div className="sg-reference" key={item.id}>
            <button type="button" className="sg-reference-thumb" aria-label={item.selectLabel}
                onMouseEnter={event => {
                    const element = event.currentTarget;
                    const image = element.querySelector('img');
                    const video = element.querySelector('video');
                    const src = image?.currentSrc || image?.src || video?.poster;
                    if (src) setTarget({ id: item.id, element, src, label: item.label });
                }}
                onMouseLeave={() => setTarget(null)}
                onMouseDown={event => { event.preventDefault(); setTarget(null); }} onClick={item.onSelect}>
                {item.preview}{/^@\d+$/.test(item.label) ? null : <span>{item.label}</span>}
            </button>
            <div className="sg-reference-info">{item.details}</div>
            <button type="button" className="sg-reference-remove" aria-label={item.removeLabel} onClick={item.onRemove}><X size={12} /></button>
        </div>)}{onAdd && <button type="button" className="sg-reference-add" aria-label={tUi("继续添加参考素材")} disabled={disabled} onClick={onAdd}><Plus size={18} /></button>}</div>
        <span className="sg-reference-count">{tUi('{0} 个参考', items.length)}</span>
    </div>
        {preview && rect && createPortal(<div className="thumbnail-hover-preview pointer-events-none fixed z-[10420]"
            data-studio-reference-deck-preview data-state={isOpen ? 'open' : 'closed'} role="tooltip" aria-label={hoverLabel || tUi("参考素材")}
            style={{ left: rect.left + rect.width / 2, top: rect.top - 8, transform: 'translate(-50%, -100%)' }}>
            <div className="thumbnail-hover-preview-card relative h-[100px] overflow-hidden rounded-[12px] bg-black"
                style={{ transformOrigin: `50% calc(100% + ${8 + rect.height / 2}px)` }}>
                <img src={preview.src} alt="" draggable={false} className="block h-[100px] w-auto object-cover" />
                {hoverLabel ? <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/60 to-transparent px-2 pb-[6px] pt-4 text-center text-[12px] text-white/[0.88]">{hoverLabel}</span> : null}
            </div>
        </div>, document.body)}
    </>;
}

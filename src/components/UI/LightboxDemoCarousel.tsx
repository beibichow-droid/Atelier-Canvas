import React from 'react';
import { Play } from 'lucide-react';
import { tUi } from '../../i18n/uiLanguage';
import './lightboxDemoCarousel.css';

export function LightboxDemoCarousel({ urls, types, thumbnails, index, imageSize, previewWidth, containerRef, ready, onSelect, children }: {
    urls: string[]; types?: Array<'image' | 'video'>; thumbnails?: string[]; index: number;
    imageSize?: { width: number; height: number }; ready: boolean;
    previewWidth?: number; containerRef: React.RefObject<HTMLDivElement>;
    onSelect: (index: number) => void; children: React.ReactNode;
}) {
    const sizePreview = (event: React.SyntheticEvent<HTMLImageElement>) => {
        const image = event.currentTarget;
        image.parentElement?.style.setProperty('--lightbox-preview-aspect', String(image.naturalWidth / image.naturalHeight));
    };
    return <div ref={containerRef} className="lightbox-demo-carousel" style={{ '--lightbox-image-width': imageSize && `${imageSize.width}px`, '--lightbox-image-height': imageSize && `${imageSize.height}px`, '--lightbox-preview-width': previewWidth === undefined ? undefined : `${previewWidth}px` } as React.CSSProperties} onClick={event => event.stopPropagation()}>
        {urls.map((url, position) => {
            let offset = (position - index + urls.length) % urls.length;
            if (offset > urls.length / 2) offset -= urls.length;
            if (Math.abs(offset) > 2) return null;
            const thumbnail = thumbnails?.[position];
            return <div key={position} className="lightbox-demo-slide" data-offset={offset} data-ready={offset === 0 && ready || undefined} aria-hidden={Math.abs(offset) > 1}>
                <button tabIndex={Math.abs(offset) === 1 ? 0 : -1} aria-hidden={offset === 0 || Math.abs(offset) > 1} aria-label={tUi(`查看第 ${position + 1} 张幻灯片`)} onClick={() => onSelect(position)}>
                    {types?.[position] === 'video' ? <>{thumbnail && <img src={thumbnail} alt="" decoding="async" draggable={false} onLoad={sizePreview} />}<span className="lightbox-demo-video-label"><Play size={26} />{tUi('视频')}</span></> : <img src={thumbnail || url} alt="" decoding="async" draggable={false} onLoad={sizePreview} />}
                </button>
                {offset === 0 && <div className="lightbox-demo-live">{children}</div>}
            </div>;
        })}
    </div>;
}

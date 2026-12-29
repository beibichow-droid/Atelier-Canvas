import { useEffect, useRef, useState } from 'react';
import type { PDFViewer } from 'pdfjs-dist/legacy/web/pdf_viewer.mjs';
import pdfStyles from 'pdfjs-dist/web/pdf_viewer.css?inline';
import { loadLocalPdf } from '../../utils/localSkillPdfRead';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


// Keep PDF.js' theme variables and annotation styles inside the existing reading pane.
const scopedStyles = `@scope (.studio-document-pdf) { ${pdfStyles.replace(/:root/g, ':scope')} }`;

export function StudioPdfDocument({ blob, zoom, name }: { blob: Blob; zoom: string; name: string }) {
    useUiLanguage();
    const container = useRef<HTMLDivElement>(null);
    const pages = useRef<HTMLDivElement>(null);
    const viewer = useRef<PDFViewer | null>(null);
    const latestZoom = useRef(zoom);
    latestZoom.current = zoom;
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(true);
    const applyZoom = () => {
        if (!viewer.current?.pagesCount) return;
        viewer.current.currentScaleValue = latestZoom.current === 'fit' ? 'page-width' : latestZoom.current;
        if (latestZoom.current === 'fit' && container.current) {
            const width = container.current.clientWidth;
            viewer.current.currentScale = Math.min(1, viewer.current.currentScale * Math.max(0.1, (width - 96) / width));
        }
    };
    useEffect(() => {
        const abort = new AbortController();
        let documentTask: ReturnType<typeof loadLocalPdf> | undefined;
        setError(''); setLoading(true);
        const resize = new ResizeObserver(() => { if (latestZoom.current === 'fit') applyZoom(); });
        if (container.current) resize.observe(container.current);
        void (async () => {
            // The core module initializes pdfjsLib before the viewer module is evaluated.
            const { PDFViewer, EventBus, PDFLinkService } = await import('pdfjs-dist/legacy/web/pdf_viewer.mjs');
            if (abort.signal.aborted) return;
            const eventBus = new EventBus();
            const linkService = new PDFLinkService({ eventBus });
            linkService.externalLinkEnabled = false;
            // PDF.js 6 supports abortSignal, but its distributed Options declaration omits it.
            const options = { container: container.current!, viewer: pages.current!, eventBus, linkService,
                annotationMode: 1, textLayerMode: 1, removePageBorders: true,
                enableAutoLinking: false, abortSignal: abort.signal };
            const pdfViewer = new PDFViewer(options);
            linkService.setViewer(pdfViewer);
            viewer.current = pdfViewer;
            eventBus.on('pagesinit', () => { applyZoom(); container.current?.scrollTo(0, 0); setLoading(false); });
            eventBus.on('pagerendered', ({ error: renderError }: { error?: Error }) => {
                if (renderError && !abort.signal.aborted) setError('这一页暂时无法显示，请重新打开文档。');
            });
            const bytes = new Uint8Array(await blob.arrayBuffer());
            if (abort.signal.aborted) return;
            documentTask = loadLocalPdf(bytes);
            const pdf = await documentTask.promise;
            if (!abort.signal.aborted) { linkService.setDocument(pdf); pdfViewer.setDocument(pdf); }
        })().catch(reason => {
            if (!abort.signal.aborted) { setError(reason instanceof Error ? reason.message : '文档页面无法打开'); setLoading(false); }
        });
        return () => {
            abort.abort(); resize.disconnect();
            viewer.current?.setDocument(null as never); viewer.current = null;
            void documentTask?.destroy();
        };
    }, [blob]);
    useEffect(applyZoom, [zoom]);
    return <div className="studio-document-pdf" aria-label={tUi("阅读 {0}", name)}>
        <style>{scopedStyles}</style>
        {loading || error ? <p role="status">{error || tUi("正在加载文档页面…")}</p> : null}
        <div ref={container} className="studio-document-pdf-scroll"><div ref={pages} className="pdfViewer" /></div>
    </div>;
}

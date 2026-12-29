import { RoundedSelect } from '../../components/UI/RoundedSelect';
import { Copy, Download, FileText, Maximize2, Minimize2, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { readChatDocumentSource, renderChatWordDocument, restoreChatWordSource } from '../../utils/chatDocumentPreview';
import { convertChatWordToPdf } from '../../utils/chatOfficePdf';
import { downloadBlob } from '../../utils/copyImageToClipboard';
import { copyTextToClipboard } from '../../utils/copyTextToClipboard';
import type { StudioHomeChatAttachment } from './studioHomeChatMessages';
import './studioDocumentPreview.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const StudioPdfDocument = lazy(() => import('./StudioPdfDocument').then(module => ({ default: module.StudioPdfDocument })));

type DocumentPages = { pdf: Blob; html?: never; width?: never; note?: never }
    | { html: string; width: number; pdf?: never; note?: string };

async function openDocumentPages(blob: Blob, name: string): Promise<DocumentPages> {
    if (/\.pdf$/i.test(name)) return { pdf: blob };
    let note = '';
    try {
        const pdf = await convertChatWordToPdf(blob, name);
        if (pdf) return { pdf };
    } catch (error) {
        const message = String(error);
        note = message.includes('DOCUMENT_ENGINE_UNAVAILABLE')
            ? '当前使用快速预览；本机未找到文档排版引擎。'
            : /convert_document_preview.*(?:not found|not allowed)|(?:unknown|unknown command)/i.test(message)
                ? '当前使用快速预览；请重启更新后的桌面程序以启用原版排版。'
                : '原版排版暂时不可用，当前使用快速预览。';
    }
    return { ...await renderChatWordDocument(blob), note };
}

export function StudioDocumentCard({ file, onOpen }: {
    file: StudioHomeChatAttachment;
    onOpen?: (file: StudioHomeChatAttachment) => void;
}) {
    useUiLanguage();
    const format = file.name.split('.').pop()?.toUpperCase() || '文档';
    const subtitle = file.content ? tUi("{0} · {1} 字", format, file.content.length) : format;
    const download = () => {
        if (!file.content) { onOpen?.(file); return; }
        downloadBlob(new Blob([file.content], { type: file.type || 'text/plain' }), file.name);
    };
    return <div className="studio-document-card">
        <FileText size={22} aria-hidden />
        <button type="button" className="studio-document-card__body" title={tUi("阅读 {0}", file.name)} onClick={() => onOpen?.(file)} disabled={!onOpen}>
            <strong>{file.name}</strong><small>{subtitle}</small>
        </button>
        <span className="studio-document-card__actions">
            <button type="button" aria-label={tUi("复制 {0}", file.name)} title={tUi("复制")} onClick={() => void copyTextToClipboard(file.content || file.name).catch(() => undefined)}><Copy size={15} /></button>
            <button type="button" aria-label={tUi("下载 {0}", file.name)} title={tUi("下载")} onClick={download}><Download size={15} /></button>
        </span>
    </div>;
}

export function StudioDocumentPreview({ file, source, onClose, headerExtra }: {
    file: StudioHomeChatAttachment;
    source?: Blob;
    onClose: () => void;
    headerExtra?: React.ReactNode;
}) {
    useUiLanguage();
    const [word, setWord] = useState<DocumentPages | null>(null);
    const [loading, setLoading] = useState(false);
    const [notice, setNotice] = useState('');
    const [textOnly, setTextOnly] = useState(false);
    const [original, setOriginal] = useState<Blob | null>(null);
    const [zoom, setZoom] = useState('fit');
    const [expanded, setExpanded] = useState(false);
    const [fitScale, setFitScale] = useState(1);
    const input = useRef<HTMLInputElement>(null);
    const generation = useRef(0);
    const frame = useRef<HTMLIFrameElement>(null);
    const pane = useRef<HTMLElement>(null);
    const paper = useRef<HTMLDivElement>(null);
    const isWord = /\.(docx?|docm|dotx|dotm)$/i.test(file.name);
    const isPdf = /\.pdf$/i.test(file.name);
    const isPaged = isWord || isPdf;
    const scale = zoom === 'fit' ? fitScale : Number(zoom);
    const applyZoom = () => {
        const body = frame.current?.contentDocument?.body;
        if (body) body.style.zoom = String(scale);
    };
    useEffect(() => {
        const request = ++generation.current;
        setWord(null); setOriginal(null); setNotice(''); setTextOnly(false); setZoom('fit');
        setLoading(isPaged);
        if (isPaged) {
            void (source ? Promise.resolve(source) : readChatDocumentSource(file)).then(async blob => {
                if (!blob) throw new Error('此会话缺少文档原文件。选择或拖入对应原件后，将直接显示文档页面；提取正文无法还原标题、高亮和分页。');
                const result = await openDocumentPages(blob, file.name);
                if (generation.current === request) { setWord(result); setOriginal(blob); }
            }).catch(error => {
                if (generation.current === request) setNotice(error instanceof Error ? error.message : '原文档页面暂时无法打开，请重新选择原文件。');
            }).finally(() => { if (generation.current === request) setLoading(false); });
        }
        return () => { generation.current++; };
    }, [file, source]);
    useEffect(() => {
        const observer = new ResizeObserver(() => {
            if (pane.current) setFitScale(Math.min(1, (pane.current.clientWidth - 16) / (word?.width || 890)));
        });
        if (pane.current) observer.observe(pane.current);
        return () => observer.disconnect();
    }, [word]);
    useEffect(applyZoom, [scale, word, textOnly]);
    useEffect(() => {
        paper.current?.scrollTo(0, 0);
    }, [file, textOnly]);
    const restore = async (picked: File) => {
        const request = ++generation.current;
        setLoading(true); setNotice('');
        try {
            const blob = await restoreChatWordSource(file, picked);
            const result = await openDocumentPages(blob, file.name);
            if (generation.current === request) { setOriginal(blob); setWord(result); setTextOnly(false); }
        } catch (error) {
            if (generation.current === request) setNotice(error instanceof Error ? error.message : '原文件无法打开');
        } finally { if (generation.current === request) setLoading(false); }
    };
    return <aside ref={pane} className={`studio-document-preview is-inline${expanded ? ' is-expanded' : ''}`} aria-label={tUi("附件阅读")}
        data-chat-file-drop-zone="document-reader"
        onDragOver={event => { event.preventDefault(); event.stopPropagation(); }}
        onDrop={event => {
            event.preventDefault(); event.stopPropagation();
            if (!isPaged || word) return;
            const picked = event.dataTransfer.files[0]; if (picked) void restore(picked);
        }}
        onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); expanded ? setExpanded(false) : onClose(); } }}>
        <header>
            <div className="studio-document-title" title={file.name}><FileText size={15} aria-hidden /><strong>{file.name}</strong></div>
            <div className="studio-document-actions">
            {word || !isPaged || textOnly ? <RoundedSelect isDark aria-label={tUi("文档缩放")} value={zoom} onValueChange={selectedValue => setZoom(selectedValue)}>
                <option value="fit">{tUi("适合宽度")}</option>
                {[0.5, 0.75, 1, 1.25, 1.5, 2].map(value => <option key={value} value={String(value)}>{value * 100}%</option>)}
            </RoundedSelect> : null}
            {word ? <button type="button" onClick={() => setTextOnly(value => !value)} title={textOnly ? tUi("查看原文档页面") : tUi("查看 AI 读取的文字")}>{textOnly ? tUi("原文") : tUi("正文")}</button> : null}
            {original ? <button type="button" aria-label={tUi("下载原文件")} title={tUi("下载原文件")} onClick={() => downloadBlob(original, file.name)}><Download size={16} /></button> : null}
            <button type="button" aria-label={expanded ? tUi("恢复分栏") : tUi("展开阅读区")} title={expanded ? tUi("恢复分栏") : tUi("展开阅读区")} onClick={() => setExpanded(value => !value)}>{expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
            {headerExtra}
            <button type="button" onClick={onClose} aria-label={tUi("关闭附件阅读")}><X size={18} /></button>
            </div>
        </header>
        <input ref={input} type="file" accept={isPdf ? '.pdf' : '.doc,.docx,.docm,.dotx,.dotm'} hidden aria-label={tUi("选择文档原文件")} onChange={event => {
            const picked = event.target.files?.[0]; event.target.value = ''; if (picked) void restore(picked);
        }} />
        {!loading && isPaged && !word ? <div className="studio-document-source-notice" role="status">
            <p>{notice}</p><div><button type="button" onClick={() => input.current?.click()}>{tUi("选择原文件")}</button>
            {file.content ? <button type="button" onClick={() => setTextOnly(value => !value)}>{textOnly ? tUi("收起提取正文") : tUi("阅读已提取正文")}</button> : null}</div>
        </div> : null}
        {word?.note && !textOnly ? <p className="studio-document-render-note" role="status">{word.note}</p> : null}
        {loading ? <p role="status">{tUi("正在打开文档…")}</p> : word && !textOnly ? (
            word.pdf ? <Suspense fallback={<p role="status">{tUi("正在加载文档阅读器…")}</p>}><StudioPdfDocument blob={word.pdf} zoom={zoom} name={file.name} /></Suspense>
                : <iframe ref={frame} title={tUi("阅读 {0}", file.name)} sandbox="allow-same-origin" srcDoc={word.html} onLoad={applyZoom} />
        ) : !isPaged || textOnly ? <div ref={paper} className="studio-document-paper-scroll">
            <div className="studio-document-paper-wrap" style={{ zoom: scale }}><article className="studio-document-paper">
                {isPaged ? <p className="studio-document-extraction-label">{tUi("提取正文 · 不包含原文件排版")}</p> : null}
                <pre>{file.content || '此消息未保留文档正文，请重新附加文件。'}</pre>
            </article></div>
        </div> : <div className="studio-document-empty"><FileText size={36} aria-hidden /><span>{tUi("原文档页面尚不可用")}</span></div>}
    </aside>;
}

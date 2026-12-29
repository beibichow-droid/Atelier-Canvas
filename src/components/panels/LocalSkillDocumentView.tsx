import { useMemo, useState } from 'react';
import { LocalSkillCodeView } from './LocalSkillCodeView';
import type { LocalSkillLoadedPreview } from '../../utils/localSkillPreview';
import './localSkillDocumentView.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function localSkillPreviewDocument(content: string, markdown: boolean, dark = true): string {
    // Keep generated HTML in an opaque origin, with no network, forms or parent access.
    const policy = `default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; script-src ${markdown ? "'none'" : "'unsafe-inline' data:"}; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'`;
    const style = markdown ? `html{color-scheme:dark}body{font:14px/1.8 system-ui,sans-serif;color:#d4d4d4;background:#171717;margin:0;padding:24px 26px;overflow-wrap:anywhere}h1,h2,h3{color:#eee;line-height:1.4;margin:1.25em 0 .6em}h1{font-size:25px}h2{font-size:20px}h3{font-size:17px}p,ul,ol{margin:.8em 0}a{color:#9bc9e8}pre{padding:14px;border:1px solid #ffffff12;border-radius:8px;background:#121212;overflow:auto;white-space:pre}code{font:12px/1.7 Consolas,monospace}p code,li code{background:#ffffff0d;padding:2px 5px;border-radius:4px}table{border-collapse:collapse;max-width:100%;display:block;overflow:auto}td,th{border:1px solid #ffffff20;padding:7px 12px}blockquote{margin:1em 0;padding-left:16px;border-left:3px solid #555;color:#aaa}hr{border:0;border-top:1px solid #ffffff16;margin:22px 0}img{max-width:100%}table.skill-frontmatter{display:table;width:100%;table-layout:fixed;margin:0 0 20px;font-size:13px;border:1px solid #ffffff14;border-radius:8px;border-collapse:separate;border-spacing:0;overflow:hidden}.skill-frontmatter th,.skill-frontmatter td{border:0;border-bottom:1px solid #ffffff0d;padding:8px 12px;text-align:left;vertical-align:top;overflow-wrap:anywhere}.skill-frontmatter tr:last-child th,.skill-frontmatter tr:last-child td{border-bottom:0}.skill-frontmatter th{width:96px;color:#888;font-weight:500;background:#ffffff05}` : 'body{margin:0}';
    const lightStyle = markdown && !dark ? 'html{color-scheme:light}body{background:#fafafa;color:#333}h1,h2,h3{color:#222}a{color:#276298}pre,p code,li code{background:#f0f0f0}pre,td,th,hr{border-color:#ddd}blockquote{color:#666}' : '';
    return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${style}${lightStyle}</style></head><body>${content}</body></html>`;
}

export function LocalSkillDocumentView({ file, isDark = true }: { file: Extract<LocalSkillLoadedPreview, { kind: 'text' }>; isDark?: boolean }) {
    useUiLanguage();
    const markdown = /\.(md|markdown)$/i.test(file.relPath);
    const html = /\.(html|htm)$/i.test(file.relPath);
    const [mode, setMode] = useState<'preview' | 'code'>(markdown || html ? 'preview' : 'code');
    const [wrap, setWrap] = useState(false);
    const [copied, setCopied] = useState(false);
    const copy = () => {
        void navigator.clipboard?.writeText(file.raw).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
        });
    };
    const document = useMemo(() => localSkillPreviewDocument(markdown ? file.html : file.previewHtml ?? file.raw, markdown, isDark), [file.html, file.raw, file.previewHtml, markdown, isDark]);
    return <div className={`local-skill-document-view${isDark ? '' : ' is-light'}`}>
        <div className="local-skill-document-toolbar">
            {markdown || html ? <div className="local-skill-document-tabs" role="tablist" aria-label={tUi("文件显示方式")}>
                <button type="button" role="tab" aria-selected={mode === 'preview'} onClick={() => setMode('preview')}>{tUi("预览")}</button>
                <button type="button" role="tab" aria-selected={mode === 'code'} onClick={() => setMode('code')}>{tUi("代码")}</button>
            </div> : <span>{tUi("代码")}</span>}
            <span className="local-skill-document-info">{file.raw.split('\n').length}{tUi(" 行 · ")}{(file.relPath.split('.').pop() || 'text').toUpperCase()}</span>
            {mode === 'code' ? <button type="button" className="local-skill-document-wrap" aria-pressed={wrap} onClick={() => setWrap(!wrap)}>{tUi("自动换行")}</button> : null}
            <button type="button" className="local-skill-document-copy" onClick={copy}>{copied ? tUi("已复制") : tUi("复制")}</button>
        </div>
        {file.notice === 'recovered' ? <p className="local-skill-document-info">{tUi("工作区里这个文件已经不在，下面是本轮写入的内容。")}</p> : null}
        {mode === 'preview' && !!file.warnings?.length ? <details className="local-skill-document-info"><summary>{tUi("部分资源未载入（")}{file.warnings.length}）</summary>{file.warnings.map((warning, i) => <p key={i}>{warning}</p>)}</details> : null}
        {mode === 'preview' && (markdown || html)
            ? <iframe className="local-skill-document-frame" title={markdown ? tUi("Markdown 预览") : tUi("HTML 预览")} sandbox={markdown ? '' : 'allow-scripts'} srcDoc={document} />
            : <LocalSkillCodeView content={file.raw} wrap={wrap} label={tUi("{0} 源码", file.relPath)} />}
    </div>;
}

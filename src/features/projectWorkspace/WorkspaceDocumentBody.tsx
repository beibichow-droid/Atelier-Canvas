import { useEffect, useMemo, useRef } from 'react';
import { renderStudioMarkdown } from '../../utils/studioMarkdown';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import type { DocumentViewMode } from './WorkspaceViewToggle';

/**
 * 文档内容分派：编辑 → 源文编辑框；只读 + 易读 → Markdown 渲染；只读 + Markdown → 只读源文。
 * 渲染器把原始 HTML 当文本输出，所以 Agent 写进文档的标签不会执行。
 */
export function WorkspaceDocumentBody({ content, viewMode, editing, title, onChange }: {
    content: string;
    viewMode: DocumentViewMode;
    editing: boolean;
    title: string;
    onChange: (next: string) => void;
}) {
    useUiLanguage();
    const editor = useRef<HTMLTextAreaElement>(null);
    const html = useMemo(() => (!editing && viewMode === 'rendered' && content.trim() ? renderStudioMarkdown(content) : ''), [content, editing, viewMode]);
    useEffect(() => {
        if (!editing) return;
        const el = editor.current;
        el?.focus();
        el?.setSelectionRange(el.value.length, el.value.length);
    }, [editing]);

    if (editing) {
        return <textarea ref={editor} className="pw-doc-source is-editing" aria-label={tUi('编辑 {0}', title)} value={content}
            spellCheck={false} onChange={event => onChange(event.target.value)} />;
    }
    if (!content.trim()) return <p className="pw-empty">{tUi('暂无数据')}</p>;
    if (viewMode === 'source') return <pre className="pw-doc-source" aria-label={tUi('{0} 源文', title)} tabIndex={0}>{content}</pre>;
    return <article className="pw-doc-rendered" aria-label={title} dangerouslySetInnerHTML={{ __html: html }} />;
}

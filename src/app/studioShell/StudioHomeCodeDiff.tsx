import type { ChatLocalSkillFileEdit } from '../../types';
import { useState } from 'react';
import { ChevronDown, ChevronRight, FileCode2 } from 'lucide-react';
import { LocalSkillCodeView, type LocalSkillCodeLine } from '../../components/panels/LocalSkillCodeView';
import './studioHomeCodeDiff.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function parseStudioCodeDiff(preview: string) {
    const lines = preview.split('\n');
    const marker = lines.findIndex(line => /^@@ \d+ @@$/.test(line));
    if (marker < 0) return null;
    const changedLine = Number(lines[marker].match(/\d+/)?.[0]);
    const before: string[] = [], after: string[] = [];
    for (const line of lines.slice(marker + 1)) {
        if (line.startsWith('- ')) before.push(line.slice(2));
        else if (line.startsWith('+ ')) after.push(line.slice(2));
    }
    let prefix = 0, suffix = 0;
    while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix++;
    while (suffix < before.length - prefix && suffix < after.length - prefix && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix++;
    return { before, after, prefix, suffix, start: Math.max(1, changedLine - 2), truncated: preview.includes('…（预览已截断）') };
}

export function studioCodeDiffLines(diff: NonNullable<ReturnType<typeof parseStudioCodeDiff>>, created = false): LocalSkillCodeLine[] {
    if (created) return diff.after.map((text, i) => ({ text, number: diff.start + i, kind: 'added' }));
    return [
        ...diff.before.slice(0, diff.prefix).map((text, i) => ({ text, number: diff.start + i, kind: 'context' as const })),
        ...diff.before.slice(diff.prefix, diff.before.length - diff.suffix).map((text, i) => ({ text, number: diff.start + diff.prefix + i, kind: 'removed' as const })),
        ...diff.after.slice(diff.prefix, diff.after.length - diff.suffix).map((text, i) => ({ text, number: diff.start + diff.prefix + i, kind: 'added' as const })),
        ...diff.after.slice(diff.after.length - diff.suffix).map((text, i) => ({ text, number: diff.start + diff.after.length - diff.suffix + i, kind: 'context' as const })),
    ];
}

export function StudioHomeCodeDiff({ edit, onOpen, onUndo }: { onUndo?: (edit: ChatLocalSkillFileEdit) => Promise<void>; edit: ChatLocalSkillFileEdit; onOpen?: (edit: ChatLocalSkillFileEdit) => void }) {
    useUiLanguage();
    const [undoing, setUndoing] = useState(false);
    const [open, setOpen] = useState(true);
    const [split, setSplit] = useState(false);
    const diff = parseStudioCodeDiff(edit.preview || '');
    return (
        <section className="studio-home-code-diff">
            <header>
                <button type="button" className="studio-home-code-diff__toggle" onClick={() => setOpen(!open)} aria-label={open ? tUi("收起代码差异") : tUi("展开代码差异")} aria-expanded={open}>{open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}</button>
                <FileCode2 size={14} className="studio-home-code-diff__icon" />
                <button type="button" className="studio-home-code-diff__filename" title={edit.path} onClick={() => onOpen?.(edit)} disabled={!onOpen}>{edit.relPath}</button>
                <span className="studio-home-code-diff__stats"><b>+{edit.added}</b> <i>−{edit.removed}</i></span>
                {diff && !edit.created && open ? <button type="button" className="studio-home-code-diff__layout" onClick={() => setSplit(!split)}>{split ? tUi("合并") : tUi("并排")}</button> : null}
                {onUndo && edit.undoId ? <button type="button" className="studio-home-code-diff__undo" disabled={undoing} onClick={() => { setUndoing(true); void onUndo(edit).finally(() => setUndoing(false)); }}>{tUi("撤销")}</button> : null}
            </header>
            {open && diff ? split && !edit.created ? <div className="studio-home-code-diff__columns">
                {(['before', 'after'] as const).map(side => (
                    <div className={`studio-home-code-diff__side is-${side}`} key={side}>
                        <div className="studio-home-code-diff__label">{side === 'before' ? tUi("修改前") : tUi("修改后")}</div>
                        <LocalSkillCodeView compact label={side === 'before' ? tUi("修改前代码") : tUi("修改后代码")} lines={diff[side].map((text, index) => ({ text, number: diff.start + index, kind: index >= diff.prefix && index < diff[side].length - diff.suffix ? side === 'before' ? 'removed' : 'added' : 'context' }))} />
                    </div>
                ))}
            </div> : <LocalSkillCodeView compact label={edit.created ? tUi("新建文件代码") : tUi("代码差异")} lines={studioCodeDiffLines(diff, edit.created)} /> : null}
            {open && diff?.truncated ? <div className="studio-home-code-diff__note">{tUi("差异摘要已截断，点击文件名查看完整文件。")}</div> : null}
        </section>
    );
}

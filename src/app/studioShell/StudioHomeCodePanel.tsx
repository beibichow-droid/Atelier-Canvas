import { X } from 'lucide-react';
import { closeStudioHomeLocalSkillCode } from './studioHomeLocalSkill';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function StudioHomeCodePanel({
    path,
    content,
    diff,
}: {
    path: string;
    content: string;
    diff?: string;
}) {
    useUiLanguage();
    const name = path.split(/[/\\]/).filter(Boolean).pop() || path;
    return (
        <aside className="studio-code-panel" aria-label={tUi("代码预览")}>
            <header className="studio-code-panel__head">
                <div>
                    <div className="studio-code-panel__name">{name}</div>
                    <div className="studio-code-panel__path" title={path}>{path}</div>
                </div>
                <button type="button" className="studio-icon-btn" aria-label={tUi("关闭代码预览")} onClick={closeStudioHomeLocalSkillCode}>
                    <X size={14} strokeWidth={1.75} />
                </button>
            </header>
            {diff ? (
                <pre className="studio-code-panel__diff">{diff}</pre>
            ) : null}
            <pre className="studio-code-panel__body">{content}</pre>
        </aside>
    );
}

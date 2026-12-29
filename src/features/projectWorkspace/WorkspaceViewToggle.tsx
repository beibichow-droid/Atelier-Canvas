import { CodeXml, Eye } from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

export type DocumentViewMode = 'rendered' | 'source';

/** 同一份文档的两种看法，所以用 aria-pressed 而不是 tab。按钮宽度写死，切换时整组不跳动。 */
export function WorkspaceViewToggle({ value, onChange, renderedDisabled }: {
    value: DocumentViewMode;
    onChange: (mode: DocumentViewMode) => void;
    /** 超长文档只给源文。 */
    renderedDisabled?: boolean;
}) {
    useUiLanguage();
    return (
        <div className="pw-view-toggle" role="group" aria-label={tUi('文档视图')}>
            <button type="button" className="pw-view-toggle__item is-rendered" aria-pressed={value === 'rendered'} disabled={renderedDisabled}
                title={renderedDisabled ? tUi('文档过长，只能查看 Markdown 源文') : undefined} onClick={() => onChange('rendered')}>
                <Eye size={14} aria-hidden />{tUi('易读')}
            </button>
            <button type="button" className="pw-view-toggle__item is-source" aria-pressed={value === 'source'} onClick={() => onChange('source')}>
                <CodeXml size={14} aria-hidden />Markdown
            </button>
        </div>
    );
}

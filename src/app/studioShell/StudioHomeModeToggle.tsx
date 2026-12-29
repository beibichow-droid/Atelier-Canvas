import { setStudioHomeProductMode, type StudioHomeProductMode } from './studioHomeMode';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { MessageCircle, Sparkles } from 'lucide-react';


const HARNESS_LABEL = 'Harness';

export function StudioHomeModeToggle({ mode, locked = false }: { mode: StudioHomeProductMode; locked?: boolean }) {
    useUiLanguage();
    if (locked) {
        if (mode === 'local-skill') return null;
        return (
            <div className="studio-home-mode" aria-label={tUi("当前会话类型")}>
                <span className="studio-pill" title={tUi("对话")}>{tUi("对话")}</span>
            </div>
        );
    }
    return (
        <div className="studio-home-mode" role="tablist" aria-label={tUi("开始创作模式")}>
            <button
                type="button"
                role="tab"
                aria-selected={mode === 'chat'}
                className={`studio-home-mode__item${mode === 'chat' ? ' is-active' : ''}`}
                onClick={() => setStudioHomeProductMode('chat')}
            >
                <MessageCircle size={14} aria-hidden="true" />
                {tUi("对话")}
            </button>
            <button
                type="button"
                role="tab"
                aria-selected={mode === 'local-skill'}
                title={HARNESS_LABEL}
                aria-label={HARNESS_LABEL}
                className={`studio-home-mode__item${mode === 'local-skill' ? ' is-active' : ''}`}
                onClick={() => setStudioHomeProductMode('local-skill')}
            >
                <Sparkles size={14} aria-hidden="true" />
                {HARNESS_LABEL}
            </button>
        </div>
    );
}

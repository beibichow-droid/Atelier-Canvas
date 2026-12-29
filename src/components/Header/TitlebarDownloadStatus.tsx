import { memo } from 'react';
import { titlebarDownloadRemove, useTitlebarDownload } from '../../app/download/titlebarDownloadStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

const RING = 2 * Math.PI * 5;

/** 标题栏居中的下载状态胶囊。整体不接收指针，标题栏照常拖动；只有取消按钮可点。 */
export const TitlebarDownloadStatus = memo(function TitlebarDownloadStatus() {
    useUiLanguage();
    const state = useTitlebarDownload();
    if (state.phase === 'idle') return null;

    const cancel = () => {
        window.dispatchEvent(new CustomEvent('qdm-loading-toast-closed', { detail: { id: state.id } }));
        titlebarDownloadRemove(state.id);
    };

    return (
        <div className={`titlebar-download is-${state.phase}`} role="status" aria-live="polite" key={state.id}>
            <span className="titlebar-download-icon" aria-hidden="true">
                {state.phase === 'running' ? (
                    <svg width="14" height="14" viewBox="0 0 14 14" className={state.progress > 0 ? undefined : 'is-indeterminate'}>
                        <circle cx="7" cy="7" r="5" className="titlebar-download-track" />
                        <circle
                            cx="7" cy="7" r="5"
                            className="titlebar-download-arc"
                            strokeDasharray={RING}
                            strokeDashoffset={state.progress > 0 ? RING * (1 - state.progress / 100) : RING * 0.72}
                        />
                    </svg>
                ) : state.phase === 'done' ? (
                    <svg width="14" height="14" viewBox="0 0 14 14">
                        <path d="M3.5 7.2l2.3 2.3 4.7-4.9" />
                    </svg>
                ) : state.phase === 'info' ? (
                    <svg width="14" height="14" viewBox="0 0 14 14">
                        <path d="M7 6.3v3.9M7 3.8h.01" />
                    </svg>
                ) : (
                    <svg width="14" height="14" viewBox="0 0 14 14">
                        <path d="M7 3.8v3.9M7 10h.01" />
                    </svg>
                )}
            </span>
            <span className="titlebar-download-text">{tUi(state.message)}</span>
            {state.phase !== 'running' && state.detail ? (
                <>
                    <span className="titlebar-download-sep" aria-hidden="true" />
                    <span className="titlebar-download-detail">{tUi(state.detail)}</span>
                </>
            ) : null}
            {state.phase === 'running' && state.detail ? (
                <>
                    <span className="titlebar-download-sep" aria-hidden="true" />
                    <span className="titlebar-download-detail">{tUi(state.detail)}</span>
                </>
            ) : null}
            {state.phase === 'running' && state.cancellable ? (
                <button
                    type="button"
                    className="titlebar-download-cancel"
                    aria-label={tUi("取消下载")}
                    title={tUi("取消下载")}
                    onClick={cancel}
                    onDoubleClick={event => event.stopPropagation()}
                >
                    <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
                        <path d="M1.5 1.5l5 5M6.5 1.5l-5 5" />
                    </svg>
                </button>
            ) : null}
        </div>
    );
});

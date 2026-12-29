import { lazy, Suspense, useRef, useSyncExternalStore } from 'react';
import { tUi } from '../../i18n/uiLanguage';
import {
    closeCanvasShareDialog,
    openCanvasShareDialog,
    useCanvasShareUiState,
} from '../../stores/canvasShareStore';
import {
    listCanvasShareRecords,
    subscribeCanvasShareRecords,
} from '../../utils/canvasShareStorage';
import { useStudioShellValue } from '../../app/studioShell/studioShellStore';
import './CanvasShareDialog.css';

const CanvasShareDialog = lazy(() => import('./CanvasShareDialog'));

export function CanvasShareMenu({ isDark, canvasActive }: { isDark: boolean; canvasActive: boolean }) {
    const triggerRef = useRef<HTMLButtonElement>(null);
    const { dialogOpen, dialogTab } = useCanvasShareUiState();
    const records = useSyncExternalStore(
        subscribeCanvasShareRecords,
        listCanvasShareRecords,
        listCanvasShareRecords,
    );
    const activeCanvasId = useStudioShellValue('activeCanvasId');
    const activeProjectId = canvasActive ? activeCanvasId : null;
    const isCurrentPublished = Boolean(
        activeProjectId && records.some((r) => r.projectId === activeProjectId && r.isPublic),
    );

    return (
        <>
            <button
                ref={triggerRef}
                type="button"
                className="desktop-titlebar-btn canvas-share-trigger"
                aria-label={tUi('分享画布')}
                title={isCurrentPublished ? tUi('画布分享（当前画布公开中）') : tUi('画布分享')}
                aria-haspopup="dialog"
                aria-expanded={dialogOpen}
                onPointerDown={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
                onClick={(event) => {
                    event.stopPropagation();
                    openCanvasShareDialog(canvasActive ? 'share' : 'open');
                }}
            >
                <svg
                    className="canvas-share-trigger__icon"
                    width={16}
                    height={16}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.65}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                >
                    <line className="share-icon-link is-top" pathLength={1} x1="8.59" y1="10.49" x2="15.41" y2="6.51" />
                    <line className="share-icon-link is-bottom" pathLength={1} x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                    <circle className="share-icon-node is-origin" cx="6" cy="12" r="3" />
                    <circle className="share-icon-node is-top" cx="18" cy="5" r="3" />
                    <circle className="share-icon-node is-bottom" cx="18" cy="19" r="3" />
                </svg>
                {isCurrentPublished ? <span className="canvas-share-trigger__dot" aria-hidden="true" /> : null}
            </button>
            {dialogOpen && (
                <Suspense fallback={null}>
                    <CanvasShareDialog
                        isDark={isDark}
                        canvasActive={canvasActive}
                        tab={dialogTab}
                        onClose={() => {
                            closeCanvasShareDialog();
                            triggerRef.current?.focus();
                        }}
                    />
                </Suspense>
            )}
        </>
    );
}

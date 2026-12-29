/** Fallback when a default workspace cannot be persisted: blank in-memory canvas, no name nag. */
export function createNewCanvasFromSwitcher(params: {
    abortActiveDownloadUi: () => void;
    refreshProjectList: () => void | Promise<unknown>;
    clearCanvas: (options: { toastMessage: string | null; focusNameEdit?: boolean }) => void;
}): void {
    params.abortActiveDownloadUi();
    void params.refreshProjectList();
    params.clearCanvas({ toastMessage: null });
}

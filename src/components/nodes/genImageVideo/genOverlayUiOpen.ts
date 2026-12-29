import type { GenFullOverlayBundle } from './genFullOverlayTypes';

export function isGenOverlayUiOpen(overlay: GenFullOverlayBundle): boolean {
    return (
        overlay.showKlingSubjectSelector ||
        overlay.showKlingImageUploadPanel ||
        overlay.showAudioSegmentSelector ||
        overlay.showVideoSegmentSelector
    );
}

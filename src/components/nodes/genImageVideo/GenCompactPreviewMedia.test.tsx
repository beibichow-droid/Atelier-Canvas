import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useH3MaxDirectorSession } from '../../../hooks/useH3MaxDirectorSession';
import { GenCompactPreviewMedia, type GenCompactPreviewMediaProps } from './GenCompactPreviewMedia';

vi.mock('../../../hooks/useH3MaxDirectorSession', () => ({
    useH3MaxDirectorSession: vi.fn(),
}));
vi.mock('../../../utils/useDenseMediaColorProxy', () => ({
    useDenseMediaColorProxy: () => false,
    useDenseMediaMicroThumb: () => true,
}));

const props: GenCompactPreviewMediaProps = {
    nodeId: 'h3-preview',
    isDark: true,
    isVideoNode: true,
    isNodeSelected: true,
    showOssThumbViewportShell: false,
    mountOssThumbOnCanvas: false,
    compactGenImgLazyLoading: false,
    compactVideoBlobUrl: null,
    compactVideoFrameReady: false,
    compactWidgetPromptOpen: false,
    compactSingleImagePreviewFailed: false,
    showGenNodeErrorBanner: false,
    showCompactCenterStartCta: false,
    onCompactVideoLoadedMetadata: () => {},
    onCompactVideoLoadedData: () => {},
    onCompactVideoCanPlay: () => {},
    onCompactSingleImageError: () => {},
    onStartGenerate: () => {},
};
const render = (overrides: Partial<GenCompactPreviewMediaProps> = {}) =>
    renderToStaticMarkup(<GenCompactPreviewMedia {...props} {...overrides} />);

describe('H3 director preview', () => {
    beforeEach(() => {
        vi.mocked(useH3MaxDirectorSession).mockReturnValue({
            nodeId: props.nodeId,
            status: 'connecting',
            stream: null,
            promptVersion: 1,
            playbackSeconds: 0,
            errorMsg: '',
            sendPrompt: () => true,
            stop: async () => {},
        });
    });

    it('shows connection progress before a generated video URL exists', () => {
        expect(render()).toContain('导演连接中');
    });

    it('renders the live stream without a URL even in the unselected viewport shell', () => {
        vi.mocked(useH3MaxDirectorSession).mockReturnValue({
            ...useH3MaxDirectorSession(props.nodeId)!,
            status: 'live',
            stream: {} as MediaStream,
            playbackSeconds: 8,
        });
        const html = render({ isNodeSelected: false, showOssThumbViewportShell: true });
        expect(html).toContain('<video');
        expect(html).toContain('导演中 8s');
    });

    it('prioritizes the live session over a previous result thumbnail', () => {
        const html = render({ isNodeSelected: false, compactGenVideoPosterSrc: 'old-poster.jpg' });
        expect(html).toContain('导演连接中');
        expect(html).not.toContain('data-dense-media-micro-thumb');
    });

    it('returns to the regular empty preview after the session stops', () => {
        vi.mocked(useH3MaxDirectorSession).mockReturnValue(null);
        const html = render();
        expect(html).not.toContain('导演');
        expect(html).not.toContain('<video');
        expect(html).toContain('lucide-video');
    });

    it('keeps image previews outside the director display path', () => {
        expect(render({ isVideoNode: false })).not.toContain('导演');
    });
});

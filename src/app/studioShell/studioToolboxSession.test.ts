import { beforeEach, describe, expect, it } from 'vitest';
import { getStudioView, goStudioCanvas, goStudioHome } from './studioShellStore';
import { closeStudioToolboxTool, getStudioToolboxImageRequest, getStudioToolboxSurface, openStudioToolboxHome, openStudioToolboxImage, openStudioToolboxTool, reopenStudioToolboxTool, syncStudioToolboxScreen } from './studioToolboxSession';

describe('studioToolboxSession', () => {
    it('opens a search result before the workspace mounts and switches an existing workspace', () => {
        const before = getStudioToolboxSurface();
        openStudioToolboxTool('video-frames', '视频转序列帧');
        expect(getStudioView()).toBe('toolbox');
        expect(getStudioToolboxSurface()).toMatchObject({ screen: 'video-frames', activeTool: { id: 'video-frames', label: '视频转序列帧' }, reopen: before.reopen + 1, catalog: before.catalog });
        openStudioToolboxTool('tile', '图片平铺');
        expect(getStudioToolboxSurface()).toMatchObject({ screen: 'tile', activeTool: { id: 'tile', label: '图片平铺' }, reopen: before.reopen + 2 });
    });
    beforeEach(() => {
        closeStudioToolboxTool();
        goStudioHome();
    });

    it('opens the toolbox window with the canvas image', () => {
        openStudioToolboxImage('blob:preview', 'content_ref:full');
        expect(getStudioView()).toBe('toolbox');
        expect(getStudioToolboxImageRequest()).toMatchObject({
            previewUrl: 'blob:preview',
            sourceUrl: 'content_ref:full',
        });
    });

    it('returns the toolbox to the tool list', () => {
        const before = getStudioToolboxSurface().catalog;
        openStudioToolboxHome();
        expect(getStudioView()).toBe('toolbox');
        expect(getStudioToolboxSurface().catalog).toBe(before + 1);
    });

    it('keeps the selected tool when reopening it from the canvas', () => {
        const before = getStudioToolboxSurface();
        syncStudioToolboxScreen('image-wash', '质感增强');
        goStudioHome();
        reopenStudioToolboxTool();
        const next = getStudioToolboxSurface();
        expect(getStudioView()).toBe('toolbox');
        expect(next.catalog).toBe(before.catalog);
        expect(next.reopen).toBe(before.reopen + 1);
        expect(next.activeTool).toEqual({ id: 'image-wash', label: '质感增强' });
        expect(next.screen).toBe('image-wash');
        syncStudioToolboxScreen('home');
        expect(getStudioToolboxSurface().screen).toBe('home');
        expect(getStudioToolboxSurface().activeTool).toEqual({ id: 'image-wash', label: '质感增强' });
    });

    it('closes the live tool, clears its image request and cannot reopen the closed record', () => {
        openStudioToolboxImage('blob:old');
        syncStudioToolboxScreen('see-through', '角色分层');
        const before = getStudioToolboxSurface().closed;
        closeStudioToolboxTool();
        expect(getStudioView()).toBe('canvas');
        expect(getStudioToolboxSurface()).toMatchObject({ activeTool: null, request: null, screen: 'home', closed: before + 1 });
        reopenStudioToolboxTool();
        closeStudioToolboxTool();
        expect(getStudioView()).toBe('canvas');
        expect(getStudioToolboxSurface().closed).toBe(before + 1);
        openStudioToolboxHome();
        syncStudioToolboxScreen('see-through', '角色分层');
        expect(getStudioToolboxSurface().activeTool?.id).toBe('see-through');
        expect(getStudioToolboxImageRequest()).toBeNull();
    });

    it('keeps normal canvas switches alive and closes a background tool without changing the page', () => {
        syncStudioToolboxScreen('image-wash', '质感增强');
        const before = getStudioToolboxSurface().closed;
        goStudioCanvas();
        expect(getStudioToolboxSurface().activeTool?.id).toBe('image-wash');
        expect(getStudioToolboxSurface().closed).toBe(before);
        goStudioHome();
        closeStudioToolboxTool();
        expect(getStudioView()).toBe('home');
        expect(getStudioToolboxSurface().closed).toBe(before + 1);
    });
});

import { beforeEach, describe, expect, it } from 'vitest';
import {
    getWorkspaceSurface,
    goWorkspaceBrowser,
    goWorkspaceCanvas,
    setWorkspaceSurface,
} from './workspaceSurfaceStore';

describe('workspaceSurfaceStore', () => {
    beforeEach(() => {
        setWorkspaceSurface('canvas');
    });

    it('switches between canvas and browser', () => {
        goWorkspaceBrowser();
        expect(getWorkspaceSurface()).toBe('browser');
        goWorkspaceCanvas();
        expect(getWorkspaceSurface()).toBe('canvas');
    });
});

import { expect, it, vi } from 'vitest';
import { toAppModalStackAliases } from './toAppModalStackAliases';

it('aliases canvas portal and chat composer files', () => {
    const portal = { id: 'canvas-content' } as unknown as HTMLDivElement;
    const canvasContentRef = { current: portal };
    const setChatComposerFiles = vi.fn();
    const importDocument = { kind: 'workflow' };
    const aliases = toAppModalStackAliases({
        canvasContentRef,
        setChatComposerFiles,
        projectImportDocument: importDocument,
    });
    expect(aliases.canvasPortalEl).toBe(portal);
    expect(aliases.setChatFiles).toBe(setChatComposerFiles);
    expect(aliases.projectImportDocument).toBe(importDocument);
    expect('canvasContentRef' in aliases).toBe(false);
    expect('setChatComposerFiles' in aliases).toBe(false);
    expect('generate' in aliases).toBe(false);
});

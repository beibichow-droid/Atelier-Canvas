import { expect, it } from 'vitest';
import {
    decideCanvasWheelSession,
    galleryWheelAxis,
    nextOverflowScroll,
    type CanvasWheelHits,
} from './canvasWheelSession';

const idle: CanvasWheelHits = {
    portalDropdown: false,
    splitModal: false,
    modelDropdown: null,
    modelSelectArea: false,
    genGallery: false,
    genGalleryScrollHost: null,
    inpaintScroll: null,
    textNodeScroll: null,
    tableEditor: null,
    genericScrollY: null,
    videoFramesScroll: null,
    videoFramesBlock: false,
};

it('lets portal dropdowns and split modals keep native wheel', () => {
    expect(decideCanvasWheelSession({ ...idle, portalDropdown: true }).type).toBe('ignore');
    expect(decideCanvasWheelSession({ ...idle, splitModal: true, modelSelectArea: true }).type).toBe('ignore');
});

it('eats model-select, falls through empty inpaint/text-node, and prefers gallery over canvas zoom', () => {
    expect(decideCanvasWheelSession({ ...idle, modelSelectArea: true }).type).toBe('hijack-block');
    expect(decideCanvasWheelSession({ ...idle, inpaintScroll: null, textNodeScroll: null }).type).toBe('canvas-zoom');
    expect(decideCanvasWheelSession({ ...idle, genGallery: true, genGalleryScrollHost: null }).type).toBe('hijack-gallery');
    expect(galleryWheelAxis(8, 2)).toBe('x');
    expect(galleryWheelAxis(2, 8)).toBe('y');
    expect(nextOverflowScroll(10, 100, 40, 20)).toBe(30);
    expect(nextOverflowScroll(10, 50, 40, 100)).toBe(10);
});

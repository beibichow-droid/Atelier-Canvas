import { cutCharacter, fitPartOutlines, type CharacterPart, type PartGroup } from './characterParts';

self.onmessage = (event: MessageEvent<{ pixels: ImageData; parts: CharacterPart[]; groups?: PartGroup[]; legacyFills?: string[]; exteriorId?: string; jointOverlap?: boolean }>) => {
    try {
        const { pixels, parts, groups, legacyFills, jointOverlap } = event.data;
        if (!groups) { self.postMessage({ result: fitPartOutlines(parts, pixels, event.data.exteriorId) }); return; }
        const layers = cutCharacter(pixels.width, pixels.height, pixels.data, parts, groups, legacyFills, { jointOverlap });
        self.postMessage({ result: layers }, { transfer: layers.flatMap(layer => layer.legacy
            ? [layer.rgba.buffer, layer.hidden.buffer, layer.legacy.overlap.buffer] : [layer.rgba.buffer, layer.hidden.buffer]) });
    } catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); }
};

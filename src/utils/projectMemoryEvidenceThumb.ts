export type ProjectMemoryEvidenceThumbSize = {
    width: number;
    height: number;
};

const DEFAULT_THUMB_SIZE: ProjectMemoryEvidenceThumbSize = { width: 66, height: 66 };

/**
 * Keeps visual evidence recognisable in the memory graph without letting very
 * wide or very tall assets take over the graph. The returned box follows the
 * source orientation; the image itself is rendered with object-fit: contain.
 */
export function getProjectMemoryEvidenceThumbSize(
    naturalWidth: number,
    naturalHeight: number,
): ProjectMemoryEvidenceThumbSize {
    if (!Number.isFinite(naturalWidth) || !Number.isFinite(naturalHeight) || naturalWidth <= 0 || naturalHeight <= 0) {
        return DEFAULT_THUMB_SIZE;
    }

    const ratio = naturalWidth / naturalHeight;
    if (ratio > 1.05) {
        return {
            width: 112,
            height: Math.max(54, Math.min(92, Math.round(112 / ratio))),
        };
    }
    if (ratio < 0.95) {
        return {
            width: Math.max(54, Math.min(92, Math.round(104 * ratio))),
            height: 104,
        };
    }
    return { width: 78, height: 78 };
}

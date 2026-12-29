import type { SmartEditElement, SmartEditPromptSegment } from './types';

export function emptyPromptSegments(): SmartEditPromptSegment[] {
    return [{ type: 'text', text: '' }];
}

export function normalizePromptSegments(segments: SmartEditPromptSegment[]): SmartEditPromptSegment[] {
    const next: SmartEditPromptSegment[] = [];
    for (const segment of segments) {
        if (segment.type === 'marker') {
            if (next.some((item) => item.type === 'marker' && item.markerId === segment.markerId)) continue;
            next.push(segment);
            continue;
        }
        const last = next[next.length - 1];
        if (last?.type === 'text') {
            last.text += segment.text;
            continue;
        }
        next.push({ type: 'text', text: segment.text });
    }
    if (next.length === 0 || next[next.length - 1]?.type !== 'text') {
        next.push({ type: 'text', text: '' });
    }
    if (next[0]?.type !== 'text') {
        next.unshift({ type: 'text', text: '' });
    }
    return next;
}

export function insertMarkerSegment(
    segments: SmartEditPromptSegment[],
    markerId: string,
): SmartEditPromptSegment[] {
    const normalized = normalizePromptSegments(segments);
    if (normalized.some((item) => item.type === 'marker' && item.markerId === markerId)) {
        return normalized;
    }
    return normalizePromptSegments([...normalized, { type: 'marker', markerId }]);
}

export function removeMarkerSegment(
    segments: SmartEditPromptSegment[],
    markerId: string,
): SmartEditPromptSegment[] {
    return normalizePromptSegments(
        segments.filter((item) => item.type !== 'marker' || item.markerId !== markerId),
    );
}

export function updateTextSegment(
    segments: SmartEditPromptSegment[],
    index: number,
    text: string,
): SmartEditPromptSegment[] {
    const next = segments.map((item, itemIndex) =>
        itemIndex === index && item.type === 'text' ? { type: 'text' as const, text } : item,
    );
    return next;
}

export function promptHasContent(segments: SmartEditPromptSegment[]): boolean {
    return segments.some(
        (item) => item.type === 'marker' || (item.type === 'text' && item.text.trim().length > 0),
    );
}

export function syncPromptSegmentsWithMarkers(
    segments: SmartEditPromptSegment[],
    elements: SmartEditElement[],
): SmartEditPromptSegment[] {
    const ids = new Set(
        elements.filter((element) => element.type === 'marker').map((element) => element.id),
    );
    let next = removeMissingMarkers(segments, ids);
    for (const element of elements) {
        if (element.type !== 'marker') continue;
        next = insertMarkerSegment(next, element.id);
    }
    return next;
}

function removeMissingMarkers(
    segments: SmartEditPromptSegment[],
    ids: Set<string>,
): SmartEditPromptSegment[] {
    return normalizePromptSegments(
        segments.filter((item) => item.type !== 'marker' || ids.has(item.markerId)),
    );
}

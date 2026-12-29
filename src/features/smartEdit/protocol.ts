import type { SmartEditElement, SmartEditMarker, SmartEditPromptSegment } from './types';
import { ANNOTATION_EDIT_PROMPT_TEXT } from '../../config/prompts';

const RESERVED_PROTOCOL_TAG = /<\/?(?:point|bbox)\b[^>]*>/iu;
export const SMART_EDIT_PROTOCOL_TAG_RE = /<(point|bbox)>([\s\S]*?)<\/\1>/gi;

export type SmartEditProtocolPromptPart =
    | { type: 'text'; text: string }
    | { type: 'protocol'; raw: string; kind: 'point' | 'bbox'; values: string };

export function splitPromptByProtocolTags(text: string): SmartEditProtocolPromptPart[] {
    const parts: SmartEditProtocolPromptPart[] = [];
    const re = new RegExp(SMART_EDIT_PROTOCOL_TAG_RE.source, 'gi');
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
        if (match.index > lastIndex) {
            parts.push({ type: 'text', text: text.slice(lastIndex, match.index) });
        }
        parts.push({
            type: 'protocol',
            raw: match[0],
            kind: match[1].toLowerCase() === 'bbox' ? 'bbox' : 'point',
            values: String(match[2] || '').trim(),
        });
        lastIndex = re.lastIndex;
    }
    if (lastIndex < text.length) {
        parts.push({ type: 'text', text: text.slice(lastIndex) });
    }
    return parts.length > 0 ? parts : [{ type: 'text', text }];
}

export function hasReservedProtocolTag(text: string): boolean {
    return RESERVED_PROTOCOL_TAG.test(text);
}

export function quantizeNorm(value: number): number {
    return Math.max(0, Math.min(999, Math.round(999 * value)));
}

function toNorm(value: number, size: number): number {
    if (!(size > 0)) return 0;
    return Math.max(0, Math.min(1, value / size));
}

export function markerToProtocolTag(
    marker: SmartEditMarker,
    sourceWidth: number,
    sourceHeight: number,
): string {
    const x = toNorm(marker.x, sourceWidth);
    const y = toNorm(marker.y, sourceHeight);
    if (marker.mode === 'point' || marker.width <= 0 || marker.height <= 0) {
        return `<point>${quantizeNorm(x)} ${quantizeNorm(y)}</point>`;
    }
    const x1 = toNorm(marker.x + marker.width, sourceWidth);
    const y1 = toNorm(marker.y + marker.height, sourceHeight);
    return `<bbox>${quantizeNorm(x)} ${quantizeNorm(y)} ${quantizeNorm(x1)} ${quantizeNorm(y1)}</bbox>`;
}

export function buildSmartEditProtocolPrompt(params: {
    segments: SmartEditPromptSegment[];
    elements: SmartEditElement[];
    sourceWidth: number;
    sourceHeight: number;
}): string {
    const markerById = new Map(
        params.elements
            .filter((element): element is SmartEditMarker => element.type === 'marker')
            .map((element) => [element.id, element]),
    );
    let out = '';
    for (const segment of params.segments) {
        if (segment.type === 'text') {
            if (hasReservedProtocolTag(segment.text)) {
                throw new Error('提示词不能包含 <point> / <bbox> 标签');
            }
            out += segment.text;
            continue;
        }
        const marker = markerById.get(segment.markerId);
        if (!marker) continue;
        out += markerToProtocolTag(marker, params.sourceWidth, params.sourceHeight);
    }
    const hasWrittenPrompt = params.segments.some((segment) => segment.type === 'text' && segment.text.trim());
    if (!hasWrittenPrompt && params.elements.length > 0) {
        const notes = params.elements.flatMap((element) =>
            element.type === 'text' && element.text.trim() ? [element.text.trim()] : [],
        );
        return [ANNOTATION_EDIT_PROMPT_TEXT, notes.length ? `图中文字说明：\n${notes.join('\n')}` : '', out.trim()]
            .filter(Boolean).join('\n\n');
    }
    return out;
}

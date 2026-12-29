import type { ReferenceStripMediaType } from './connectedReferenceStripUtils';
import { isReferenceStripPosterImage } from './connectedReferenceStripUtils';
import { appendPromptChipCaretAnchor } from './promptChipCaret';
import {
    PROMPT_REFERENCE_TOKEN_REGEX,
    type PromptReferenceDisplayItem,
    type PromptReferenceSlot,
    countPromptReferenceTokens,
    formatPromptReferencePillDisplayLabel,
    parsePromptReferenceTokenPosition,
} from './referenceStripAtTag';
import {
    recoverCompactUiThumbnailImage,
    resolveCompactUiThumbnailUrl,
} from './ossThumbLodUrl';
import { splitPromptByProtocolTags } from '../features/smartEdit/protocol';
import { SMART_EDIT_MARKER_CHROME } from '../features/smartEdit/types';

export function createSmartEditProtocolChip(
    raw: string,
    kind: 'point' | 'bbox',
    index: number,
): HTMLSpanElement {
    const span = document.createElement('span');
    span.setAttribute('data-smart-edit-protocol', kind);
    span.setAttribute('data-smart-edit-raw', raw);
    span.contentEditable = 'false';
    span.className =
        'inline-flex h-4 items-center rounded-full pr-1.5 text-[11px] font-semibold text-white align-middle';
    span.style.cssText = `background-color:${SMART_EDIT_MARKER_CHROME};vertical-align:middle;cursor:pointer;user-select:none;margin:0 2px;`;
    span.title = '点击查看提示词';
    const badge = document.createElement('span');
    badge.className =
        'mr-1 flex h-4 w-4 items-center justify-center rounded-full bg-white text-[10px] leading-none text-[#009EFA]';
    badge.textContent = String(index || (kind === 'bbox' ? '框' : '点'));
    const label = document.createElement('span');
    label.textContent = `标记${index || ''}`;
    span.appendChild(badge);
    span.appendChild(label);
    return span;
}

export function countRefPillsInDom(root: HTMLElement): number {
    return root.querySelectorAll('[data-prompt-ref]').length;
}

export function promptRefTagsNeedPillRender(root: HTMLElement | null, text: string): boolean {
    if (!root) return false;
    const tokenCount = countPromptReferenceTokens(text);
    if (tokenCount === 0) return false;
    return countRefPillsInDom(root) < tokenCount;
}

/** 参考条顺序变化后，已有 pill 的缩略图/名称是否与当前槽位不一致 */
export function promptRefPillsNeedContentRefresh(
    root: HTMLElement | null,
    refItems: PromptReferenceDisplayItem[],
): boolean {
    if (!root) return false;
    for (const pill of root.querySelectorAll<HTMLElement>('[data-prompt-ref]')) {
        const raw = pill.getAttribute('data-ref-raw') || '';
        const pos = parsePromptReferenceTokenPosition(raw, refItems);
        if (!pos) return true;
        const item = refItems.find((r) => r.position1Based === pos);
        if (!item) return true;
        const expectedLabel = formatPromptReferencePillDisplayLabel(
            item.mediaType || 'image',
            item.position1Based,
            item.displayLabel || item.nodeName,
            refItems,
        );
        const labelEl = pill.querySelector('[data-ref-pill-label]');
        if ((labelEl?.textContent || '') !== expectedLabel) return true;
        if (
            (pill.getAttribute('data-ref-thumb') || '') !==
            resolveCompactUiThumbnailUrl(item.thumbSrc)
        ) return true;
        if ((pill.getAttribute('data-ref-name') || '') !== (item.nodeName || '')) return true;
        if ((pill.getAttribute('data-ref-media-type') || '') !== (item.mediaType || '')) return true;
        if ((pill.getAttribute('data-ref-position') || '') !== String(item.position1Based)) return true;
        if (!pill.className.includes('max-w-[120px]')) return true;
        const closeBtn = pill.querySelector('[data-ref-pill-close]');
        const lead = pill.querySelector('[data-ref-pill-lead]');
        if (!closeBtn || !lead?.contains(closeBtn) || !closeBtn.className.includes('group-hover/refpill:flex')) {
            return true;
        }
    }
    return false;
}

/** 就地刷新 @ pill 展示，不重写整段提示词 DOM */
export function refreshPromptReferencePillsInDom(
    root: HTMLElement,
    refItems: PromptReferenceDisplayItem[],
    isDark: boolean,
): boolean {
    let changed = false;
    for (const pill of Array.from(root.querySelectorAll<HTMLElement>('[data-prompt-ref]'))) {
        const raw = pill.getAttribute('data-ref-raw') || '';
        const pos = parsePromptReferenceTokenPosition(raw, refItems);
        const item = refItems.find((r) => r.position1Based === pos);
        if (!item) {
            pill.replaceWith(document.createTextNode(raw));
            changed = true;
            continue;
        }
        const expectedThumb = resolveCompactUiThumbnailUrl(item.thumbSrc);
        const expectedName = item.nodeName || '';
        const expectedLabel = formatPromptReferencePillDisplayLabel(
            item.mediaType || 'image',
            item.position1Based,
            item.displayLabel || item.nodeName,
            refItems,
        );
        const labelEl = pill.querySelector('[data-ref-pill-label]');
        const closeBtn = pill.querySelector('[data-ref-pill-close]');
        const lead = pill.querySelector('[data-ref-pill-lead]');
        const structureStale =
            !pill.className.includes('max-w-[120px]') ||
            !closeBtn ||
            !lead?.contains(closeBtn) ||
            !closeBtn.className.includes('group-hover/refpill:flex');
        const attrsMatch =
            (pill.getAttribute('data-ref-thumb') || '') === expectedThumb &&
            (pill.getAttribute('data-ref-name') || '') === expectedName &&
            pill.getAttribute('data-ref-position') === String(item.position1Based) &&
            (pill.getAttribute('data-ref-media-type') || '') === (item.mediaType || '');
        if (attrsMatch && !structureStale) {
            if (labelEl && labelEl.textContent !== expectedLabel) {
                labelEl.textContent = expectedLabel;
                changed = true;
            }
            continue;
        }
        const newPill = createPromptReferenceTagSpan({
            rawToken: raw,
            position1Based: item.position1Based,
            nodeName: item.nodeName,
            displayLabel: item.displayLabel,
            thumbSrc: item.thumbSrc,
            mediaType: item.mediaType,
            isDark,
            referenceItems: refItems,
        });
        pill.parentNode?.replaceChild(newPill, pill);
        changed = true;
    }
    return changed;
}

function createPromptRefPillPlaceholder(
    mediaType: ReferenceStripMediaType | undefined,
    isDark: boolean,
): HTMLSpanElement {
    const icon = document.createElement('span');
    icon.className = `inline-flex h-3.5 w-3.5 items-center justify-center rounded-[3px] shrink-0 text-[8px] leading-none ${
        isDark ? 'bg-zinc-700/60 text-zinc-300' : 'bg-zinc-200 text-zinc-600'
    }`;
    icon.textContent = mediaType === 'video' ? '▶' : mediaType === 'audio' ? '♪' : '图';
    return icon;
}

function appendPromptRefPillLeadIcon(
    parent: HTMLElement,
    options: {
        thumbSrc?: string;
        mediaType?: ReferenceStripMediaType;
        isDark: boolean;
    },
): void {
    const { thumbSrc, mediaType, isDark } = options;
    const lead = document.createElement('span');
    lead.setAttribute('data-ref-pill-lead', 'true');
    lead.className = 'relative inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center';

    const thumbWrap = document.createElement('span');
    thumbWrap.setAttribute('data-ref-pill-thumb', 'true');
    thumbWrap.className =
        'inline-flex h-3.5 w-3.5 items-center justify-center overflow-hidden rounded-[3px] group-hover/refpill:hidden';

    const safeThumbSrc =
        thumbSrc && isReferenceStripPosterImage(thumbSrc, mediaType)
            ? resolveCompactUiThumbnailUrl(thumbSrc)
            : undefined;

    if (safeThumbSrc) {
        const img = document.createElement('img');
        img.src = safeThumbSrc;
        img.alt = '';
        img.className = 'h-3.5 w-3.5 rounded-[3px] object-cover shrink-0';
        img.draggable = false;
        img.style.boxShadow = '0px 4px 8px rgba(0,0,0,0.16), inset 0px 0.5px 0px 0px rgba(255,255,255,0.16)';
        const showPlaceholder = () => {
            if (!img.isConnected) return;
            img.replaceWith(createPromptRefPillPlaceholder(mediaType, isDark));
        };
        img.onerror = () => {
            if (recoverCompactUiThumbnailImage(img)) {
                img.onerror = () => showPlaceholder();
                return;
            }
            showPlaceholder();
        };
        thumbWrap.appendChild(img);
    } else {
        thumbWrap.appendChild(createPromptRefPillPlaceholder(mediaType, isDark));
    }

    lead.appendChild(thumbWrap);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.setAttribute('data-ref-pill-close', 'true');
    closeBtn.title = '移除 @ 标签';
    closeBtn.className = `absolute inset-0 z-[2] hidden h-3.5 w-3.5 items-center justify-center group-hover/refpill:flex ${
        isDark ? 'text-white' : 'text-zinc-700'
    }`;
    closeBtn.innerHTML =
        '<svg width="10" height="10" viewBox="0 0 8 8" fill="none" aria-hidden="true"><path d="M1 1L7 7M7 1L1 7" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>';
    lead.appendChild(closeBtn);

    parent.appendChild(lead);
}

export function createPromptReferenceTagSpan(options: {
    rawToken: string;
    position1Based: number;
    nodeName: string;
    displayLabel?: string;
    thumbSrc?: string;
    mediaType?: ReferenceStripMediaType;
    isDark: boolean;
    referenceItems?: readonly PromptReferenceSlot[];
}): HTMLSpanElement {
    const { rawToken, position1Based, thumbSrc, mediaType, isDark } = options;
    const nodeName = String(options.nodeName || '').trim();
    const compactThumbSrc = resolveCompactUiThumbnailUrl(thumbSrc);
    const span = document.createElement('span');
    span.setAttribute('data-prompt-ref', 'true');
    span.setAttribute('data-ref-raw', rawToken);
    span.setAttribute('data-ref-thumb', compactThumbSrc);
    span.setAttribute('data-ref-name', nodeName);
    span.setAttribute('data-ref-media-type', mediaType || 'image');
    span.setAttribute('data-ref-position', String(position1Based));
    span.contentEditable = 'false';
    span.className = `group/refpill inline-flex h-5 min-w-[24px] max-w-[120px] items-center gap-1 rounded-[4px] p-1 align-middle text-[12px] font-medium leading-[18px] tracking-[-0.16px] ${
        isDark
            ? 'bg-[#3a3a3a] text-[#f0f0f0]'
            : 'bg-[#ededef] text-[#1a1a1a]'
    }`;
    span.style.cssText =
        'display: inline-flex; position: static; vertical-align: middle; cursor: default; user-select: none; margin: 0 1px 0 2px; box-sizing: border-box;';
    const displayLabel = formatPromptReferencePillDisplayLabel(
        mediaType || 'image',
        position1Based,
        options.displayLabel || nodeName,
        options.referenceItems,
    );

    appendPromptRefPillLeadIcon(span, { thumbSrc: compactThumbSrc, mediaType, isDark });

    const labelSpan = document.createElement('span');
    labelSpan.setAttribute('data-ref-pill-label', 'true');
    labelSpan.className = `min-w-0 flex-1 truncate leading-[18px] ${
        isDark ? 'text-[#f0f0f0]' : 'text-[#1a1a1a]'
    }`;
    labelSpan.textContent = displayLabel;
    span.appendChild(labelSpan);

    return span;
}

function appendLegacyTaggedTextToDom(parent: HTMLElement, text: string, isDark: boolean): void {
    const legacyRegex = /【([^】]+)】|(<<<video_\d+>>>)|(<<<element_\d+>>>)|(<<<image_\d+>>>)/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = legacyRegex.exec(text)) !== null) {
        if (match.index > lastIndex) {
            parent.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
        }
        if (match[1]) {
            parent.appendChild(document.createTextNode(`【${match[1]}】`));
        } else if (match[2]) {
            const span = document.createElement('span');
            span.setAttribute('data-video', 'true');
            span.contentEditable = 'false';
            span.className = `inline-flex items-center gap-0.5 px-1 rounded text-[11px] font-medium whitespace-nowrap ${
                isDark
                    ? 'bg-purple-500/30 text-purple-300 border border-purple-500/50'
                    : 'bg-purple-100 text-purple-700 border border-purple-300'
            }`;
            span.style.cssText = 'vertical-align: middle; cursor: default; user-select: none;';
            const textSpan = document.createElement('span');
            textSpan.textContent = match[2];
            span.appendChild(textSpan);
            parent.appendChild(span);
        } else if (match[3]) {
            const span = document.createElement('span');
            span.setAttribute('data-element', 'true');
            span.contentEditable = 'false';
            span.className = `inline-flex items-center gap-0.5 px-1 rounded text-[11px] font-medium whitespace-nowrap ${
                isDark
                    ? 'bg-orange-500/30 text-orange-300 border border-orange-500/50'
                    : 'bg-orange-100 text-orange-700 border border-orange-300'
            }`;
            span.style.cssText = 'vertical-align: middle; cursor: default; user-select: none;';
            const textSpan = document.createElement('span');
            textSpan.textContent = match[3];
            span.appendChild(textSpan);
            parent.appendChild(span);
        } else if (match[4]) {
            const span = document.createElement('span');
            span.setAttribute('data-image', 'true');
            span.contentEditable = 'false';
            span.className = `inline-flex items-center gap-0.5 px-1 rounded text-[11px] font-medium whitespace-nowrap ${
                isDark
                    ? 'bg-blue-500/30 text-blue-300 border border-blue-500/50'
                    : 'bg-blue-100 text-blue-700 border border-blue-300'
            }`;
            span.style.cssText = 'vertical-align: middle; cursor: default; user-select: none;';
            const textSpan = document.createElement('span');
            textSpan.textContent = match[4];
            span.appendChild(textSpan);
            parent.appendChild(span);
        }
        lastIndex = legacyRegex.lastIndex;
    }
    if (lastIndex < text.length) {
        parent.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
}

function appendPromptTextWithoutProtocolTags(
    parent: HTMLElement,
    text: string,
    options: {
        isDark: boolean;
        refItems: PromptReferenceDisplayItem[];
    },
): void {
    const re = new RegExp(PROMPT_REFERENCE_TOKEN_REGEX.source, 'g');
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
        if (match.index > lastIndex) {
            const between = text.slice(lastIndex, match.index);
            if (!/^[\t ]+$/.test(between)) {
                appendLegacyTaggedTextToDom(parent, between, options.isDark);
            }
        }
        const rawToken = match[0];
        const pos = parsePromptReferenceTokenPosition(rawToken, options.refItems);
        const item = pos ? options.refItems.find((r) => r.position1Based === pos) : undefined;
        if (pos && item) {
            const pill = createPromptReferenceTagSpan({
                rawToken,
                position1Based: pos,
                nodeName: item.nodeName,
                displayLabel: item.displayLabel,
                thumbSrc: item.thumbSrc,
                mediaType: item.mediaType,
                isDark: options.isDark,
                referenceItems: options.refItems,
            });
            parent.appendChild(pill);
            appendPromptChipCaretAnchor(parent);
        } else {
            parent.appendChild(document.createTextNode(rawToken));
        }
        lastIndex = re.lastIndex;
    }
    if (lastIndex < text.length) {
        appendLegacyTaggedTextToDom(parent, text.slice(lastIndex), options.isDark);
    }
}

export function appendPromptTextSegmentToDom(
    parent: HTMLElement,
    text: string,
    options: {
        isDark: boolean;
        refItems: PromptReferenceDisplayItem[];
    },
): void {
    const pieces = splitPromptByProtocolTags(text);
    if (pieces.length === 1 && pieces[0]?.type === 'text') {
        appendPromptTextWithoutProtocolTags(parent, pieces[0].text, options);
        return;
    }
    let index = parent.querySelectorAll('[data-smart-edit-protocol]').length;
    for (const piece of pieces) {
        if (piece.type === 'protocol') {
            index += 1;
            parent.appendChild(createSmartEditProtocolChip(piece.raw, piece.kind, index));
            appendPromptChipCaretAnchor(parent);
            continue;
        }
        if (piece.text) appendPromptTextWithoutProtocolTags(parent, piece.text, options);
    }
}

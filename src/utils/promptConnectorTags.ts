import type { AtMentionConnectorItem } from './atMentionDropdownNav';

/** Keep the stored prompt as @tokens; the editor alone renders connector pills. */
export function splitPromptConnectorTags(text: string, items: AtMentionConnectorItem[]): Array<{ text: string; item?: AtMentionConnectorItem }> {
    if (!items.length) return [{ text }];
    const tokens = items.map(item => item.token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const pattern = new RegExp(`(?<![\\w@])(?:${tokens.join('|')})(?!\\w)`, 'gi');
    const parts: Array<{ text: string; item?: AtMentionConnectorItem }> = [];
    let offset = 0;
    for (const match of text.matchAll(pattern)) {
        if (match.index! > offset) parts.push({ text: text.slice(offset, match.index) });
        parts.push({ text: match[0], item: items.find(item => item.token.toLowerCase() === match[0].toLowerCase()) });
        offset = match.index! + match[0].length;
    }
    if (offset < text.length) parts.push({ text: text.slice(offset) });
    return parts;
}

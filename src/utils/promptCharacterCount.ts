import { splitPromptByMagicItems } from './focusEditPrompt';
import { splitPromptByProtocolTags } from '../features/smartEdit/protocol';
import { PROMPT_REFERENCE_TOKEN_REGEX } from './referenceStripAtTag';

/** 与编辑器的标签解析保持一致，只统计正文的 Unicode 码点，换行不计入。 */
export function countPromptCharacters(prompt: string): number {
    let count = 0;
    for (const part of splitPromptByMagicItems(prompt)) {
        if (part.type !== 'text') continue;
        for (const piece of splitPromptByProtocolTags(part.content)) {
            if (piece.type !== 'text') continue;
            const text = piece.text.replace(PROMPT_REFERENCE_TOKEN_REGEX, '').replace(/[\r\n\u200b]/g, '');
            count += Array.from(text).length;
        }
    }
    return count;
}

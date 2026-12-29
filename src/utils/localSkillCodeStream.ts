import type { AgentToolStreamToolCall } from './chatCompletionStream';

export type LocalSkillCodeDraft = { id: string; path: string; content: string; operation: 'write_file' | 'edit_file' };

// Read top-level string arguments even when the last JSON string is still streaming.
export function partialCodeArguments(json: string): Record<string, string> {
    let at = 0;
    const fields: Record<string, string> = {};
    const whitespace = () => { while (/\s/.test(json[at] || '') && at < json.length) at++; };
    const string = () => {
        if (json[at++] !== '"') return { value: '', complete: false };
        let value = '';
        while (at < json.length) {
            const char = json[at++];
            if (char === '"') return { value, complete: true };
            if (char !== '\\') { value += char; continue; }
            const escape = json[at++];
            if (!escape) break;
            if (escape === 'u') {
                const hex = json.slice(at, at + 4);
                if (!/^[\da-f]{4}$/i.test(hex)) break;
                value += String.fromCharCode(parseInt(hex, 16)); at += 4;
            } else {
                const decoded: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '"': '"', '\\': '\\', '/': '/' };
                if (!(escape in decoded)) break;
                value += decoded[escape];
            }
        }
        return { value, complete: false };
    };
    whitespace();
    if (json[at++] !== '{') return fields;
    while (at < json.length) {
        whitespace();
        if (json[at] !== '"') break;
        const key = string();
        whitespace();
        if (!key.complete || json[at++] !== ':') break;
        whitespace();
        if (json[at] !== '"') break;
        const value = string();
        fields[key.value] = value.value;
        if (!value.complete) break;
        whitespace();
        if (json[at++] !== ',') break;
    }
    return fields;
}

export function localSkillCodeDrafts(calls: AgentToolStreamToolCall[], round: number): LocalSkillCodeDraft[] {
    return calls.flatMap(call => {
        const operation = call.function.name;
        if (operation !== 'write_file' && operation !== 'edit_file') return [];
        const args = partialCodeArguments(call.function.arguments);
        if (!args.path) return [];
        return [{ id: `${round}-${call.id}`, path: args.path, operation,
            content: (operation === 'write_file' ? args.content : args.new_string)?.slice(0, 24000) || '' }];
    });
}

import { readLocalSkillRecord, writeLocalSkillRecord } from './localSkillSessionDb';

export function harnessExecutionArchive(scope: string, messageId: string) {
    return {
        onToolResult: async (id: string, content: string) => {
            const reference = `${messageId}/${id}`;
            await writeLocalSkillRecord(`result:${scope}:${reference}`, content);
            return reference;
        },
        onReadExecution: async (reference: string, offset: number, limit: number) => {
            const content = await readLocalSkillRecord<string>(`result:${scope}:${reference}`);
            if (typeof content !== 'string') throw new Error('本会话中没有此结果记录');
            return `${content.slice(offset, offset + limit)}\n[${offset}–${Math.min(content.length, offset + limit)} / ${content.length} 字符]`;
        },
    };
}

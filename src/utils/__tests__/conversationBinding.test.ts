import { beforeEach, expect, it, vi } from 'vitest';
import { bindConversation, canonicalWorkspaceRoot, conversationScopeKey, ownsConversation } from '../conversationBinding';
import { loadLastLocalSkillRoot, resolveLocalSkillRootPath, rememberLocalSkillWorkspace } from '../localSkillRoots';
import { localSkillThreadId } from '../../app/studioShell/studioHomeThreads';
import { activateChatComposerScope, setChatComposerInput, getChatComposerInput, setChatComposerFiles, getChatComposerFiles } from '../chatComposerStore';
beforeEach(() => { const data = new Map<string, string>(); vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key) || null, setItem: (key: string, value: string) => data.set(key, value) }); });
it('gives canonical Windows roots a stable workspace UUID and separates surfaces and whole paths', () => {
    expect(canonicalWorkspaceRoot('C:\\Demo\\')).toBe('c:/demo');
    const first = bindConversation('studio-home', 'C:/DEMO', 'a'), again = bindConversation('studio-home', 'c:/demo/', 'b');
    expect(first.workspaceId).toBe(again.workspaceId);
    expect(bindConversation('canvas', 'c:/demo', 'a').workspaceId).not.toBe(first.workspaceId);
    expect(conversationScopeKey('canvas', 'c:/demo', 'a')).not.toBe(conversationScopeKey('studio-home', 'c:/demo', 'a'));
    const tail = '/same-suffix'.repeat(10);
    expect(localSkillThreadId('c:/first' + tail)).not.toBe(localSkillThreadId('c:/second' + tail));
    expect(canonicalWorkspaceRoot('/Case')).not.toBe(canonicalWorkspaceRoot('/case'));
});
it('rejects foreign restored records without reassigning or deleting them', () => {
    const record = { threadId: 'a', rootPath: 'C:/a', binding: bindConversation('studio-home', 'C:/a', 'a') };
    expect(ownsConversation(record, 'c:/a/', 'a')).toBe(true);
    expect(ownsConversation(record, 'C:/b', 'a')).toBe(false);
    expect(ownsConversation({ ...record, binding: { ...record.binding, surfaceKind: 'canvas' } }, 'C:/a', 'a')).toBe(false);
    expect(record.rootPath).toBe('C:/a');
});
it('does not assign legacy sessions to the last-used workspace preference', () => {
    rememberLocalSkillWorkspace('C:/last-used', 'canvas');
    expect(resolveLocalSkillRootPath('unmapped')).toBeUndefined();
    expect(resolveLocalSkillRootPath('unmapped', 'C:/explicit')).toBe('C:/explicit');
});
it('keeps composer drafts and attachments with the owning conversation during switches', () => {
    activateChatComposerScope('test:canvas-a:thread-a'); setChatComposerInput('draft-a');
    const file = { name: 'reference-a.png' } as File; setChatComposerFiles([file]);
    activateChatComposerScope('test:canvas-b:thread-b'); expect(getChatComposerInput()).toBe(''); expect(getChatComposerFiles()).toEqual([]);
    setChatComposerInput('draft-b'); activateChatComposerScope('test:canvas-a:thread-a');
    expect(getChatComposerInput()).toBe('draft-a'); expect(getChatComposerFiles()).toEqual([file]);
});

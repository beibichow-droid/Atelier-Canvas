import { describe, expect, it } from 'vitest';
import { localSkillApprovalDecision } from '../localSkillPermission';

describe('Local Skill permission policy', () => {
    it('lets every mode work normally inside the workspace', () => {
        expect(localSkillApprovalDecision('ask', 'read', false)).toBe('allow');
        expect(localSkillApprovalDecision('ask', 'write', false)).toBe('allow');
        expect(localSkillApprovalDecision('assist', 'write', false)).toBe('allow');
    });

    it('asks before crossing the workspace in on-request mode', () => {
        expect(localSkillApprovalDecision('ask', 'read', true)).toBe('ask');
        expect(localSkillApprovalDecision('ask', 'write', true)).toBe('ask');
    });

    it('auto-reviews safe operations but keeps risky operations interactive', () => {
        expect(localSkillApprovalDecision('assist', 'read', true)).toBe('allow');
        expect(localSkillApprovalDecision('assist', 'write', true)).toBe('ask');
        expect(localSkillApprovalDecision('assist', 'command-safe')).toBe('allow');
        expect(localSkillApprovalDecision('assist', 'command-mutate')).toBe('allow');
        expect(localSkillApprovalDecision('assist', 'command-destructive')).toBe('ask');
    });

    it('does not add approval stops in full-access mode', () => {
        expect(localSkillApprovalDecision('full', 'write', true)).toBe('allow');
        expect(localSkillApprovalDecision('full', 'command-destructive')).toBe('allow');
    });
});

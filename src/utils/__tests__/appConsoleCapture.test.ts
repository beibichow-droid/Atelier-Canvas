import { describe, expect, it } from 'vitest';
import { formatConsoleArgs, redactConsoleSecrets } from '../appConsoleCapture';

describe('appConsoleCapture', () => {
    it('redacts api keys and bearer tokens', () => {
        expect(redactConsoleSecrets('apiKey: sk-abcdefghijklmnopqrstuvwxyz')).toContain('***');
        expect(redactConsoleSecrets('Authorization: Bearer abcdefghijklmnop')).toContain('***');
        expect(redactConsoleSecrets('Authorization: Bearer abcdefghijklmnop')).not.toContain('abcdefghijklmnop');
        expect(redactConsoleSecrets('AI-abcdefghijklmnop')).toBe('AI-***');
        expect(redactConsoleSecrets('hello world')).toBe('hello world');
    });

    it('summarizes objects instead of dumping huge strings', () => {
        const dataUrl = `data:image/png;base64,${'A'.repeat(5000)}`;
        const text = formatConsoleArgs(['payload', { image: dataUrl, prompt: 'cat' }]);
        expect(text).toContain('payload');
        expect(text).toContain('cat');
        expect(text).not.toContain('A'.repeat(200));
        expect(text.length).toBeLessThan(400);
    });
});

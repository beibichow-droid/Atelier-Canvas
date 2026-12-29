import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import { findScriptParseTextSource, resolveScriptParseText, scriptParsePreview } from '../scriptParseSource';

const node = (partial: Partial<CanvasNode> & { id: string; type: CanvasNode['type'] }): CanvasNode =>
    ({ x: 0, y: 0, width: 100, height: 100, prompt: '', settings: {}, ...partial }) as CanvasNode;

describe('scriptParseSource', () => {
    it('reads connected text-node / agent output, local paste wins', () => {
        const parseNode = node({ id: 'p', type: 'script-parse' as CanvasNode['type'], settings: {} });
        const text = node({ id: 't', type: 'text-node', settings: { text: '  剧本正文  ' } });
        const connections: Connection[] = [{ id: 'c1', from: 't', to: 'p' }];
        const map = new Map([parseNode, text].map((n) => [n.id, n]));
        const source = findScriptParseTextSource('p', connections, map);
        expect(source?.id).toBe('t');
        expect(resolveScriptParseText(parseNode, source)).toBe('剧本正文');

        const pasted = node({ id: 'p2', type: 'script-parse' as CanvasNode['type'], settings: { scriptText: '本地粘贴' } });
        expect(resolveScriptParseText(pasted, source)).toBe('本地粘贴');
        expect(scriptParsePreview('一段很长的剧本内容用来测试截断是否生效并且带空格', 8)).toBe('一段很长的剧本内…');
    });

    it('returns empty when no source', () => {
        const parseNode = node({ id: 'p', type: 'script-parse' as CanvasNode['type'] });
        expect(findScriptParseTextSource('p', [], new Map([[parseNode.id, parseNode]]))).toBeNull();
        expect(resolveScriptParseText(parseNode, null)).toBe('');
    });
});

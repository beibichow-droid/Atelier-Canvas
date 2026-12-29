import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fetchWithTauriProxy } from '../../utils/tauriProxy';
import { runDeepSeekHarnessWebTool } from '../../utils/deepseekHarnessWeb';
import { needsDocResearch, researchModelDocs } from './modelDocResearch';

vi.mock('../../utils/tauriProxy', () => ({ fetchWithTauriProxy: vi.fn() }));
vi.mock('../../utils/deepseekHarnessWeb', async (original) => ({ ...(await original<object>()), runDeepSeekHarnessWebTool: vi.fn() }));
const connection = { baseUrl: 'https://api.deepseek.com', apiKey: 'ds-private', modelName: 'deepseek-flash' };
const reply = (message: object) => new Response(JSON.stringify({ choices: [{ message }] }));
const run = () => researchModelDocs({ connection, request: 'https://soonstudio.ai/model/openai/gpt-image-2-5-flare', known: {}, secrets: ['target-private'], signal: new AbortController().signal, onStatus: vi.fn() });
beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllGlobals());

it('only researches short requests without an uploaded document', () => {
    expect(needsDocResearch('gpt-image-2.5 flare', null)).toBe(true);
    expect(needsDocResearch('x'.repeat(800), null)).toBe(false);
    expect(needsDocResearch('url', new File([''], 'a.md'))).toBe(false);
});

it('lets DeepSeek call search and fetch tools until it writes the findings', async () => {
    vi.mocked(fetchWithTauriProxy)
        .mockResolvedValueOnce(reply({ content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'web_search', arguments: '{"query":"soonstudio gpt-image-2.5 api"}' } }] }))
        .mockResolvedValueOnce(reply({ content: null, tool_calls: [{ id: 'c2', type: 'function', function: { name: 'web_fetch', arguments: '{"url":"https://docs.example.com/api"}' } }] }))
        .mockResolvedValueOnce(reply({ content: 'POST /v1/images/generations，返回 data[0].url，key=ds-private' }));
    vi.mocked(runDeepSeekHarnessWebTool).mockResolvedValue({ results: [], note: 'target-private' });
    const result = await run();
    expect(runDeepSeekHarnessWebTool).toHaveBeenCalledTimes(2);
    expect(result).toContain('/v1/images/generations');
    expect(result).not.toContain('ds-private');
    const [url, init] = vi.mocked(fetchWithTauriProxy).mock.calls[1];
    expect(url).toBe('https://api.deepseek.com/chat/completions');
    const body = JSON.parse(String(init!.body));
    expect(body.tools.map((tool: { function: { name: string } }) => tool.function.name)).toEqual(['web_search', 'web_fetch']);
    expect(JSON.stringify(body.messages)).not.toContain('target-private');
});

it('refuses non-official channels', async () => {
    await expect(researchModelDocs({ connection: { ...connection, baseUrl: 'https://gateway.test' }, request: 'x', known: {}, secrets: [], signal: new AbortController().signal, onStatus: vi.fn() })).rejects.toThrow('官方');
});

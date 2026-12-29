import { expect, it } from 'vitest';
import { formatCanvasMcpConfig, formatDoubaoMcpFields, formatGrokBotPrompt } from '../canvasMcpConfig';
import { parse } from 'yaml';

it('exports the official Harness YAML client entry with safe Windows path and token quoting', () => {
    const launch = { command: '\\\\?\\C:\\工具\\node.exe', args: ['D:\\画布\\server.cjs'] };
    const token = 'test"token:\n#value';
    expect(parse(formatCanvasMcpConfig(launch, token, 'yaml'))).toEqual([{
        id: 'atelier-canvas-mcp', name: '@deepseek-ai/dsh-mcp-client', config: {
            serverName: 'qiaodoumayi-canvas', transport: 'stdio', command: 'C:\\工具\\node.exe', args: launch.args,
            env: { QDM_PRODUCTION_API_TOKEN: token },
        },
    }]);
});
it('gives Grok Bot a local command with quoted paths, project scope and no credentials', () => {
    const prompt = formatGrokBotPrompt({ command: 'C:\\Program Files\\node.exe',
        args: ["D:\\中文 O'Brien\\server.cjs", '--client-config', 'C:\\user\\grokbot.json'],
        env: { QDM_PRODUCTION_API_TOKEN: 'must-not-copy', ELECTRON_RUN_AS_NODE: '1' } },
    '请使用 qiaodoumayi-canvas MCP 连接本机 Atelier。\nprojectId="project-1"，documentSessionId="session-1"。');
    expect(prompt).toContain("& 'C:\\Program Files\\node.exe' 'D:\\中文 O''Brien\\server.cjs'");
    expect(prompt).toContain("$env:ELECTRON_RUN_AS_NODE = '1'");
    expect(prompt).toContain('projectId="project-1"，documentSessionId="session-1"');
    expect(prompt).toContain('--list-tools');
    expect(prompt).toContain('--input');
    expect(prompt).toContain('不能放到云端电脑执行');
    expect(prompt).not.toContain('must-not-copy');
    expect(prompt).not.toContain('请使用 qiaodoumayi-canvas MCP');
});
it('copies usable client formats with Chinese paths and escaped credentials', () => {
    const launch = { command: 'C:\\工具\\node.exe', args: ['D:\\画布\\server.cjs'], env: { ELECTRON_RUN_AS_NODE: '1' } };
    const token = 'test"token';
    const json = JSON.parse(formatCanvasMcpConfig(launch, token, 'json'));
    expect(json.mcpServers['qiaodoumayi-canvas']).toEqual({ ...launch, env: { ...launch.env, QDM_PRODUCTION_API_TOKEN: token } });
    const toml = formatCanvasMcpConfig(launch, token, 'toml');
    expect(toml).toContain('[mcp_servers.qiaodoumayi-canvas.env]');
    expect(toml).toContain(`command = ${JSON.stringify(launch.command)}`);
    expect(toml).toContain(`QDM_PRODUCTION_API_TOKEN = ${JSON.stringify(token)}`);
});

it('quotes the Doubao command field without JSON-escaping Windows paths or argument values', () => {
    const fields = formatDoubaoMcpFields({ command: '\\\\?\\C:\\Program Files\\nodejs\\node.exe',
        args: ['\\\\?\\D:\\中文 目录\\server.cjs'], env: { KEEP: 'value' } }, 'private-token');
    expect(fields.find(field => field.label === '命令')?.value).toBe('"C:\\Program Files\\nodejs\\node.exe"');
    expect(fields.find(field => field.label === '参数 1')?.value).toBe('D:\\中文 目录\\server.cjs');
    expect(fields.find(field => field.label === 'QDM_PRODUCTION_API_TOKEN')).toEqual({ label: 'QDM_PRODUCTION_API_TOKEN', value: 'private-token', secret: true });
    expect(formatDoubaoMcpFields({ command: 'node', args: [] }, 'token').find(field => field.label === '命令')?.value).toBe('node');
});

it('exports Tauri Windows paths without the verbatim prefix that prevents Node startup', () => {
    const launch = { command: '\\\\?\\C:\\工具\\node.exe', args: ['\\\\?\\D:\\画布\\server.cjs'] };
    const json = JSON.parse(formatCanvasMcpConfig(launch, 'test-token', 'json'));
    expect(json.mcpServers['qiaodoumayi-canvas'].command).toBe('C:\\工具\\node.exe');
    expect(json.mcpServers['qiaodoumayi-canvas'].args).toEqual(['D:\\画布\\server.cjs']);
    const toml = formatCanvasMcpConfig(launch, 'test-token', 'toml');
    expect(toml).toContain(`command = ${JSON.stringify('C:\\工具\\node.exe')}`);
    expect(toml).toContain(`args = ${JSON.stringify(['D:\\画布\\server.cjs'])}`);
    const unc = JSON.parse(formatCanvasMcpConfig({ command: 'node', args: ['\\\\?\\UNC\\server\\share\\mcp.cjs'] }, 'test-token', 'json'));
    expect(unc.mcpServers['qiaodoumayi-canvas'].args).toEqual(['\\\\server\\share\\mcp.cjs']);
});

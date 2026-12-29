export type CanvasMcpLaunch = { command: string; args: string[]; env?: Record<string, string> };
export type CanvasMcpClientStatus = {
    configured: boolean;
    present?: boolean;
    configExists?: boolean;
    configPath: string;
    changed?: boolean;
    removed?: boolean;
    probed?: boolean;
    installed?: boolean;
    managed?: boolean;
    stale?: boolean;
    issue?: string;
    otherServerCount?: number;
    backupPath?: string;
    toolCount?: number;
    totalToolCount?: number;
    tools?: string[];
    latencyMs?: number;
    canvasReady?: boolean;
    refreshRequested?: boolean;
    clientReady?: boolean;
    connectorId?: string;
    verifiedAt?: string;
    clientRestarted?: boolean;
    localCommand?: CanvasMcpLaunch;
};
export function formatGrokBotPrompt(launch: CanvasMcpLaunch, projectPrompt: string) {
    const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
    const command = `${launch.env?.ELECTRON_RUN_AS_NODE ? `$env:ELECTRON_RUN_AS_NODE = ${quote(launch.env.ELECTRON_RUN_AS_NODE)}; ` : ''}& ${[launch.command, ...launch.args].map(quote).join(' ')}`;
    return `请通过本机命令连接 Atelier 画布。以下命令必须使用 Grok Bot 的本机执行能力，在运行 Atelier 的这台 Windows 电脑上执行，不能放到云端电脑执行，也不要注册为云端 MCP。若尚未允许本机执行，请提示我在设置 → 电脑 → 你的电脑中启用“在此电脑上执行”，并按客户端要求确认。\n\n` +
        `PowerShell 命令前缀：\n${command}\n\n` +
        `先在前缀后加 --list-tools 获取工具参数，再加 canvas_get_state 读取画布。调用其他工具时，在本机创建 UTF-8 JSON 参数文件，然后在前缀后加 工具名称 --input '参数文件绝对路径'。不要读取、显示或上传连接配置文件，其中的凭据由本机程序自动使用。\n\n` +
        `${projectPrompt.replace('请使用 qiaodoumayi-canvas MCP 连接本机 Atelier。', '通过上述命令调用同名画布工具。')}\n` +
        `canvas_read_image 会返回本机原图路径，请用图片查看能力实际打开图片；不要仅凭路径或文件名描述图片。生成任务只提交一次，轮询 canvas_get_task；断线后先核对实际状态，不要自动重复生成。`;
}
function clientPath(value: string) {
    if (value.startsWith('\\\\?\\UNC\\')) return `\\\\${value.slice(8)}`;
    return value.startsWith('\\\\?\\') ? value.slice(4) : value;
}
// Doubao parses its command field as a command line, unlike JSON MCP clients.
export function formatDoubaoMcpFields(launch: CanvasMcpLaunch, token: string) {
    const command = clientPath(launch.command);
    return [
        { label: '服务器名称', value: 'qiaodoumayi-canvas' },
        { label: '传输类型', value: 'STDIO' },
        { label: '命令', value: /\s/.test(command) ? `"${command}"` : command },
        ...launch.args.map((value, index) => ({ label: `参数 ${index + 1}`, value: clientPath(value) })),
        ...Object.entries({ ...launch.env, QDM_PRODUCTION_API_TOKEN: token })
            .map(([label, value]) => ({ label, value, secret: true })),
    ];
}
export function formatCanvasMcpConfig(launch: CanvasMcpLaunch, token: string, format: 'json' | 'toml' | 'yaml', options?: { redactToken?: boolean }) {
    const displayedToken = options?.redactToken && token ? `${token.slice(0, 4)}••••••••${token.slice(-4)}` : token;
    const env = { ...launch.env, QDM_PRODUCTION_API_TOKEN: displayedToken };
    const command = clientPath(launch.command), args = launch.args.map(clientPath);
    if (format === 'yaml') return ['- id: atelier-canvas-mcp', '  name: "@deepseek-ai/dsh-mcp-client"', '  config:',
        '    serverName: qiaodoumayi-canvas', '    transport: stdio', `    command: ${JSON.stringify(command)}`,
        `    args: ${JSON.stringify(args)}`, `    env: ${JSON.stringify(env)}`].join('\n');
    if (format === 'json') return JSON.stringify({ mcpServers: { 'qiaodoumayi-canvas': { ...launch, command, args, env } } }, null, 2);
    return ['[mcp_servers.qiaodoumayi-canvas]', `command = ${JSON.stringify(command)}`,
        `args = ${JSON.stringify(args)}`, '', '[mcp_servers.qiaodoumayi-canvas.env]',
        ...Object.entries(env).map(([key, value]) => `${key} = ${JSON.stringify(value)}`)].join('\n');
}

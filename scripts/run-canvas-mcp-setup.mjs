import { configureCanvasMcp } from './canvas-mcp-setup.mjs';
async function main() {
  let input = '', request;
  try {
    for await (const chunk of process.stdin) {
      input += chunk;
      if (input.length > 32768) throw new Error('连接配置过大');
    }
    try { request = JSON.parse(input); } catch { throw new Error('连接配置格式不正确'); }
    process.stdout.write(JSON.stringify(await configureCanvasMcp(request)));
  } catch (error) {
    const message = request?.token ? error.message.replaceAll(request.token, '[redacted]') : error.message;
    process.stdout.write(JSON.stringify({ error: message }));
    process.exitCode = 1;
  }
}
void main();

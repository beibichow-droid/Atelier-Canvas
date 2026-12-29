const { existsSync, readdirSync, statSync } = require('node:fs');
const path = require('node:path');

function resolveChatCodexPath() {
  const executable = process.platform === 'win32' ? 'codex.exe' : 'codex';
  const installed = (process.env.PATH || '').split(path.delimiter).filter(Boolean).map(dir => path.join(dir, executable)).find(p => existsSync(p));
  if (installed) return installed;
  // Desktop launches do not necessarily inherit the Codex CLI PATH.
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    const desktopBin = path.join(process.env.LOCALAPPDATA, 'OpenAI', 'Codex', 'bin');
    if (existsSync(desktopBin)) {
      const candidates = readdirSync(desktopBin, { withFileTypes: true })
        .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
        .map(entry => path.join(desktopBin, entry.name, executable))
        .filter(file => existsSync(file) && statSync(file).isFile())
        .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
      if (candidates.length) return candidates[0];
    }
  }
  const triples = { win32: { x64: 'x86_64-pc-windows-msvc', arm64: 'aarch64-pc-windows-msvc' }, darwin: { x64: 'x86_64-apple-darwin', arm64: 'aarch64-apple-darwin' }, linux: { x64: 'x86_64-unknown-linux-musl', arm64: 'aarch64-unknown-linux-musl' } };
  const pkg = require.resolve(`@openai/codex-${process.platform}-${process.arch}/package.json`);
  const exe = path.join(path.dirname(pkg), 'vendor', triples[process.platform]?.[process.arch] || '', 'bin', executable).replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
  if (!existsSync(exe)) throw new Error('未找到 Codex CLI，请检查桌面端安装');
  return exe;
}
module.exports = { resolveChatCodexPath };

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function validateImageWashDownloadUrl(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  let url;
  try { url = new URL(text); } catch { throw new Error('请提供增强组件 ZIP 的 HTTPS 下载直链。'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) {
    throw new Error('增强组件下载地址必须为 HTTPS 直链，且不能包含账号、密码或锚点。');
  }
  return text;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const path = fileURLToPath(new URL('../src-tauri/resources/image-wash/manifest.json', import.meta.url));
    const manifest = JSON.parse(readFileSync(path, 'utf8'));
    if (process.argv[2] === '--check') {
      validateImageWashDownloadUrl(manifest.url);
      console.log('[image-wash] 在线下载地址已配置，安装清单会内置到 EXE。');
    } else {
      manifest.url = validateImageWashDownloadUrl(process.argv[2]);
      writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
      console.log('[image-wash] 下载地址已保存。重新打包后，用户可在软件内下载增强组件。');
    }
  } catch (error) {
    console.error(`[image-wash] ${error.message}\n请先上传 src-tauri/resources/image-wash/atelier-image-wash-v1.zip，再运行 npm run image-wash:source -- <HTTPS下载直链>。`);
    process.exitCode = 1;
  }
}

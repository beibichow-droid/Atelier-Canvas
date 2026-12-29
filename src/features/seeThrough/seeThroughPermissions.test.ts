import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('allows the registered See-through download commands in the main desktop window', () => {
    const read = (path: string) => readFileSync(new URL(`../../../src-tauri/${path}`, import.meta.url), 'utf8');
    const permissions = read('permissions/app-commands.toml').split('[[permission]]');
    const permission = permissions.find(block => /identifier\s*=\s*"allow-eagle-and-proxy"/.test(block));
    const allowed = permission?.match(/commands\.allow\s*=\s*\[([\s\S]*?)\]/)?.[1].match(/"[^"]+"/g) ?? [];
    const handlers = read('src/lib.rs');
    const config = JSON.parse(read('tauri.conf.json'));
    expect(config.app.security.capabilities.some((capability: { windows: string[]; permissions: unknown[] }) =>
        capability.windows.includes('main') && capability.permissions.includes('allow-eagle-and-proxy'))).toBe(true);
    for (const command of ['see_through_install', 'see_through_install_status', 'see_through_install_cancel']) {
        expect(handlers).toContain(`local_models::see_through_install::${command},`);
        expect(allowed, `${command} must be allowed before the WebView can invoke it`).toContain(`"${command}"`);
    }
});

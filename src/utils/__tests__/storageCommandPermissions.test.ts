import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { storageManagementError } from '../../components/settings/storageManagementError';

describe('desktop storage command permissions', () => {
    const commands = ['storage_scan_local', 'storage_delete_local', 'storage_cloud_page', 'storage_cloud_preview', 'storage_local_preview', 'storage_delete_cloud', 'oss_index_db_dedup_delete'];
    const permission = readFileSync('src-tauri/permissions/app-commands.toml', 'utf8').split('[[permission]]').find(block => block.includes('identifier = "allow-eagle-and-proxy"')) || '';
    const allowed = [...(permission.match(/commands\.allow\s*=\s*\[([\s\S]*?)\]/)?.[1] || '').matchAll(/"([^"]+)"/g)].map(match => match[1]);
    const registrations = readFileSync('src-tauri/src/lib.rs', 'utf8');
    for (const command of commands) it(`allows ${command} through the desktop IPC boundary`, () => {
        expect(allowed).toContain(command);
        expect(registrations).toContain(`${command.startsWith('storage_') ? 'storage_management' : 'oss_index_db'}::${command},`);
    });
    it('attaches the permission to the main desktop window', () => {
        const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
        const capability = config.app.security.capabilities.find((item: { windows?: string[] }) => item.windows?.includes('main'));
        expect(capability.permissions).toContain('allow-eagle-and-proxy');
    });
});

describe('storage error messages', () => {
    it('explains denied IPC permissions before considering a missing command', () => {
        expect(storageManagementError('storage_scan_local not allowed. Command not found')).toContain('未获桌面权限');
        expect(storageManagementError(new Error('storage_delete_cloud permission denied'))).toContain('未获桌面权限');
    });
    it('distinguishes a missing command and preserves provider errors', () => {
        expect(storageManagementError('Command storage_scan_local not found')).toContain('缺少存储管理接口');
        expect(storageManagementError('七牛云扫描失败：授权已失效')).toBe('七牛云扫描失败：授权已失效');
        expect(storageManagementError('七牛云扫描失败：permission denied')).toBe('七牛云扫描失败：permission denied');
    });
});

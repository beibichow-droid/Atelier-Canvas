import { exists, readFile } from '@tauri-apps/plugin-fs';
import { invoke } from '@tauri-apps/api/core';
import { applyPendingCacheDirectorySwitch, PENDING_CACHE_SWITCH_KEY } from './utils/cacheDirectorySwitch';
import { applyPendingTeachingMode } from './utils/teachingMode';

async function start() {
    try {
        const changed = await applyPendingCacheDirectorySwitch(localStorage, {
            read: async path => await exists(path) ? new TextDecoder().decode(await readFile(path)) : null,
            write: async (path, content) => { await invoke('write_text_file_atomic', { path, body: content }); },
        });
        if (changed) sessionStorage.removeItem('qiaodoumayi_studio_view');
    } catch (error) {
        localStorage.removeItem(PENDING_CACHE_SWITCH_KEY);
        alert(`缓存目录未切换，仍使用原目录。${error instanceof Error ? error.message : String(error)}`);
    }
    applyPendingTeachingMode(localStorage, sessionStorage);
    await import('./main');
}

void start();

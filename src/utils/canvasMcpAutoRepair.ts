import { invoke } from '@tauri-apps/api/core';
import type { CanvasMcpClientStatus } from './canvasMcpConfig';
import { ensureLocalBridge } from './localBridge';
import { getProductionApiGatewayState } from '../stores/productionApiGatewayStore';

const CONFIGURED_KEY = 'atelier_canvas_mcp_configured_clients';
// Doubao may restart itself and QwenWork needs a trust prompt, so they are only repaired from the dialog.
const SILENT_REPAIR = new Set(['codex', 'workbuddy', 'cursor', 'trae', 'claude', 'grokbot', 'deepseek', 'antigravity']);

export function readConfiguredMcpClients(): string[] {
    try {
        const value = JSON.parse(localStorage.getItem(CONFIGURED_KEY) || '[]');
        const listed = Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
        // Users connected before this list existed only have the last-used agent recorded.
        const last = localStorage.getItem('atelier_last_canvas_mcp_agent');
        return [...new Set(last ? [...listed, last] : listed)];
    } catch { return []; }
}

export function rememberConfiguredMcpClient(client: string) {
    try { localStorage.setItem(CONFIGURED_KEY, JSON.stringify([...new Set([...readConfiguredMcpClients(), client])])); }
    catch { /* optional preference */ }
}

export function forgetConfiguredMcpClient(client: string) {
    try {
        const next = readConfiguredMcpClients().filter(item => item !== client);
        localStorage.setItem(CONFIGURED_KEY, JSON.stringify(next));
        if (localStorage.getItem('atelier_last_canvas_mcp_agent') === client) {
            localStorage.removeItem('atelier_last_canvas_mcp_agent');
        }
    } catch { /* optional preference */ }
}

let started = false;
/**
 * The client configs hold absolute paths and the local token. Moving the portable EXE or resetting
 * the token silently breaks them, so on startup re-sync the clients this user already connected.
 */
export async function repairConfiguredMcpClients(): Promise<string[]> {
    if (started || typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return [];
    started = true;
    const clients = readConfiguredMcpClients().filter(client => SILENT_REPAIR.has(client));
    if (!clients.length || !getProductionApiGatewayState().settings.enabled) return [];
    if (!await ensureLocalBridge().catch(() => false)) return [];
    const repaired: string[] = [];
    for (const client of clients) {
        try {
            const status = await invoke<CanvasMcpClientStatus>('canvas_mcp_client_setup', { client, operation: 'status' });
            // Only repair an Atelier entry that still exists; a user who removed it keeps it removed.
            if (status.configured || !status.present) continue;
            await invoke('canvas_mcp_client_setup', { client, operation: 'install' });
            repaired.push(client);
        } catch { /* the dialog surfaces failures when the user opens it */ }
    }
    return repaired;
}

// Keep this module independent of application stores: bootstrap runs before they hydrate.
export const CACHE_CONFIG_KEY = 'qiaodoumayi_cache_directory_config';
export const PENDING_CACHE_SWITCH_KEY = 'qiaodoumayi_pending_cache_switch';
export const CACHE_BROWSER_STATE_FILE = '.workspace-browser-state.json';

/** Document data belongs to its directory; API credentials and UI preferences stay shared. */
export function isCacheDirectoryContentKey(key: string): boolean {
    const prefixes = [
        'qiaodoumayi_interior_design_', 'qiaodoumayi_commerce_',
        'qiaodoumayi_terrain_editor_',
        'qiaodoumayi_terrain_original_',
        'qiaodoumayi_chat_sessions', 'qiaodoumayi_history_deleted', 'qiaodoumayi_canvas_state',
        'qiaodoumayi_project_memory', 'qiaodoumayi_script_', 'qiaodoumayi_storyboard_',
        'qiaodoumayi_generation_', 'qiaodoumayi_studio_generation_', 'studio-generation-workspace',
        'qiaodoumayi_studio_home_local_skill_roots', 'qiaodoumayi_studio_home_local_skill_workspaces',
        'qiaodoumayi_local_skill_roots', 'qiaodoumayi_local_skill_workspaces',
        'qiaodoumayi_studio_home_tools:', 'workspace-browser-session:',
        'qiaodoumayi_production_history', 'qiaodoumayi_production_job_queue',
        'qiaodoumayi_production_run_checkpoints', 'qiaodoumayi_production_recipes',
        'qiaodoumayi_production_triggers', 'qiaodoumayi_production_recipe_pool',
        'qiaodoumayi_material_lib_', 'qiaodoumayi_global_oss_upload_dedup',
        'qiaodoumayi_local_edit_', 'qiaodoumayi_eight_directions_', 'qiaodoumayi_scene_generation_', 'qiaodoumayi_starter_character_', 'qiaodoumayi_hd2d_character_', 'qiaodoumayi_effect_library_', 'qiaodoumayi_tile_adjust_', 'qiaodoumayi_sprite_sheet_adjust_', 'qiaodoumayi_gif_merge_', 'qiaodoumayi_hd2d_optimize_',
        'qiaodoumayi_pixel_character_', 'qiaodoumayi_character_actions_', 'qiaodoumayi_image_matte_', 'qiaodoumayi_pixel_optimize_', 'qiaodoumayi_image_process_', 'qiaodoumayi_layer_composer_', 'qiaodoumayi_map_stitch_', 'qiaodoumayi_video_frames_', 'qiaodoumayi_free_sequence_',
    ];
    return prefixes.some(prefix => key.startsWith(prefix)) || [
        'qiaodoumayi_history', 'qiaodoumayi_project_name', 'qiaodoumayi_projects',
        'qiaodoumayi_studio_home_chat', 'qiaodoumayi_studio_home_chat_threads',
        'qiaodoumayi_studio_home_threads', 'qiaodoumayi_studio_home_conversation_view',
        'qiaodoumayi_studio_home_local_skill', 'qiaodoumayi_studio_home_local_skill_last_root',
        'qiaodoumayi_local_skill_last_root', 'qiaodoumayi_studio_home_workspaces_isolated_v1',
        'qiaodoumayi_batch_item_category_map', 'qiaodoumayi_batch_manage_favorites',
    ].includes(key);
}

const savers = new Set<() => Promise<unknown>>();
export function registerCacheDirectorySaver(save: () => Promise<unknown>): () => void {
    savers.add(save);
    return () => { savers.delete(save); };
}

export async function flushCacheDirectoryState(): Promise<void> {
    // Keep the old root active throughout every save and through pagehide.
    for (const save of savers) await save();
}

type SwitchFiles = {
    read(path: string): Promise<string | null>;
    write(path: string, body: string): Promise<void>;
};

function snapshot(storage: Storage): Record<string, string> {
    const result: Record<string, string> = {};
    for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key) result[key] = storage.getItem(key)!;
    }
    return result;
}

/** Called only before importing main.tsx, so no old React state can save into the new root. */
export async function applyPendingCacheDirectorySwitch(storage: Storage, files: SwitchFiles): Promise<boolean> {
    const pending = storage.getItem(PENDING_CACHE_SWITCH_KEY);
    if (!pending) return false;
    const { source, target } = JSON.parse(pending) as { source: string; target: string };
    if (!source || !target) throw new Error('缓存目录切换信息无效。');
    const before = snapshot(storage);
    const content = Object.fromEntries(Object.entries(before).filter(([key]) => isCacheDirectoryContentKey(key)));
    // Only write to the ORIGINAL directory. Media, projects and databases remain untouched.
    await files.write(`${source}/${CACHE_BROWSER_STATE_FILE}`, JSON.stringify(content));
    const destination = await files.read(`${target}/${CACHE_BROWSER_STATE_FILE}`);
    const restored: unknown = destination === null ? {} : JSON.parse(destination);
    if (!restored || typeof restored !== 'object' || Array.isArray(restored) ||
        Object.values(restored).some(value => typeof value !== 'string')) {
        throw new Error('所选目录的工作区记录无法读取，已保留原目录。');
    }
    // Resolve shared settings markers against the OLD root before switching roots.
    const shared: Record<string, string | null> = {};
    for (const [key, value] of Object.entries(before)) {
        if (value !== '__QDMY_DISK_V1__' || isCacheDirectoryContentKey(key)) continue;
        const body = await files.read(`${source}/localStorage/${key.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`);
        // A missing file leaves a stale marker, not settings that require the old root.
        // Actual read failures still abort before changing browser state.
        shared[key] = body;
    }
    try {
        for (const key of Object.keys(content)) storage.removeItem(key);
        for (const [key, value] of Object.entries(restored)) {
            if (isCacheDirectoryContentKey(key)) storage.setItem(key, value as string);
        }
        for (const [key, value] of Object.entries(shared)) {
            if (value === null) storage.removeItem(key);
            else storage.setItem(key, value);
        }
        storage.setItem(CACHE_CONFIG_KEY, JSON.stringify({ enabled: true, directoryPath: target }));
        storage.removeItem(PENDING_CACHE_SWITCH_KEY);
    } catch (error) {
        // Restore browser state if quota or a storage write prevents the switch.
        for (const key of Object.keys(snapshot(storage))) if (!(key in before)) storage.removeItem(key);
        for (const [key, value] of Object.entries(before)) storage.setItem(key, value);
        throw error;
    }
    return true;
}

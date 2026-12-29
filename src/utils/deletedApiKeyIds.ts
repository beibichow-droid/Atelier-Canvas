export const DELETED_API_KEY_IDS_STORAGE_KEY = 'qiaodoumayi_deleted_api_key_ids';

/** Keep tombstones without credential text so old selections cannot revive deleted keys. */
export function loadDeletedApiKeyIds(): string[] {
    try {
        const ids = JSON.parse(localStorage.getItem(DELETED_API_KEY_IDS_STORAGE_KEY) || '[]');
        return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
    } catch { return []; }
}

export function isDeletedApiKeyId(id: string | null | undefined): boolean {
    return !!id && loadDeletedApiKeyIds().includes(id);
}

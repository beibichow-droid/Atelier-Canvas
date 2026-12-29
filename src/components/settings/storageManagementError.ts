export function storageManagementError(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error || '操作失败，请重试。');
    if (/\b(?:storage_(?:scan_local|delete_local|local_preview|cloud_page|cloud_preview|delete_cloud)|oss_index_db_dedup_delete)\b.*(?:not allowed|permission denied)/i.test(message)) return '存储管理接口未获桌面权限，请更新桌面画布。';
    if (/command.*not found|unknown command/i.test(message)) return '当前桌面画布缺少存储管理接口，请更新桌面画布。';
    return message;
}

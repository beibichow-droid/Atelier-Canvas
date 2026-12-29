/** Persisted canvas fields: keep this contract free of runtime imports. */
export const OSS_REMOTE_URL_SETTING_KEY = '_ossRemoteUrl';
export const OSS_THUMBNAIL_URL_SETTING_KEY = '_ossThumbnailUrl';
export const OSS_URL_ONLY_MODE_KEY = '_ossUrlOnlyMode';
/** Original URLs aligned with previewMjImages; never derive them from thumbnail paths. */
export const PREVIEW_MJ_OSS_REMOTE_URLS_KEY = 'previewMjOssRemoteUrls';
export const OSS_UPLOADING_SETTING_KEY = '_ossUploading';
/** Placeholder for a split tile until local persistence/upload completes. */
export const CROP_SPLIT_PENDING_SETTING_KEY = '_cropSplitPending';

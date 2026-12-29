/**
 * qiaodomayi onInit：进画布先清一次过期缓存，把旧会话残留摊到打开项目的时刻。
 */

import { pruneExpiredLocalStorageShortCache } from './localStorageShortCache';
import { cleanupExpiredOssUrlSessionCache } from './ossUrlLocalCache';

export function cleanupExpiredCanvasCaches(): void {
    pruneExpiredLocalStorageShortCache();
    cleanupExpiredOssUrlSessionCache();
}

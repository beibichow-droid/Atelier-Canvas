import type { LightboxRecoveryServices } from './lightboxRecoveryTypes';
/** Keep native timer receivers intact (no detached window method calls). */
export const browserLightboxRecoveryServices: LightboxRecoveryServices = {
    async resolve(item, nodes) {
        const { resolveHistoryGlobalOssLightboxUrl } = await import('../../utils/globalOssMaterial');
        return resolveHistoryGlobalOssLightboxUrl(item, nodes);
    },
    now: () => Date.now(),
    schedule: (callback, delay) => setTimeout(callback, delay),
    clear: timer => clearTimeout(timer),
    report: error => console.warn('[LightboxRecovery] 原图恢复失败:', error),
};

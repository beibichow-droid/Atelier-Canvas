/**
 * 各面板「云端备份」文案：随「设置 → 画布功能 → 图床」图床切换（OSS / Cloudinary）实时更新。
 */

import { useEffect, useMemo, useState } from 'react';
import { tUi, useUiLanguage } from '../i18n/uiLanguage';
import {
    getMediaHostingBackupConfigHint,
    getMediaHostingBackupEnableLabel,
} from '../utils/mediaHostingBackupStorage';
import {
    getMediaHostingProvider,
    getMediaHostingProviderDisplayName,
    MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT,
    MEDIA_HOSTING_OSS_STORAGE_KEY,
} from '../utils/mediaHostingOss';

export function useMediaHostingBackupUi() {
    const language = useUiLanguage();
    const [tick, setTick] = useState(0);

    useEffect(() => {
        const refresh = () => setTick((n) => n + 1);
        refresh();
        window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, refresh);
        const onStorage = (e: StorageEvent) => {
            if (e.key === MEDIA_HOSTING_OSS_STORAGE_KEY) refresh();
        };
        window.addEventListener('storage', onStorage);
        return () => {
            window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, refresh);
            window.removeEventListener('storage', onStorage);
        };
    }, []);

    return useMemo(() => {
        void tick;
        const provider = getMediaHostingProvider();
        const providerName = tUi(getMediaHostingProviderDisplayName(provider));
        return {
            provider,
            providerName,
            getEnableLabel: (areaLabel: string) => getMediaHostingBackupEnableLabel(areaLabel),
            configHint: getMediaHostingBackupConfigHint(),
        };
    }, [tick, language]);
}

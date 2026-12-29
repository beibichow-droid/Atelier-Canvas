/**
 * 素材库 OSS 备份 Hook
 * 提供素材管理备份与下载恢复功能，维护备份设置与增量拉取进度。
 */

import { useCallback, useEffect, useState } from 'react';
import {
  loadMaterialOssBackupSettings,
  saveMaterialOssBackupSettings,
  uploadMaterialToOss,
  downloadMaterialFromOss,
  MATERIAL_OSS_BACKUP_CHANGED_EVENT,
  type MaterialOssBackupSettings,
  type MaterialOssProgress,
} from '../utils/materialOssBackup';
import { isMediaHostingBackupConfigured } from '../utils/mediaHostingBackupStorage';
import { MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT } from '../utils/mediaHostingOss';

export type MaterialOssOperationKind = 'upload' | 'download' | null;

export type MaterialOssBackupProgress = MaterialOssProgress & {
  kind: MaterialOssOperationKind;
};

const idleProgress = (): MaterialOssBackupProgress => ({
  percent: 0,
  message: '',
  kind: null,
});

export function useMaterialOssBackup() {
  const [settings, setSettings] = useState<MaterialOssBackupSettings>(() => loadMaterialOssBackupSettings());
  const [ossBusy, setOssBusy] = useState(false);
  const [ossMessage, setOssMessage] = useState('');
  const [ossProgress, setOssProgress] = useState<MaterialOssBackupProgress>(idleProgress);

  const [cloudBackupReady, setCloudBackupReady] = useState(() => isMediaHostingBackupConfigured());

  useEffect(() => {
    const refresh = () => setCloudBackupReady(isMediaHostingBackupConfigured());
    refresh();
    window.addEventListener(MATERIAL_OSS_BACKUP_CHANGED_EVENT, refresh);
    window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, refresh);
    return () => {
      window.removeEventListener(MATERIAL_OSS_BACKUP_CHANGED_EVENT, refresh);
      window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, refresh);
    };
  }, []);

  const ossAvailable = cloudBackupReady && settings.enabled;

  const reloadSettings = useCallback(() => {
    setSettings(loadMaterialOssBackupSettings());
  }, []);

  useEffect(() => {
    window.addEventListener(MATERIAL_OSS_BACKUP_CHANGED_EVENT, reloadSettings);
    window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, reloadSettings);
    return () => {
      window.removeEventListener(MATERIAL_OSS_BACKUP_CHANGED_EVENT, reloadSettings);
      window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, reloadSettings);
    };
  }, [reloadSettings]);

  const updateSettings = useCallback((patch: Partial<MaterialOssBackupSettings>) => {
    const next = { ...loadMaterialOssBackupSettings(), ...patch };
    saveMaterialOssBackupSettings(next);
    setSettings(next);
  }, []);

  const uploadToCloud = useCallback(async (overrideRootPath?: string | null) => {
    setOssBusy(true);
    setOssProgress({ percent: 0, message: '准备备份素材库...', kind: 'upload' });
    setOssMessage('');
    try {
      await uploadMaterialToOss((p) => {
        setOssProgress({ percent: p.percent, message: p.message, kind: 'upload' });
        setOssMessage(p.message);
      }, overrideRootPath);
      setOssMessage('备份成功');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setOssMessage(`备份失败: ${msg}`);
      throw e;
    } finally {
      setOssBusy(false);
      setTimeout(() => setOssProgress(idleProgress()), 1500);
    }
  }, []);

  const downloadFromCloud = useCallback(async (overrideRootPath?: string | null) => {
    setOssBusy(true);
    setOssProgress({ percent: 0, message: '准备从云端恢复素材库...', kind: 'download' });
    setOssMessage('');
    try {
      await downloadMaterialFromOss((p) => {
        setOssProgress({ percent: p.percent, message: p.message, kind: 'download' });
        setOssMessage(p.message);
      }, overrideRootPath);
      setOssMessage('恢复成功');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setOssMessage(`恢复失败: ${msg}`);
      throw e;
    } finally {
      setOssBusy(false);
      setTimeout(() => setOssProgress(idleProgress()), 1500);
    }
  }, []);

  return {
    settings,
    updateSettings,
    ossBusy,
    ossMessage,
    ossProgress,
    ossAvailable,
    uploadToCloud,
    downloadFromCloud,
  };
}

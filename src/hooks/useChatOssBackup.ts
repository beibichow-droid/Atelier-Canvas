/**
 * 聊天会话 OSS 备份 Hook
 * 提供聊天记录上传/恢复功能，支持备份状态与进度监听。
 */

import { useCallback, useEffect, useState } from 'react';
import {
  loadChatOssBackupSettings,
  saveChatOssBackupSettings,
  uploadChatToOss,
  downloadChatFromOss,
  CHAT_OSS_BACKUP_CHANGED_EVENT,
  type ChatOssBackupSettings,
  type ChatOssProgress,
} from '../utils/chatOssBackup';
import { isMediaHostingBackupConfigured } from '../utils/mediaHostingBackupStorage';
import { MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT } from '../utils/mediaHostingOss';

export type ChatOssOperationKind = 'upload' | 'download' | null;

export type ChatOssBackupProgress = ChatOssProgress & {
  kind: ChatOssOperationKind;
};

const idleProgress = (): ChatOssBackupProgress => ({
  percent: 0,
  message: '',
  kind: null,
});

export function useChatOssBackup() {
  const [settings, setSettings] = useState<ChatOssBackupSettings>(() => loadChatOssBackupSettings());
  const [ossBusy, setOssBusy] = useState(false);
  const [ossMessage, setOssMessage] = useState('');
  const [ossProgress, setOssProgress] = useState<ChatOssBackupProgress>(idleProgress);

  const [cloudBackupReady, setCloudBackupReady] = useState(() => isMediaHostingBackupConfigured());

  useEffect(() => {
    const refresh = () => setCloudBackupReady(isMediaHostingBackupConfigured());
    refresh();
    window.addEventListener(CHAT_OSS_BACKUP_CHANGED_EVENT, refresh);
    window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, refresh);
    return () => {
      window.removeEventListener(CHAT_OSS_BACKUP_CHANGED_EVENT, refresh);
      window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, refresh);
    };
  }, []);

  const ossAvailable = cloudBackupReady && settings.enabled;

  const reloadSettings = useCallback(() => {
    setSettings(loadChatOssBackupSettings());
  }, []);

  useEffect(() => {
    window.addEventListener(CHAT_OSS_BACKUP_CHANGED_EVENT, reloadSettings);
    window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, reloadSettings);
    return () => {
      window.removeEventListener(CHAT_OSS_BACKUP_CHANGED_EVENT, reloadSettings);
      window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, reloadSettings);
    };
  }, [reloadSettings]);

  const updateSettings = useCallback((patch: Partial<ChatOssBackupSettings>) => {
    const next = { ...loadChatOssBackupSettings(), ...patch };
    saveChatOssBackupSettings(next);
    setSettings(next);
  }, []);

  const uploadToCloud = useCallback(async () => {
    setOssBusy(true);
    setOssProgress({ percent: 0, message: '准备备份...', kind: 'upload' });
    setOssMessage('');
    try {
      await uploadChatToOss((p) => {
        setOssProgress({ percent: p.percent, message: p.message, kind: 'upload' });
        setOssMessage(p.message);
      });
      setOssMessage('备份成功');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setOssMessage(`备份失败: ${msg}`);
      throw e;
    } finally {
      setOssBusy(false);
      setTimeout(() => setOssProgress(idleProgress()), 1000);
    }
  }, []);

  const downloadFromCloud = useCallback(async () => {
    setOssBusy(true);
    setOssProgress({ percent: 0, message: '准备恢复...', kind: 'download' });
    setOssMessage('');
    try {
      await downloadChatFromOss((p) => {
        setOssProgress({ percent: p.percent, message: p.message, kind: 'download' });
        setOssMessage(p.message);
      });
      setOssMessage('恢复成功');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setOssMessage(`恢复失败: ${msg}`);
      throw e;
    } finally {
      setOssBusy(false);
      setTimeout(() => setOssProgress(idleProgress()), 1000);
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

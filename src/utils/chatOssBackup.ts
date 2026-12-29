/**
 * 聊天会话 OSS 备份与恢复：复用阿里云 OSS 凭证，独立配置聊天云端目录。
 * 独立于项目管理，将聊天记录 (chat_sessions.json) 备份至 OSS，并可从云端拉取恢复。
 */

import {
  loadMediaHostingOssConfig,
  type MediaHostingOssConfig,
} from './mediaHostingOss';
import {
  assertMediaHostingBackupReady,
  mediaHostingGetBytes,
  mediaHostingPutBytes,
} from './mediaHostingBackupStorage';
import { localCacheManager } from '../hooks/useCacheDirectory';
import type { ChatSession } from '../types';

export const CHAT_OSS_BACKUP_STORAGE_KEY = 'qiaodoumayi_chat_oss_backup';
export const CHAT_OSS_BACKUP_CHANGED_EVENT = 'qiaodoumayi-chat-oss-backup-changed';
export const CHAT_OSS_RESTORED_EVENT = 'qiaodoumayi-chat-restored';

/** 与本地 Chat 文件夹对应的默认 OSS 子目录名 */
export const DEFAULT_CHAT_OSS_FOLDER_NAME = 'Chat';

export type ChatOssBackupSettings = {
  /** 是否启用聊天记录 OSS 备份 */
  enabled: boolean;
  /** OSS 上的文件夹名（前缀下的子目录），默认 Chat */
  folderName: string;
};

/** OSS 上传/下载进度（供 Chat 面板展示） */
export type ChatOssProgress = {
  percent: number;
  message: string;
};

export type ChatOssProgressCallback = (p: ChatOssProgress) => void;

function getDefaultSettings(): ChatOssBackupSettings {
  return {
    enabled: false,
    folderName: DEFAULT_CHAT_OSS_FOLDER_NAME,
  };
}

export function loadChatOssBackupSettings(): ChatOssBackupSettings {
  try {
    const raw = localStorage.getItem(CHAT_OSS_BACKUP_STORAGE_KEY);
    if (!raw) return getDefaultSettings();
    const p = JSON.parse(raw) as Partial<ChatOssBackupSettings>;
    return {
      enabled: Boolean(p.enabled),
      folderName: String(p.folderName ?? DEFAULT_CHAT_OSS_FOLDER_NAME).trim() || DEFAULT_CHAT_OSS_FOLDER_NAME,
    };
  } catch {
    return getDefaultSettings();
  }
}

export function saveChatOssBackupSettings(next: ChatOssBackupSettings): void {
  const normalized: ChatOssBackupSettings = {
    enabled: Boolean(next.enabled),
    folderName: String(next.folderName ?? DEFAULT_CHAT_OSS_FOLDER_NAME).trim() || DEFAULT_CHAT_OSS_FOLDER_NAME,
  };
  localStorage.setItem(CHAT_OSS_BACKUP_STORAGE_KEY, JSON.stringify(normalized));
  window.dispatchEvent(new CustomEvent(CHAT_OSS_BACKUP_CHANGED_EVENT));
}

/**
 * 聊天备份 OSS 根路径：仅使用设置的文件夹名（默认 Chat）
 */
export function buildChatOssRootPrefix(
  _ossCfg: MediaHostingOssConfig,
  folderName: string
): string {
  const folder = (folderName || DEFAULT_CHAT_OSS_FOLDER_NAME).trim().replace(/^\/+/, '').replace(/\/+$/, '');
  return folder === '' ? '' : `${folder}/`;
}

export function buildChatOssObjectKey(rootPrefix: string, fileName: string): string {
  const root = rootPrefix.replace(/^\/+/, '').replace(/\/+$/, '');
  const name = fileName.replace(/^\/+/, '');
  return `${root}/${name}`.replace(/\/+/g, '/');
}

/** 解析 Tauri invoke 抛错 */
export function formatChatOssInvokeError(e: unknown): string {
  if (typeof e === 'string' && e.trim()) return e;
  if (e && typeof e === 'object') {
    const msg = (e as { message?: string }).message;
    if (msg && String(msg).trim()) return String(msg);
  }
  const s = String(e ?? '').trim();
  return s || '读取云端失败';
}

export function assertChatOssCredentialsReady(): MediaHostingOssConfig {
  return assertMediaHostingBackupReady();
}

/** 备份本地聊天会话文件到云端 */
export async function uploadChatToOss(
  onProgress?: ChatOssProgressCallback
): Promise<void> {
  const cfg = assertChatOssCredentialsReady();
  const settings = loadChatOssBackupSettings();
  const root = buildChatOssRootPrefix(cfg, settings.folderName);

  onProgress?.({ percent: 10, message: '正在加载本地聊天会话数据...' });

  // 1. 尝试从本地缓存文件夹读取聊天记录
  let sessions: ChatSession[] | null = null;
  if (localCacheManager.isAvailable()) {
    try {
      sessions = await localCacheManager.loadChatSessions();
    } catch (e) {
      console.warn('[chatOssBackup] loadChatSessions from disk failed:', e);
    }
  }

  // 2. 如果缓存读取不可用或无数据，则退避到 localStorage 获取
  if (!sessions || sessions.length === 0) {
    try {
      const raw = localStorage.getItem('qiaodoumayi_chat_sessions');
      if (raw) {
        sessions = JSON.parse(raw) as ChatSession[];
      }
    } catch (e) {
      console.warn('[chatOssBackup] loadChatSessions from localStorage failed:', e);
    }
  }

  if (!sessions) {
    throw new Error('本地未找到有效的聊天会话记录，无法备份。');
  }

  onProgress?.({ percent: 30, message: '正在序列化数据并准备上传...' });

  const payload = JSON.stringify(sessions, null, 2);
  const bytes = new TextEncoder().encode(payload);
  const objectKey = buildChatOssObjectKey(root, 'chat_sessions.json');

  onProgress?.({ percent: 50, message: `正在上传聊天记录到 OSS (路径: ${objectKey})...` });

  await mediaHostingPutBytes(objectKey, bytes, 'application/json', cfg);

  onProgress?.({ percent: 100, message: '聊天记录备份完成' });
}

/** 从云端拉取聊天会话并恢复 */
export async function downloadChatFromOss(
  onProgress?: ChatOssProgressCallback
): Promise<void> {
  const cfg = assertChatOssCredentialsReady();
  const settings = loadChatOssBackupSettings();
  const root = buildChatOssRootPrefix(cfg, settings.folderName);

  onProgress?.({ percent: 20, message: '正在从 OSS 云端拉取聊天记录文件...' });

  const objectKey = buildChatOssObjectKey(root, 'chat_sessions.json');
  let bytes: Uint8Array;
  try {
    bytes = await mediaHostingGetBytes(objectKey, cfg);
  } catch (e) {
    throw new Error(`拉取云端聊天记录失败（文件可能未备份或不存在）：${formatChatOssInvokeError(e)}`);
  }

  onProgress?.({ percent: 60, message: '数据拉取成功，正在解析与格式化...' });

  const text = new TextDecoder().decode(bytes);
  let sessions: ChatSession[];
  try {
    sessions = JSON.parse(text) as ChatSession[];
    if (!Array.isArray(sessions)) {
      throw new Error('云端聊天会话数据格式不正确');
    }
  } catch (e) {
    throw new Error('解析云端聊天记录失败：' + (e instanceof Error ? e.message : String(e)));
  }

  onProgress?.({ percent: 80, message: '正在覆盖本地聊天记录...' });

  // 1. 同步写入 localStorage
  localStorage.setItem('qiaodoumayi_chat_sessions', JSON.stringify(sessions));

  // 2. 同步写入资源缓存目录 (若可用)
  if (localCacheManager.isAvailable()) {
    try {
      await localCacheManager.saveChatSessions(sessions);
    } catch (e) {
      console.warn('[chatOssBackup] saveChatSessions to cache path failed:', e);
    }
  }

  // 3. 触发全局刷新事件
  window.dispatchEvent(new CustomEvent(CHAT_OSS_RESTORED_EVENT));

  onProgress?.({ percent: 100, message: '聊天记录恢复成功！' });
}


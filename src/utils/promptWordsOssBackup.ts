/**
 * 常用提示词库 / Skill 库 OSS 备份与恢复
 * 默认云端目录：Prompt words/（与资源缓存本地子目录约定一致）
 */

import {
  type MediaHostingOssConfig,
} from './mediaHostingOss';
import {
  assertMediaHostingBackupReady,
  formatMediaHostingInvokeError,
  mediaHostingGetBytes,
  mediaHostingPutBytes,
} from './mediaHostingBackupStorage';
import { PROMPT_LIBRARY_KEY } from '../config/prompts';
import {
  SAVED_SKILLS_CHANGED_EVENT,
  SAVED_SKILLS_KEY,
  getSavedSkills,
  syncSavedSkillsToPromptWordsDir,
  type SavedSkillItem,
} from '../config/savedSkills';
import type { PromptItem } from '../types';

/** OSS 上的默认文件夹名（与资源缓存 `Prompt words/` 一致） */
export const DEFAULT_PROMPT_WORDS_OSS_FOLDER_NAME = 'Prompt words';

export const PROMPT_LIBRARY_OSS_FILE = 'prompt_library.json';
export const SAVED_SKILLS_OSS_FILE = 'saved_skills.json';

export const PROMPT_LIBRARY_RESTORED_EVENT = 'qiaodoumayi-prompt-library-restored';

export type PromptWordsOssProgress = {
  percent: number;
  message: string;
};

export type PromptWordsOssProgressCallback = (p: PromptWordsOssProgress) => void;

function buildPromptWordsOssRootPrefix(folderName: string): string {
  const folder = (folderName || DEFAULT_PROMPT_WORDS_OSS_FOLDER_NAME)
    .trim()
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
  return folder === '' ? '' : `${folder}/`;
}

function buildPromptWordsOssObjectKey(rootPrefix: string, fileName: string): string {
  const root = rootPrefix.replace(/^\/+/, '').replace(/\/+$/, '');
  const name = fileName.replace(/^\/+/, '');
  return `${root}/${name}`.replace(/\/+/g, '/');
}

function formatOssInvokeError(e: unknown): string {
  return formatMediaHostingInvokeError(e);
}

export function assertPromptWordsOssCredentialsReady(): MediaHostingOssConfig {
  return assertMediaHostingBackupReady();
}

function loadPromptLibraryForBackup(): PromptItem[] {
  try {
    const raw = localStorage.getItem(PROMPT_LIBRARY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PromptItem[]) : [];
  } catch {
    return [];
  }
}

function parsePromptLibraryJson(text: string): PromptItem[] {
  const parsed = JSON.parse(text) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error('云端提示词库数据格式不正确（须为 JSON 数组）');
  }
  return parsed as PromptItem[];
}

function parseSavedSkillsJson(text: string): SavedSkillItem[] {
  let parsed: unknown = JSON.parse(text);
  if (!Array.isArray(parsed)) {
    if (parsed !== null && typeof parsed === 'object' && Array.isArray((parsed as { skills?: unknown }).skills)) {
      parsed = (parsed as { skills: unknown[] }).skills;
    } else {
      throw new Error('云端 Skill 数据格式不正确（须为数组或含 skills 数组的对象）');
    }
  }
  if (!Array.isArray(parsed)) {
    throw new Error('云端 Skill 数据格式不正确');
  }
  return parsed as SavedSkillItem[];
}

/** 备份常用提示词库到 OSS：Prompt words/prompt_library.json */
export async function uploadPromptLibraryToPromptWordsOss(
  onProgress?: PromptWordsOssProgressCallback,
  library?: PromptItem[]
): Promise<void> {
  const cfg = assertPromptWordsOssCredentialsReady();
  const root = buildPromptWordsOssRootPrefix(DEFAULT_PROMPT_WORDS_OSS_FOLDER_NAME);
  const items = library ?? loadPromptLibraryForBackup();

  onProgress?.({ percent: 20, message: '正在序列化常用提示词库...' });
  const payload = JSON.stringify(items, null, 2);
  const bytes = new TextEncoder().encode(payload);
  const objectKey = buildPromptWordsOssObjectKey(root, PROMPT_LIBRARY_OSS_FILE);

  onProgress?.({ percent: 60, message: `正在上传到 OSS (${objectKey})...` });
  await mediaHostingPutBytes(objectKey, bytes, 'application/json', cfg);
  onProgress?.({ percent: 100, message: '常用提示词库云端备份完成' });
}

/** 从 OSS 恢复常用提示词库并覆盖本地 */
export async function downloadPromptLibraryFromPromptWordsOss(
  onProgress?: PromptWordsOssProgressCallback
): Promise<PromptItem[]> {
  const cfg = assertPromptWordsOssCredentialsReady();
  const root = buildPromptWordsOssRootPrefix(DEFAULT_PROMPT_WORDS_OSS_FOLDER_NAME);
  const objectKey = buildPromptWordsOssObjectKey(root, PROMPT_LIBRARY_OSS_FILE);

  onProgress?.({ percent: 20, message: '正在从云端拉取常用提示词库...' });
  let bytes: Uint8Array;
  try {
    bytes = await mediaHostingGetBytes(objectKey, cfg);
  } catch (e) {
    throw new Error(
      `拉取云端提示词库失败（文件可能未备份或不存在）：${formatOssInvokeError(e)}`
    );
  }

  onProgress?.({ percent: 60, message: '正在解析并写入本地...' });
  const text = new TextDecoder().decode(bytes);
  let items: PromptItem[];
  try {
    items = parsePromptLibraryJson(text);
  } catch (e) {
    throw new Error('解析云端提示词库失败：' + (e instanceof Error ? e.message : String(e)));
  }

  localStorage.setItem(PROMPT_LIBRARY_KEY, JSON.stringify(items));
  window.dispatchEvent(new CustomEvent(PROMPT_LIBRARY_RESTORED_EVENT));
  onProgress?.({ percent: 100, message: '常用提示词库已从云端恢复' });
  return items;
}

/** 备份 Skill 库到 OSS：Prompt words/saved_skills.json */
export async function uploadSavedSkillsToPromptWordsOss(
  onProgress?: PromptWordsOssProgressCallback
): Promise<void> {
  const cfg = assertPromptWordsOssCredentialsReady();
  const root = buildPromptWordsOssRootPrefix(DEFAULT_PROMPT_WORDS_OSS_FOLDER_NAME);
  const skills = getSavedSkills();

  onProgress?.({ percent: 20, message: '正在序列化 Skill 库...' });
  const payload = JSON.stringify(skills, null, 2);
  const bytes = new TextEncoder().encode(payload);
  const objectKey = buildPromptWordsOssObjectKey(root, SAVED_SKILLS_OSS_FILE);

  onProgress?.({ percent: 60, message: `正在上传到 OSS (${objectKey})...` });
  await mediaHostingPutBytes(objectKey, bytes, 'application/json', cfg);
  onProgress?.({ percent: 100, message: 'Skill 库云端备份完成' });
}

/** 从 OSS 恢复 Skill 库并覆盖本地 */
export async function downloadSavedSkillsFromPromptWordsOss(
  onProgress?: PromptWordsOssProgressCallback
): Promise<SavedSkillItem[]> {
  const cfg = assertPromptWordsOssCredentialsReady();
  const root = buildPromptWordsOssRootPrefix(DEFAULT_PROMPT_WORDS_OSS_FOLDER_NAME);
  const objectKey = buildPromptWordsOssObjectKey(root, SAVED_SKILLS_OSS_FILE);

  onProgress?.({ percent: 20, message: '正在从云端拉取 Skill 库...' });
  let bytes: Uint8Array;
  try {
    bytes = await mediaHostingGetBytes(objectKey, cfg);
  } catch (e) {
    throw new Error(`拉取云端 Skill 库失败（文件可能未备份或不存在）：${formatOssInvokeError(e)}`);
  }

  onProgress?.({ percent: 60, message: '正在解析并写入本地...' });
  const text = new TextDecoder().decode(bytes);
  let skills: SavedSkillItem[];
  try {
    skills = parseSavedSkillsJson(text);
  } catch (e) {
    throw new Error('解析云端 Skill 库失败：' + (e instanceof Error ? e.message : String(e)));
  }

  localStorage.setItem(SAVED_SKILLS_KEY, JSON.stringify(skills));
  await syncSavedSkillsToPromptWordsDir();
  window.dispatchEvent(new CustomEvent(SAVED_SKILLS_CHANGED_EVENT));
  onProgress?.({ percent: 100, message: 'Skill 库已从云端恢复' });
  return skills;
}

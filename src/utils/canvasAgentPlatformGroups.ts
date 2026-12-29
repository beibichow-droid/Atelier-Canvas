/**
 * Codex 本地桥接：平台分组 Key（qdm-*）能力清单 — 与画布 PlatformGroupPicker 一致
 */
import {
  PLATFORM_GROUP_AUTO,
  PLATFORM_GROUP_MODEL_KEY,
  PLATFORM_GROUP_MODEL_KEY_LABEL,
  type PlatformGroupTokenItem,
  type PricingCache,
  listSelectablePlatformGroups,
  resolveAutoPlatformGroup,
} from './platformGroupTokens';
import { savedApiKeyIdFromPlatformGroup } from './savedApiKeys';

export type CanvasAgentPlatformGroupOption = {
  /** 写入 node.settings.platformGroup 的值 */
  value: string;
  label: string;
  kind: 'auto' | 'model_key' | 'group';
  /** 用户口语 / 别名，供 Codex 匹配「用 xxx 分组的 key」 */
  aliases: string[];
};

export type CanvasAgentPlatformGroupsCapability = {
  settingsKey: 'platformGroup';
  nodeTypes: string[];
  autoValue: typeof PLATFORM_GROUP_AUTO;
  modelKeyValue: typeof PLATFORM_GROUP_MODEL_KEY;
  options: CanvasAgentPlatformGroupOption[];
  rules: string[];
  examples: Array<{ action: string; payload: Record<string, unknown> }>;
};

function uniqueStrings(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const s = String(raw || '').trim();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out;
}

function buildAliases(group: string, label: string): string[] {
  const g = String(group || '').trim();
  const l = String(label || '').trim();
  return uniqueStrings([
    g,
    l,
    l !== g ? l : '',
    `${g}分组`,
    `${g}分组key`,
    `${g}分组的key`,
    `${g}的key`,
    `用${g}`,
    g.toLowerCase(),
    g.replace(/\s+/g, ''),
  ]);
}

/** 根据当前画布已同步的分组令牌，生成 Codex 可用的分组 Key 列表 */
export function buildCanvasAgentPlatformGroupsCapability(
  tokens: PlatformGroupTokenItem[],
  pricing?: PricingCache | null,
): CanvasAgentPlatformGroupsCapability {
  const groups = listSelectablePlatformGroups(tokens, pricing);

  const sampleModel = groups.length > 0 ? undefined : 'gemini-3-pro-preview';
  const autoResolved = resolveAutoPlatformGroup(sampleModel, { tokens, pricing: pricing ?? null });

  const options: CanvasAgentPlatformGroupOption[] = [
    {
      value: PLATFORM_GROUP_AUTO,
      label: autoResolved ? `自动（${autoResolved}）` : '自动',
      kind: 'auto',
      aliases: uniqueStrings([
        '自动',
        '自动分组',
        '默认分组',
        'auto',
        autoResolved ? `自动${autoResolved}` : '',
        autoResolved ? `自动（${autoResolved}）` : '',
      ]),
    },
    {
      value: PLATFORM_GROUP_MODEL_KEY,
      label: PLATFORM_GROUP_MODEL_KEY_LABEL,
      kind: 'model_key',
      aliases: uniqueStrings([
        PLATFORM_GROUP_MODEL_KEY_LABEL,
        '模型key',
        '模型 key',
        '设置页key',
        '设置页 key',
        '该模型自己的key',
        '模型配置key',
      ]),
    },
    ...groups.map((group) => {
      const label = pricing?.usableGroupLabels?.[group]?.trim() || group;
      return {
        value: group,
        label,
        kind: 'group' as const,
        aliases: buildAliases(group, label),
      };
    }),
  ];

  return {
    settingsKey: 'platformGroup',
    nodeTypes: ['gen-image', 'gen-video', 'text-node'],
    autoValue: PLATFORM_GROUP_AUTO,
    modelKeyValue: PLATFORM_GROUP_MODEL_KEY,
    options,
    rules: [
      '绘画/视频/文本节点底栏「模型 Key」下拉与 capabilities.platformGroups.options 一致；Codex 不得臆造未列出的分组 id。',
      '用户说「用 gemini-t3 分组的 key / 用 gemini优质」→ update_node 或 create_node 的 settings.platformGroup 设为对应 options[].value（如 gemini-t3、gemini优质）。',
      `用户说「用模型 Key / 设置页该模型 key」→ settings.platformGroup="${PLATFORM_GROUP_MODEL_KEY}"。`,
      `用户说「自动分组」或未指定分组 → settings.platformGroup="${PLATFORM_GROUP_AUTO}" 或省略该字段。`,
      '切换 platformGroup 后若需立即生成，继续 run_generation；分组只影响后续请求使用的 API Key 解析，不会泄露任何 key 字符串。',
    ],
    examples: [
      {
        action: 'update_node',
        payload: {
          nodeId: '<gen-image-node-id>',
          settings: { platformGroup: groups[0] || PLATFORM_GROUP_AUTO },
        },
      },
      {
        action: 'update_node',
        payload: {
          nodeId: '<gen-image-node-id>',
          settings: { platformGroup: PLATFORM_GROUP_MODEL_KEY },
        },
      },
      {
        action: 'create_node',
        payload: {
          type: 'gen-image',
          prompt: '…',
          model: '<visibleModels.modelName>',
          settings: { platformGroup: groups[1] || groups[0] || PLATFORM_GROUP_AUTO },
        },
      },
    ],
  };
}

/** 将用户口语映射为 settings.platformGroup；无法识别时返回 null */
export function resolvePlatformGroupFromUserHint(
  hint: string,
  catalog: CanvasAgentPlatformGroupsCapability,
): string | null {
  const normalized = String(hint || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[「」"'‘’“”]/g, '');
  if (!normalized) return null;

  for (const opt of catalog.options) {
    const candidates = uniqueStrings([
      opt.value,
      opt.label,
      ...opt.aliases,
    ]).map((s) =>
      s
        .toLowerCase()
        .replace(/\s+/g, '')
        .replace(/[「」"'‘’“”]/g, ''),
    );
    if (candidates.some((c) => c && (normalized === c || normalized.includes(c) || c.includes(normalized)))) {
      return opt.value;
    }
  }
  return null;
}

export function isAllowedPlatformGroupValue(
  value: unknown,
  catalog?: CanvasAgentPlatformGroupsCapability | null,
): boolean {
  const s = String(value ?? '').trim();
  if (!s) return true;
  if (s === PLATFORM_GROUP_AUTO || s === PLATFORM_GROUP_MODEL_KEY) return true;
  if (savedApiKeyIdFromPlatformGroup(s)) return true;
  if (!catalog) return s.length > 0 && s.length <= 64;
  // 命中 options 任意项（含 auto / model_key / 分组）
  if (catalog.options.some((o) => o.value === s)) return true;
  // 目录尚未同步出分组时，勿误杀用户真实可用的令牌分组名（与底栏 Picker 同源）
  const hasGroupOptions = catalog.options.some((o) => o.kind === 'group');
  if (!hasGroupOptions) return s.length > 0 && s.length <= 64;
  return false;
}

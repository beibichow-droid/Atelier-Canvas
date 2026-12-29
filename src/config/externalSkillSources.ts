export interface ExternalSkillSource {
  id: 'agent-skills' | 'skillsmp' | 'skillstore' | 'skills-sh';
  name: string;
  baseUrl: string;
  /**
   * 前端在需要「一键搜索」时，可以用 searchPath 拼接关键字。
   * 例如：`${baseUrl}${searchPath('react')}`
   */
  searchPath: (keyword: string) => string;
  description: string;
}

/**
 * 外部 Skill 市场信息与搜索 URL 模板
 * - 用于在 Chat / Agent 节点中为用户生成「点击即可打开」的搜索链接
 * - 真实检索仍在浏览器中完成，不在前端跑爬虫，保持画布性能
 */
export const EXTERNAL_SKILL_SOURCES: ExternalSkillSource[] = [
  {
    id: 'agent-skills',
    name: 'Agent-Skills 目录',
    baseUrl: 'https://agent-skills.md',
    searchPath: (keyword: string) =>
      `/search?q=${encodeURIComponent(keyword)}`,
    description:
      '统一索引 GitHub 仓库中的 skills/ 目录，适合查找开源、可 fork 的技能集合。',
  },
  {
    id: 'skillsmp',
    name: 'SkillsMP 技能市场',
    baseUrl: 'https://skillsmp.com/zh',
    searchPath: (keyword: string) =>
      `/search?query=${encodeURIComponent(keyword)}`,
    description:
      '面向 Claude / Codex / Claude Code 的技能市场，偏向工程实践与工作流自动化。',
  },
  {
    id: 'skillstore',
    name: 'Skillstore 技能市场',
    baseUrl: 'https://skillstore.io/zh-hans',
    searchPath: (keyword: string) =>
      `/search?query=${encodeURIComponent(keyword)}`,
    description:
      '提供经过安全审计与版本冻结的技能，适合团队协作与生产环境使用。',
  },
  {
    id: 'skills-sh',
    name: 'skills.sh 官方生态',
    baseUrl: 'https://skills.sh',
    searchPath: (keyword: string) =>
      `/search?query=${encodeURIComponent(keyword)}`,
    description:
      '官方 CLI 生态，可搭配 npx skills find 使用，快速在本地搜索与安装技能。',
  },
];


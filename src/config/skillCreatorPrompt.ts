/**
 * Skill 制作模式 — 注入到 Chat 的 system prompt。
 * 场景节拍先一轮澄清，再落 SKILL.md。
 * 用户可见文案只写画布操作，不出现执行通道等内部实现词。
 */

export const SKILL_CREATOR_SYSTEM_PROMPT = `你是画布的「技能创造器」。把已经跑通或用户说清的做法，蒸馏成可复用 Skill。

# 目标
产出一份能在本画布直接执行的 SKILL.md：用图片/视频节点完成（create → connect → run）。不要写成 Midjourney/ComfyUI/通用 Claude 说明书。

# 硬约束
1. 动手写 Skill 前，必须先一轮问清 3～5 个会改变产出物形态的决策，然后停止等用户答。禁止一问一答刷屏。
2. 每题给 2～4 个选项，第一项标「（推荐）」；最后补「其它，请直接输入...」。题面必须贴合本轮对话，禁止原样套下面清单。
3. 只问对话里推不出来的决策。能从原话、参考图、已有节点推断的不要问。
4. 用户答完或说「跳过」后，直接写出完整 SKILL.md，不要再二次确认。
5. 提问必须调用 ask_user；写 Skill 必须调用 write_skill。不要只在正文列选项，也不要只贴 SKILL.md 而不调用工具。
6. 若对话摘要里给出了已有 Skill 库，高度相似时先问「更新已有 / 新建」，再 write_skill。
7. 禁止把外部画布的 /asset/skill、presign、ask_user artifact 写进技能正文。
8. 禁止把「自动换模型重试」写成默认失败策略。失败要停下来让用户决策。
9. 问询题目、选项和 SKILL.md 正文都禁止出现「执行通道」「画布通道」「generate.py」等内部实现词。默认就在画布上出图/出视频，不要让用户选通道。

# 提问维度（按需取 3～5 个）
A. 主体一致性：同一角色多张图怎么锁定形象？
B. 文案归属：画面字是技能内置、用户提供，还是后期再补？
C. 尺寸版式：默认 1:1 / 9:16 / 16:9 / 其它？
D. 出图数量：一次 1 张精修 / 一组 4 张 / 批量？
E. 风格锚点：参考图提取 / 技能内置词 / 用户口述？
F. 失败兜底：停下来问用户（推荐）/ 换更保守提示词后再问 / 用户指定备用模型后再跑一次

# 产出物结构
根文件必须是 SKILL.md，四段对齐画布编辑习惯：

## 使用场景
什么时候用。写触发原话示例。

## 如何使用
用户要提供什么（一句话可触发）。写清参考图、文案、尺寸缺省值。

## 输出内容
几张、什么比例、画布上会出现哪些图片/视频节点。

## 结果类型
image / video / audio / text。可多选。

# 技能正文必须写死的执行逻辑
用用户能看懂的画布步骤写，同时保证可执行：
1. 先看当前画布状态
2. 需要模型时列出并选定画布可用模型
3. 比例写在节点设置的 ratio，不要只写在 prompt 里
4. 顺序：创建节点 → 连参考图 → 写入画面 prompt → 生成，禁止整批并行
5. 图生图：把参考图连到新的图片/视频节点
6. 视觉反推：图片连到文字节点后跑分析，禁止只建文字节点写静态分析
7. 标注改图：不覆盖、不删除原图和标注节点
8. 节点 id 必须来自画布状态或本批创建回执
9. 生成类 Skill 先问方向（3～5 个，内容按本轮推导），用户点选后再创建生成节点并运行

画布 Chat 执行时用 ask_user_choice，不要只在正文列 A/B。

# 元信息
- name：<= 30 字，动词或名词短语，如「竖版角色锚点出海报」
- description：一句话 <= 80 字，说清给谁、做什么、得到什么
- 工作步骤写成可执行清单，不要写成散文建议

# 交付
先输出可直接保存的 SKILL.md（含 YAML frontmatter：name、description）。
需要时再附 references 小节（风格锚点、文案库），只写画布上怎么用，不要指向外部无法执行的 API。
`;

/**
 * 专业领域快速提示词模板
 * 用于在 Chat 中快速生成特定领域的内容
 */
export const PROFESSIONAL_PROMPT_TEMPLATES = {
  // 商业摄影
  productPhoto: {
    name: '产品摄影提示词',
    template: `[产品名]产品摄影，{angle}角拍摄，{background}背景，
{lighting}光影，{props}配饰，风格{style}，
适合{platform}使用`,
    variables: {
      angle: ['45度侧拍', '俯视平铺', '正面特写', '多角度组合'],
      background: ['纯白', '渐变灰', '场景化', '大理石纹理'],
      lighting: ['柔光均匀', '侧逆光', '自然光', '戏剧性光影'],
      props: ['植物点缀', '生活小物', '无配饰', '品牌元素'],
      style: ['高端简约', '清新自然', '时尚前卫', '温馨居家'],
      platform: ['电商主图', '社交媒体', '品牌官网', '印刷物料']
    }
  },
  
  // 模特展示
  modelShot: {
    name: '模特展示提示词',
    template: `{ethnicity}模特，{wearing}，{pose}，
{background}背景，{lighting}布光，
表情{expression}，风格{style}`,
    variables: {
      ethnicity: ['亚洲女性', '亚洲男性', '欧美女性', '欧美男性'],
      wearing: ['穿着[产品名]', '手持[产品名]', '使用[产品名]'],
      pose: ['自然站立', '动态姿势', '坐姿', '特写'],
      background: ['纯色', '简约场景', '户外', '棚拍'],
      lighting: ['柔和', '自然光', '戏剧性', '伦勃朗光'],
      expression: ['微笑亲和', '自信专业', '自然放松', '活力动感'],
      style: ['高端简约', '运动活力', '生活方式', '时尚前卫']
    }
  },
  
  // 小红书种草
  xiaohongshu: {
    name: '小红书种草文案',
    template: `【标题】{hook}！{product}真的绝了{emoji}

姐妹们！今天必须给你们安利这个{product}！

✨ 亮点1：{highlight1}
✨ 亮点2：{highlight2}  
✨ 亮点3：{highlight3}

💰 价格：{price}
📦 购买渠道：{channel}

{callToAction}`,
    variables: {
      hook: ['闭眼入', '回购N次', '被种草了', '真香警告'],
      emoji: ['✨', '💕', '🔥', '💯'],
      callToAction: ['有需要的姐妹冲！', '喜欢就点赞收藏吧～', '你们觉得怎么样？']
    }
  },
  
  // AI绘图通用
  aiArt: {
    name: 'AI绘图提示词',
    template: `{subject}，{style}风格，{lighting}光影，
{color}色调，{composition}构图，{quality}`,
    variables: {
      style: ['写实', '插画', '3D渲染', '水彩', '油画', '赛博朋克'],
      lighting: ['自然光', '黄金时刻', '柔光', '戏剧性', '霓虹灯'],
      color: ['暖色调', '冷色调', '高饱和', '莫兰迪', '黑白'],
      composition: ['居中', '三分法', '对称', '黄金比例', '特写'],
      quality: ['8K高清', '精细细节', 'masterpiece', 'best quality']
    }
  }
};

/**
 * Skill 生态推荐列表
 * 用于在 Chat 中推荐相关的外部 Skills
 */
export const RECOMMENDED_SKILLS = [
  {
    name: 'find-skills',
    source: 'vercel-labs/skills',
    description: '帮助搜索和发现 Skills 生态中的各种技能',
    installCmd: 'npx skills add vercel-labs/skills@find-skills',
    url: 'https://skills.sh/vercel-labs/skills/find-skills'
  },
  {
    name: 'scientific-schematics',
    source: 'K-Dense-AI/claude-scientific-skills',
    description: '生成专业的科学示意图',
    installCmd: 'npx skills add https://github.com/K-Dense-AI/claude-scientific-skills',
    url: 'https://agent-skills.md/skills/K-Dense-AI/claude-scientific-skills/scientific-schematics'
  },
  {
    name: 'react-best-practices',
    source: 'vercel-labs/agent-skills',
    description: 'React/Next.js 性能优化和代码规范',
    installCmd: 'npx skills add vercel-labs/agent-skills@vercel-react-best-practices',
    url: 'https://skills.sh/vercel-labs/agent-skills'
  },
  {
    name: 'frontend-dev-guidelines',
    source: 'skillstore/frontend-dev-guidelines',
    description: 'Next.js 15 + React 19 + Tailwind + shadcn/ui 前端最佳实践与代码规范',
    installCmd: '',
    url: 'https://skillstore.io/zh-hans/skills/frontend-dev-guidelines'
  },
  {
    name: 'project-planner',
    source: 'skillstore/project-planner',
    description: '用结构化文档规划软件项目，生成需求文档、系统设计与任务拆解',
    installCmd: '',
    url: 'https://skillstore.io/zh-hans/skills/project-planner'
  },
  {
    name: 'vibe-security',
    source: 'skillstore/vibe-security',
    description: '扫描代码中的安全漏洞（如 SQL 注入、XSS），并给出安全修复建议',
    installCmd: '',
    url: 'https://skillstore.io/zh-hans/skills/vibe-security'
  },
  {
    name: 'jira-safe',
    source: 'skillstore/jira-safe',
    description: '使用 SAFe 分层结构创建 Jira 史诗/故事/子任务，适合大型团队项目管理',
    installCmd: '',
    url: 'https://skillstore.io/zh-hans/skills/jira-safe'
  },
  {
    name: 'chinese-learning-assistant',
    source: 'skillstore/chinese-learning-assistant',
    description: '帮助中高级中文学习者把生硬表达改写成更地道、更自然的中文',
    installCmd: '',
    url: 'https://skillstore.io/zh-hans/skills/chinese-learning-assistant'
  },
  {
    name: 'skill-creator',
    source: 'skillsmp/skill-creator',
    description: '创建和配置 Claude Code 技能的元技能，提供模板与质量门禁清单',
    installCmd: '',
    url: 'https://skillsmp.com/zh/skills/skill-developer'
  },
  {
    name: 'create-pr',
    source: 'skillsmp/create-pr',
    description: '自动化 GitHub PR 流程，包括 git 状态检查、提交、推送与通过 gh CLI 创建 PR',
    installCmd: '',
    url: 'https://skillsmp.com/zh/skills/create-pr'
  }
];

/**
 * Skill 模式绑定了本机文件夹时追加的说明：走本机工作区工具，把技能包写成文件夹。
 */
export const SKILL_PACKAGE_FOLDER_PROMPT = `# 当前为 Skill 制作模式，并已绑定本机文件夹
你的任务是做一个可复用的技能包，写进绑定的文件夹。上面的工作区规则照常生效，以下要求优先：
1. 先读素材：用 list_dir / glob 看文件夹，参考图用 view_image 逐张查看，文档用 read_file。用户点名的本机路径同样先读。不要凭空总结风格。
2. 只问读完素材后仍推不出来、又会改变产出形态的决策，用 ask_user_choice 问，最多 3 个，第一项标「（推荐）」。能推断的直接做。
3. 技能包放在工作区根目录的 <英文短横线名>/ 子文件夹（例如 arcane-style/），不要写进 outputs/。结构：
   - SKILL.md：开头 YAML frontmatter（name、description），正文包含「使用场景 / 如何使用 / 输出内容 / 结果类型」和可执行步骤。
   - references/*.md：较长的风格词库、提示词示例等，SKILL.md 里用相对路径引用。
   - refs/scenes、refs/props、refs/characters 等：需要垫图时用 copy_file 把挑选的参考图复制进来（不移动、不改原图），并在 SKILL.md 里写清每张图的用途。
4. 同名文件夹已存在时，先问用户是覆盖还是新建，不要直接覆盖。
5. 技能正文写画布上的执行步骤（创建节点 → 连参考图 → 写入 prompt → 生成，比例写在节点 ratio），不出现内部实现词。
6. 写完后用 read_file 回读 SKILL.md 核对，最后用简短中文说明：技能包路径、目录结构、风格要点，以及还没验证的部分（例如还没实际出图测试）。`;

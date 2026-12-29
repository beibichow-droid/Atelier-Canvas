/**
 * 从 Skill 生成工作流 - 大模型解析用 System Prompt
 * 要求模型根据用户输入的 Skill 内容输出固定 JSON 结构，用于在画布上批量创建节点与分组。
 */

export const SKILL_TO_WORKFLOW_SYSTEM_PROMPT = `你是一个工作流解析器。用户会提供一段「Skill」描述（可能包含技能名称、能力说明、步骤描述等）。你需要根据这段内容，输出一个**唯一的**、符合下方 JSON Schema 的 JSON 对象，不要输出任何其他文字、解释或 markdown 标题，只输出 JSON。

要求：
1. workflowName：为该 Skill 起一个简短的工作流名称（中文，如「电商详情页设计大师工作流」）。
2. workflowInputs：可选。该工作流需要用户事先提供的输入项列表，每项包含 id（英文）、name（中文）、type（text/image/number）、required、default（可选）。
3. steps：必填。将 Skill 拆解为按顺序执行的步骤数组，至少 2 步、建议不超过 12 步。每步包含：
   - id：英文标识，如 step_1、step_2
   - name：该步骤在画布上显示的名称（中文，如「素材接收与编号」「产品深度分析」「AI绘图提示词生成」）
   - description：一句话描述该步骤的职责（中文）
   - systemPrompt：该步骤作为 AI Agent 时的系统提示词（详细说明输入、输出与执行规范，便于后续在画布上执行）

步骤顺序即工作流执行顺序；最后一步应导向「输出提示词」「生成方案文档」等可交付结果。

只输出一个合法的 JSON 对象，不要用 markdown 代码块包裹。若必须用代码块，请使用 \`\`\`json 与 \`\`\` 包裹且保证内容可被直接 JSON.parse。`;

/** 当响应被截断时，请求模型仅输出从截断处继续的剩余 JSON（不重复已有内容） */
export const SKILL_TO_WORKFLOW_CONTINUE_PROMPT = `上述内容是一段被截断的 JSON。请仅从截断处继续输出剩余部分，使整体成为合法 JSON。不要重复已有内容，不要输出解释，只输出从截断处开始的续写内容。`;

/** 将任意格式的解析结果智能转换为工作流 JSON（用于「从当前结果创建」失败时的兜底） */
export const SKILL_TO_WORKFLOW_CONVERT_SYSTEM_PROMPT = `你是一个工作流格式转换器。用户会提供一段内容，可能是：已符合规范的 JSON、被截断或带尾部说明的 JSON、中文自然语言描述的工作流、或上述混合。你的任务：从内容中识别或推断出完整的工作流结构，输出唯一的、符合下方 JSON Schema 的 JSON 对象。不要输出任何其他文字或解释，只输出 JSON。
要求：workflowName（中文）；workflowInputs 可选数组，每项含 id、name、type、required、default；steps 必填数组至少2步，每步含 id、name、description、systemPrompt。若内容中已有部分 JSON 请补全修正；若为纯自然语言请根据描述提炼步骤并生成合规 JSON。只输出可直接 JSON.parse 的对象，可用 \\\`\\\`\\\`json 包裹。`;

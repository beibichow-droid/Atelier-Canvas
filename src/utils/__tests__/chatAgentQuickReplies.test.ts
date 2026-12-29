import { describe, expect, it } from 'vitest';
import { extractLetterAskChoices } from '../chatAgentQuickReplies';

describe('extractLetterAskChoices', () => {
    it('parses Skill 封面方向 A/B/C markdown into clickable choices', () => {
        const text = `
### 【海报封面视觉策略】

- **A. 温暖绘本封面风 (Healing Picturebook) **
- **核心特征**：延续蜡笔粗毛边。
- **B. 独立生活杂志风 (Minimal Lifestyle Magazine) **
- **核心特征**：引入独立杂志网格排版。
- **C. 复古晚安黑胶封装风 (Retro Bedtime Vinyl Jacket) **
- **核心特征**：增加复古哑光纸质颗粒。

请主人告诉我您最喜欢哪一个方向 (A / B / C)，我将立即为您执行生成！
`;
        const parsed = extractLetterAskChoices(text);
        expect(parsed).not.toBeNull();
        expect(parsed?.choices.map((item) => item.id)).toEqual(['A', 'B', 'C']);
        expect(parsed?.question).toContain('请主人告诉我您最喜欢哪一个方向');
        expect(parsed?.choices[0]?.label).toContain('温暖绘本封面风');
    });
});

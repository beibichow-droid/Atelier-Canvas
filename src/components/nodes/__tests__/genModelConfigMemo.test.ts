import { expect, it } from 'vitest';
import { areGenImageVideoNodeInlinePropsEqual as equal, type GenImageVideoNodeInlineMemoProps } from '../genImageVideoNodeInlineMemo';
const props: GenImageVideoNodeInlineMemoProps = {
    node: { id: 'n', type: 'gen-image', x: 0, y: 0, width: 100, height: 100, settings: {} },
    isDark: true, connections: [], nodes: [], apiConfigs: [],
};
it('model catalog changes penetrate generation memo without document edits', () => {
    expect(equal(props, { ...props, apiConfigs: [] })).toBe(false);
    expect(equal(props, { ...props })).toBe(true);
});

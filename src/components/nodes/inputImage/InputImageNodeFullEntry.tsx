import type { InputImageNodeProps } from '../InputImageNode';
import InputImageNode from '../InputImageNode';

/** 完整图片输入节点：独立 lazy chunk，避免与轻壳同包解析 11000+ 行 */
export function InputImageNodeFullEntry(props: InputImageNodeProps) {
    return <InputImageNode {...props} />;
}

export default InputImageNodeFullEntry;

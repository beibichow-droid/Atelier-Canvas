import { reuseIdSet } from '../app/canvasNodes/canvasVisibilityHysteresis';

export type VisibleNodesIdentityCache<Q> = {
    visibleNodeIds: Set<string>;
    nodeQualityMap: Map<string, Q>;
    signature: string;
};

/** 可见集签名：成员 + 档位。载荷变化不得进入签名，否则进度补丁会打穿 Layer 身份。 */
export function visibleNodesQualitySignature<Q>(quality: ReadonlyMap<string, Q>): string {
    let signature = '';
    quality.forEach((value, id) => {
        signature += id + String(value);
    });
    return signature;
}

/**
 * 裁剪结果的引用身份：成员不变则复用 Set，档位签名不变则复用 Map。
 * 不拷贝节点，也不另建文档 store。
 */
export function retainVisibleNodesIdentity<Q>(
    previous: VisibleNodesIdentityCache<Q> | null | undefined,
    nextIds: Set<string>,
    nextQuality: Map<string, Q>,
    signature: string,
): VisibleNodesIdentityCache<Q> {
    return {
        visibleNodeIds: reuseIdSet(previous?.visibleNodeIds, nextIds),
        nodeQualityMap: previous && previous.signature === signature ? previous.nodeQualityMap : nextQuality,
        signature,
    };
}

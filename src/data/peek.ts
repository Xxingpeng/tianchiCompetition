export interface PeekTarget {
  y: number;
}

export interface PeekRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const MIN_VISIBLE = 28;
const HEAD_RATIO = 0.36;

/** 待机时统一向下沉到视口底边、只露头部；无论玩偶停在哪一侧，动作都和底部一致。 */
export function peekFor(
  rect: PeekRect,
  viewport: { width: number; height: number },
): PeekTarget | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  const visible = Math.max(MIN_VISIBLE, Math.round(rect.height * HEAD_RATIO));
  const y = Math.round(viewport.height - rect.top - visible);
  return y > 0 ? { y } : null;
}

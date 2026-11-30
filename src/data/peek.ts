export interface PeekTarget {
  x: number;
  y: number;
  /** 侧边缩回时用 inset() 裁掉身体，只留头顶一条从屏幕侧边探出 */
  clip?: string;
}

export interface PeekRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const MIN_VISIBLE = 28;
const PEEK_RATIO = 0.36;
const SIDE_VISIBLE_RATIO = 0.7;
const SIDE_CLIP = `inset(0 0 ${Math.round((1 - PEEK_RATIO) * 100)}% 0)`;

/**
 * 待机时就近缩回：到哪条边最近就往哪条边缩出去。
 * 上下边留 36%（至少 28px）高度；左右边裁掉身体，
 * 只留头顶那一条按原高度从侧边探出，露出宽度约 70%。
 */
export function peekFor(
  rect: PeekRect,
  viewport: { width: number; height: number },
): PeekTarget | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  const gaps = {
    left: rect.left,
    right: viewport.width - rect.left - rect.width,
    top: rect.top,
    bottom: viewport.height - rect.top - rect.height,
  };
  const sides = Object.keys(gaps) as (keyof typeof gaps)[];
  const side = sides.reduce((best, key) => (gaps[key] < gaps[best] ? key : best));

  if (side === "left" || side === "right") {
    const visible = Math.round(rect.width * SIDE_VISIBLE_RATIO);
    const x =
      side === "left" ? visible - rect.left - rect.width : viewport.width - visible - rect.left;
    if (side === "left" ? x >= 0 : x <= 0) return null;
    return { x, y: 0, clip: SIDE_CLIP };
  }

  const visible = Math.max(MIN_VISIBLE, Math.round(rect.height * PEEK_RATIO));
  const y =
    side === "top" ? visible - rect.top - rect.height : viewport.height - visible - rect.top;
  return side === "top" ? (y < 0 ? { x: 0, y } : null) : y > 0 ? { x: 0, y } : null;
}

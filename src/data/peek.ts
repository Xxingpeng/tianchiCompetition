export interface PeekTarget {
  x: number;
  y: number;
}

export interface PeekRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const MIN_VISIBLE = 28;
const PEEK_RATIO = 0.36;

/**
 * 待机时就近缩回：到哪条边最近就往哪条边缩出去，
 * 只留 36%（至少 28px）在屏内，点击时再还原。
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
    const visible = Math.max(MIN_VISIBLE, Math.round(rect.width * PEEK_RATIO));
    const x =
      side === "left" ? visible - rect.left - rect.width : viewport.width - visible - rect.left;
    return side === "left" ? (x < 0 ? { x, y: 0 } : null) : x > 0 ? { x, y: 0 } : null;
  }

  const visible = Math.max(MIN_VISIBLE, Math.round(rect.height * PEEK_RATIO));
  const y =
    side === "top" ? visible - rect.top - rect.height : viewport.height - visible - rect.top;
  return side === "top" ? (y < 0 ? { x: 0, y } : null) : y > 0 ? { x: 0, y } : null;
}

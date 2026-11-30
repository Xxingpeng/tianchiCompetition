import { describe, expect, it } from "vitest";
import { peekFor } from "../data/peek";

const viewport = { width: 1000, height: 800 };

describe("peekFor", () => {
  it("停在底部时向下缩，只留 36% 高度（至少 28px）", () => {
    expect(peekFor({ top: 630, left: 450, width: 100, height: 150 }, viewport)).toEqual({
      y: 116,
    });
  });

  it("停在上边时同样沉到底边露头，不向上缩", () => {
    expect(peekFor({ top: 20, left: 450, width: 100, height: 150 }, viewport)).toEqual({
      y: 726,
    });
  });

  it("停在左边时同样向下沉，不再向左缩半个身子", () => {
    expect(peekFor({ top: 325, left: 20, width: 100, height: 150 }, viewport)).toEqual({
      y: 421,
    });
  });

  it("停在右边时同样向下沉，不再向右缩半个身子", () => {
    expect(peekFor({ top: 325, left: 880, width: 100, height: 150 }, viewport)).toEqual({
      y: 421,
    });
  });

  it("小玩偶的露头量同样保底 28px", () => {
    expect(peekFor({ top: 380, left: 950, width: 40, height: 40 }, viewport)).toEqual({
      y: 392,
    });
  });

  it("已经贴在底边或尺寸无效时不动", () => {
    expect(peekFor({ top: 780, left: 450, width: 100, height: 150 }, viewport)).toBeNull();
    expect(peekFor({ top: 100, left: 100, width: 0, height: 150 }, viewport)).toBeNull();
  });
});

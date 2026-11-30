import { describe, expect, it } from "vitest";
import { peekFor } from "../data/peek";

const viewport = { width: 1000, height: 800 };

describe("peekFor", () => {
  it("离底边最近时向下缩，只留 36% 高度（至少 28px）", () => {
    expect(peekFor({ top: 630, left: 450, width: 100, height: 150 }, viewport)).toEqual({
      x: 0,
      y: 116,
    });
  });

  it("离上边最近时向上缩出", () => {
    expect(peekFor({ top: 20, left: 450, width: 100, height: 150 }, viewport)).toEqual({
      x: 0,
      y: -116,
    });
  });

  it("离左边最近时向左缩出，裁掉身体只留头顶一条", () => {
    expect(peekFor({ top: 325, left: 20, width: 100, height: 150 }, viewport)).toEqual({
      x: -50,
      y: 0,
      clip: "inset(0 0 64% 0)",
    });
  });

  it("离右边最近时向右缩出，裁掉身体只留头顶一条", () => {
    expect(peekFor({ top: 325, left: 880, width: 100, height: 150 }, viewport)).toEqual({
      x: 50,
      y: 0,
      clip: "inset(0 0 64% 0)",
    });
  });

  it("小玩偶侧边缩回也按 70% 宽度露头", () => {
    expect(peekFor({ top: 380, left: 950, width: 40, height: 40 }, viewport)).toEqual({
      x: 22,
      y: 0,
      clip: "inset(0 0 64% 0)",
    });
  });

  it("已经贴在边上或尺寸无效时不动", () => {
    expect(peekFor({ top: 780, left: 450, width: 100, height: 150 }, viewport)).toBeNull();
    expect(peekFor({ top: 100, left: 100, width: 0, height: 150 }, viewport)).toBeNull();
  });
});

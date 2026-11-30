import { describe, expect, it } from "vitest";
import { MAX_IMAGE_DATA_URL_CHARS, parseAudio, parseImage } from "./media.ts";

const PIXEL = "AAAAAA==";

describe("parseImage", () => {
  it("接受 JPG/PNG/WebP 的 Base64 Data URL", () => {
    expect(parseImage(`data:image/jpeg;base64,${PIXEL}`)).toBe(`data:image/jpeg;base64,${PIXEL}`);
    expect(parseImage(`data:image/png;base64,${PIXEL}`)).toBe(`data:image/png;base64,${PIXEL}`);
    expect(parseImage(`data:image/webp;base64,${PIXEL}`)).toBe(`data:image/webp;base64,${PIXEL}`);
  });

  it("拒绝非图片、远程 URL 与过大的内容", () => {
    expect(parseImage(`data:image/svg+xml;base64,${PIXEL}`)).toBeNull();
    expect(parseImage("https://example.test/a.jpg")).toBeNull();
    expect(parseImage(`data:image/jpeg;base64,${"A".repeat(MAX_IMAGE_DATA_URL_CHARS)}`)).toBeNull();
    expect(parseImage(`data:image/jpeg,${PIXEL}`)).toBeNull();
  });
});

describe("parseAudio", () => {
  it("接受录音格式并剥掉 codecs 参数", () => {
    expect(parseAudio(`data:audio/webm;codecs=opus;base64,${PIXEL}`)).toBe(
      `data:audio/webm;base64,${PIXEL}`,
    );
    expect(parseAudio(`data:audio/mp4;base64,${PIXEL}`)).toBe(`data:audio/mp4;base64,${PIXEL}`);
    expect(parseAudio(`data:audio/wav;base64,${PIXEL}`)).toBe(`data:audio/wav;base64,${PIXEL}`);
  });

  it("拒绝图片、视频与空音频", () => {
    expect(parseAudio(`data:image/jpeg;base64,${PIXEL}`)).toBeNull();
    expect(parseAudio(`data:video/webm;base64,${PIXEL}`)).toBeNull();
    expect(parseAudio("")).toBeNull();
  });
});

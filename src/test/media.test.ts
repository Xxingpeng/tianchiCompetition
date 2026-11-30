import { afterEach, describe, expect, it, vi } from "vitest";
import { askAssistant, AssistantError, transcribeAudio } from "../data/assistant";
import {
  formatRecordingTime,
  MAX_IMAGE_FILE_BYTES,
  preferredAudioMime,
  validateImageFile,
} from "../data/media";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("validateImageFile", () => {
  it("只接受 JPG/PNG/WebP 且限制 12 MB", () => {
    expect(validateImageFile({ type: "image/jpeg", size: 1024 })).toBeNull();
    expect(validateImageFile({ type: "image/png", size: 1024 })).toBeNull();
    expect(validateImageFile({ type: "image/webp", size: 1024 })).toBeNull();
    expect(validateImageFile({ type: "image/gif", size: 1024 })).toContain("JPG");
    expect(validateImageFile({ type: "image/jpeg", size: 0 })).toContain("没有内容");
    expect(validateImageFile({ type: "image/jpeg", size: MAX_IMAGE_FILE_BYTES + 1 })).toContain(
      "12 MB",
    );
  });
});

describe("录制备用工具", () => {
  it("录音计时按分:秒展示", () => {
    expect(formatRecordingTime(0)).toBe("0:00");
    expect(formatRecordingTime(65_000)).toBe("1:05");
  });

  it("没有 MediaRecorder 时不声称支持录音", () => {
    expect(preferredAudioMime()).toBe("");
  });
});

describe("transcribeAudio", () => {
  it("把录音转成基础 MIME 的 Data URL 发给 /transcribe，并取回文字", async () => {
    let sentBody = "";
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      expect(url).toBe("/functions/v1/app/transcribe");
      if (typeof init?.body !== "string") throw new Error("expected JSON string body");
      sentBody = init.body;
      return Promise.resolve(
        new Response(JSON.stringify({ ok: true, text: "左心室为什么更厚" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    const text = await transcribeAudio(new Blob(["hello"], { type: "audio/webm;codecs=opus" }));
    expect(text).toBe("左心室为什么更厚");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(sentBody) as { audio?: string };
    expect(body.audio?.startsWith("data:audio/webm;base64,")).toBe(true);
  });

  it("把服务端中文提示原样交给用户", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ ok: false, message: "没有听清，请靠近麦克风再说一次。" }), {
            status: 422,
            headers: { "content-type": "application/json" },
          }),
        ),
      ),
    );
    await expect(transcribeAudio(new Blob(["x"], { type: "audio/webm" }))).rejects.toEqual(
      new AssistantError("没有听清，请靠近麦克风再说一次。"),
    );
  });
});

describe("askAssistant 图片请求", () => {
  it("把压缩后的图片随本轮问题一起发送，并在答题结束前不丢图", async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('event: meta\ndata: {"mode":"vision","sources":[]}\n\n'));
        controller.enqueue(encoder.encode('event: delta\ndata: {"text":"这是心脏示意图。"}\n\n'));
        controller.enqueue(encoder.encode('event: done\ndata: {"degraded":false}\n\n'));
        controller.close();
      },
    });
    let sentBody = "";
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      expect(url).toBe("/functions/v1/app/chat");
      if (typeof init?.body !== "string") throw new Error("expected JSON string body");
      sentBody = init.body;
      return Promise.resolve(new Response(stream, { status: 200 }));
    });
    vi.stubGlobal("fetch", fetchMock);
    const answer = await askAssistant({
      text: "这是什么结构？",
      conversationId: "00000000-0000-4000-8000-000000000000",
      image: { dataUrl: "data:image/jpeg;base64,AAAA" },
      history: [],
    });
    expect(answer.text).toBe("这是心脏示意图。");
    expect(JSON.parse(sentBody)).toMatchObject({
      image: "data:image/jpeg;base64,AAAA",
    });
  });
});

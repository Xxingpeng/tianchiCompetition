import { describe, expect, it } from "vitest";
import {
  asrConfig,
  buildChatMessages,
  buildVisionMessages,
  dashScopeConfig,
  DEFAULT_ASR_MODEL,
  DEFAULT_DASHSCOPE_BASE_URL,
  DEFAULT_DASHSCOPE_MODEL,
  DEFAULT_VISION_MODEL,
  parseDashScopeFrame,
  visionConfig,
} from "./llm.ts";

function env(values: Record<string, string | undefined>) {
  return (name: string) => values[name];
}

describe("dashScopeConfig", () => {
  it("没有密钥时返回 null，交给知识库降级", () => {
    expect(dashScopeConfig(env({}))).toBeNull();
    expect(dashScopeConfig(env({ DASHSCOPE_API_KEY: "   " }))).toBeNull();
  });

  it("默认使用公开兼容端点与 qwen4-max", () => {
    const config = dashScopeConfig(env({ DASHSCOPE_API_KEY: "sk-test" }));
    expect(config).toEqual({
      apiKey: "sk-test",
      model: DEFAULT_DASHSCOPE_MODEL,
      baseUrl: DEFAULT_DASHSCOPE_BASE_URL,
    });
  });

  it("忽略自定义端点，始终使用公开兼容端点", () => {
    const config = dashScopeConfig(
      env({
        DASHSCOPE_API_KEY: "sk-test",
        DASHSCOPE_BASE_URL: "https://example.com/compatible-mode/v1///",
        DASHSCOPE_MODEL: " custom-model ",
      }),
    );
    expect(config?.baseUrl).toBe(DEFAULT_DASHSCOPE_BASE_URL);
    expect(config?.model).toBe("custom-model");
  });

  it("拒绝换行注入与异常模型名", () => {
    expect(dashScopeConfig(env({ DASHSCOPE_API_KEY: "sk-a\nb" }))).toBeNull();
    expect(
      dashScopeConfig(env({ DASHSCOPE_API_KEY: "sk-test", DASHSCOPE_MODEL: "x".repeat(101) })),
    ).toBeNull();
    expect(
      dashScopeConfig(env({ DASHSCOPE_API_KEY: "sk-test", DASHSCOPE_MODEL: "m\nx" })),
    ).toBeNull();
  });

  it("清洗整行粘贴、包裹引号与 Bearer 前缀", () => {
    expect(dashScopeConfig(env({ DASHSCOPE_API_KEY: "DASHSCOPE_API_KEY=sk-test" }))?.apiKey).toBe(
      "sk-test",
    );
    expect(dashScopeConfig(env({ DASHSCOPE_API_KEY: ' "sk-test" ' }))?.apiKey).toBe("sk-test");
    expect(dashScopeConfig(env({ DASHSCOPE_API_KEY: "Bearer sk-test" }))?.apiKey).toBe("sk-test");
    expect(
      dashScopeConfig(env({ DASHSCOPE_API_KEY: "export DASHSCOPE_API_KEY=sk-test" }))?.apiKey,
    ).toBe("sk-test");
    expect(dashScopeConfig(env({ DASHSCOPE_API_KEY: "DASHSCOPE_API_KEY=" }))).toBeNull();
    expect(
      dashScopeConfig(
        env({
          DASHSCOPE_API_KEY: "DASHSCOPE_API_KEY=sk-a\nDASHSCOPE_BASE_URL=https://example.com",
        }),
      ),
    ).toBeNull();
  });
});

describe("buildChatMessages", () => {
  it("系统提示在前、历史居中、本轮资料问题在最后", () => {
    const messages = buildChatMessages(
      "系统",
      [
        { role: "user", text: "左心室在哪" },
        { role: "assistant", text: " " },
        { role: "assistant", text: "在左心房下方。" },
      ],
      "[资料 1] 左心室",
    );
    expect(messages).toEqual([
      { role: "system", content: "系统" },
      { role: "user", content: "左心室在哪" },
      { role: "assistant", content: "在左心房下方。" },
      { role: "user", content: "[资料 1] 左心室" },
    ]);
  });
});

describe("媒体模型配置", () => {
  it("视觉与 ASR 使用独立模型变量，默认 qwen3-vl-plus / qwen3-asr-flash", () => {
    const values = { DASHSCOPE_API_KEY: "sk-test" };
    expect(visionConfig(env(values))?.model).toBe(DEFAULT_VISION_MODEL);
    expect(asrConfig(env(values))?.model).toBe(DEFAULT_ASR_MODEL);
    expect(visionConfig(env({ ...values, DASHSCOPE_VISION_MODEL: " qwen3-vl-max " }))?.model).toBe(
      "qwen3-vl-max",
    );
    expect(asrConfig(env({ ...values, DASHSCOPE_ASR_MODEL: "qwen3-asr-custom" }))?.model).toBe(
      "qwen3-asr-custom",
    );
  });

  it("没有密钥或模型名异常时返回 null", () => {
    expect(visionConfig(env({}))).toBeNull();
    expect(
      visionConfig(env({ DASHSCOPE_API_KEY: "sk-test", DASHSCOPE_VISION_MODEL: "m\nx" })),
    ).toBeNull();
    expect(
      asrConfig(env({ DASHSCOPE_API_KEY: "sk-test", DASHSCOPE_ASR_MODEL: "x".repeat(101) })),
    ).toBeNull();
  });
});

describe("buildVisionMessages", () => {
  it("系统提示在前，历史只保留文本，图片只跟随当前问题", () => {
    const messages = buildVisionMessages(
      "系统",
      [
        { role: "user", text: "上一问" },
        { role: "assistant", text: "上一答" },
      ],
      "这是什么结构？",
      "data:image/jpeg;base64,AAAA",
    );
    expect(messages).toEqual([
      { role: "system", content: "系统" },
      { role: "user", content: "上一问" },
      { role: "assistant", content: "上一答" },
      {
        role: "user",
        content: [
          { type: "text", text: "这是什么结构？" },
          { type: "image_url", image_url: { url: "data:image/jpeg;base64,AAAA" } },
        ],
      },
    ]);
  });
});

describe("parseDashScopeFrame", () => {
  it("取出流式内容并识别结束帧", () => {
    const chunk = JSON.stringify({
      choices: [{ delta: { content: "左心室" }, finish_reason: null }],
    });
    expect(parseDashScopeFrame(chunk)).toEqual({ text: "左心室" });
    expect(parseDashScopeFrame("[DONE]")).toEqual({ done: true });
    expect(
      parseDashScopeFrame(JSON.stringify({ choices: [{ delta: { role: "assistant" } }] })),
    ).toEqual({});
  });

  it("识别错误帧与坏 JSON，不把原文透传给用户", () => {
    expect(parseDashScopeFrame(JSON.stringify({ error: { message: "upstream detail" } }))).toEqual({
      failed: true,
    });
    expect(parseDashScopeFrame("{not json")).toEqual({ invalid: true });
  });
});

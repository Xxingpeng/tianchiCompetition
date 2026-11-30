import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssistantPanel } from "../components/AssistantPanel";

vi.mock("../data/media", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../data/media")>();
  return {
    ...actual,
    prepareImage: vi.fn((file: File) =>
      Promise.resolve({
        dataUrl: "data:image/jpeg;base64,AAAA",
        name: file.name,
      }),
    ),
  };
});

function sseResponse(frames: string): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(frames));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

const visionFrames = [
  'event: meta\ndata: {"mode":"vision","sources":[]}\n\n',
  'event: delta\ndata: {"text":"这是四腔心示意图。"}\n\n',
  'event: done\ndata: {"degraded":false}\n\n',
].join("");

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("AssistantPanel 图片与语音", () => {
  it("选图后必须勾选教学用途才能发送，并把图片随问题发出", async () => {
    const sentBodies: { text?: string; image?: string }[] = [];
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      expect(url).toBe("/functions/v1/app/chat");
      if (typeof init?.body === "string")
        sentBodies.push(JSON.parse(init.body) as { text?: string; image?: string });
      return Promise.resolve(sseResponse(visionFrames));
    });
    vi.stubGlobal("fetch", fetchMock);

    const user = userEvent.setup();
    render(<AssistantPanel focus={null} />);
    await user.click(screen.getByRole("button", { name: "问问小心" }));

    const file = new File([new Uint8Array([1, 2, 3])], "heart.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("选择教学图片"), { target: { files: [file] } });
    expect(await screen.findByText("heart.png")).toBeInTheDocument();

    const send = screen.getByRole("button", { name: "发送" });
    expect(send).toBeDisabled();

    await user.type(screen.getByRole("textbox"), "这是什么结构？");
    expect(send).toBeDisabled();

    await user.click(screen.getByRole("checkbox", { name: "仅限教学示意图，不含病人信息" }));
    expect(send).toBeEnabled();
    await user.click(send);

    expect(await screen.findByText("这是四腔心示意图。")).toBeInTheDocument();
    expect(screen.getByText("教学图识别")).toBeInTheDocument();
    expect(sentBodies[0]).toMatchObject({
      text: "这是什么结构？",
      image: "data:image/jpeg;base64,AAAA",
    });
  }, 10000);

  it("只有图片没有文字时使用固定的识图问题", async () => {
    const sentBodies: { text?: string }[] = [];
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      expect(url).toBe("/functions/v1/app/chat");
      if (typeof init?.body === "string")
        sentBodies.push(JSON.parse(init.body) as { text?: string });
      return Promise.resolve(sseResponse(visionFrames));
    });
    vi.stubGlobal("fetch", fetchMock);

    const user = userEvent.setup();
    render(<AssistantPanel focus={null} />);
    await user.click(screen.getByRole("button", { name: "问问小心" }));

    const file = new File([new Uint8Array([1])], "atlas.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("选择教学图片"), { target: { files: [file] } });
    await screen.findByText("atlas.jpg");
    await user.click(screen.getByRole("checkbox", { name: "仅限教学示意图，不含病人信息" }));
    await user.click(screen.getByRole("button", { name: "发送" }));

    expect(await screen.findByText("这是四腔心示意图。")).toBeInTheDocument();
    expect(sentBodies[0]?.text).toBe("请识别这张教学图里的解剖结构，并说明它们的位置关系。");
  }, 10000);

  it("粘贴剪贴板图片会挂进附件条，并仍需勾选教学用途", async () => {
    const user = userEvent.setup();
    render(<AssistantPanel focus={null} />);
    await user.click(screen.getByRole("button", { name: "问问小心" }));

    const file = new File([new Uint8Array([1])], "clip.png", { type: "image/png" });
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(paste, "clipboardData", {
      value: { items: [{ kind: "file", type: "image/png", getAsFile: () => file }] },
    });
    fireEvent(screen.getByRole("textbox"), paste);

    expect(await screen.findByText("clip.png")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "发送" })).toBeDisabled();

    await user.click(screen.getByRole("checkbox", { name: "仅限教学示意图，不含病人信息" }));
    expect(screen.getByRole("button", { name: "发送" })).toBeEnabled();
  }, 10000);

  it("没有 MediaRecorder 时不显示语音按钮，但保留图片入口", async () => {
    const user = userEvent.setup();
    render(<AssistantPanel focus={null} />);
    await user.click(screen.getByRole("button", { name: "问问小心" }));

    expect(screen.queryByRole("button", { name: "语音输入" })).toBeNull();
    expect(screen.getByRole("button", { name: "添加教学图片" })).toBeInTheDocument();
  });
});

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { CirculationDemo } from "../components/CirculationDemo";
import { QuizModal } from "../components/QuizModal";
import { MASCOT_QUIZ_BANK, pickQuizQuestions } from "../data/circulationLoop";
import * as webgl from "../data/webgl";
import { shippedCatalog } from "./fixtures";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("CirculationDemo", () => {
  it("无 WebGL 时自动由 2D SVG 双循环图接管并隐藏切口滑杆，可暂停重播与 Esc 关闭", async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<CirculationDemo onClose={onClose} />);

    expect(screen.getByRole("heading", { name: "心脏怎样把血泵向全身" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: /关闭演示/ })).toHaveFocus());
    expect(screen.getByText(/当前浏览器不支持 WebGL/)).toBeInTheDocument();
    expect(
      screen.getByRole("group", { name: "人体肺循环与体循环 2D 拓扑交互图" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("slider", { name: /切口深度/ })).not.toBeInTheDocument();

    expect(screen.queryByText(/心动周期 1 \/ 5/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "暂停" }));
    expect(screen.getByRole("button", { name: "播放" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "播放" }));
    expect(screen.getByRole("button", { name: "暂停" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "重播" }));
    expect(screen.getByRole("button", { name: /充盈/ })).toHaveAttribute("aria-current", "step");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  }, 20_000);

  it("心动周期解说点击后出现，点哪期停在哪期，下一步与瓣膜状态同步", async () => {
    const user = userEvent.setup();
    render(<CirculationDemo onClose={() => undefined} />);

    expect(screen.queryByText(/心动周期 1 \/ 5/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "左心" }));
    await user.click(screen.getByRole("button", { name: /充盈/ }));
    expect(screen.getByText(/含氧较高的血流入左心室/)).toBeInTheDocument();
    expect(screen.queryByText(/静脉血从心房流入心室/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "播放" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /瓣膜关闭/ }));
    expect(screen.getByText(/心动周期 3 \/ 5/)).toBeInTheDocument();
    expect(screen.getByText("房室瓣 关闭")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /射血/ }));
    expect(screen.getByRole("heading", { name: /左心射血 · 主动脉瓣开放/ })).toBeInTheDocument();
    expect(screen.getByText("半月瓣 开放")).toBeInTheDocument();
    expect(screen.getByText("房室瓣 关闭")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /下一步/ }));
    expect(screen.getByText(/心动周期 5 \/ 5/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /等容舒张 · 主动脉瓣关闭/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "播放" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /下一步/ }));
    expect(screen.getByText(/心动周期 1 \/ 5/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "关闭心动周期解说" }));
    expect(screen.queryByText(/心动周期 1 \/ 5/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /充盈/ }));
    expect(screen.getByText(/心动周期 1 \/ 5/)).toBeInTheDocument();
  });

  it("有 WebGL 时闭合入场：打开左右心直接剖开并切到对应泵血视角，手术刀可拿起放下", async () => {
    vi.spyOn(webgl, "hasWebGL").mockReturnValueOnce(true).mockReturnValue(false);
    const user = userEvent.setup();
    render(<CirculationDemo onClose={() => undefined} />);

    const knife = screen.getByRole<HTMLInputElement>("slider", { name: /切口深度/ });
    expect(knife.value).toBe("0");
    expect(screen.getByText("合上", { selector: ".hc-knife-value" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "合上心脏" })).not.toBeInTheDocument();

    const toolbarToggle = screen.getByRole("button", { name: /示教控制/ });
    expect(toolbarToggle).toHaveAttribute("aria-expanded", "true");

    await user.click(screen.getByRole("button", { name: "打开左心" }));
    expect(screen.getByRole("button", { name: "左心" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("86%")).toBeInTheDocument();

    const scalpel = screen.getByRole("button", { name: /手术刀/ });
    expect(scalpel).toHaveAttribute("aria-pressed", "false");
    await user.click(scalpel);
    expect(scalpel).toHaveAttribute("aria-pressed", "true");
    await user.click(scalpel);
    expect(scalpel).toHaveAttribute("aria-pressed", "false");

    await user.click(screen.getByRole("button", { name: "打开右心" }));
    expect(screen.getByRole("button", { name: "右心" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.change(knife, { target: { value: "70" } });
    expect(screen.getByText("70%")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "合上心脏" }));
    expect(screen.getByText("合上", { selector: ".hc-knife-value" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "合上心脏" })).not.toBeInTheDocument();

    await user.click(toolbarToggle);
    expect(toolbarToggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("slider", { name: /切口深度/ })).not.toBeInTheDocument();
    await user.click(toolbarToggle);
    expect(toolbarToggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("slider", { name: /切口深度/ })).toBeInTheDocument();
  });

  it("WebGL 上下文初始化抛错时不整页黑屏，自动切到 2D 双循环交互图", async () => {
    vi.spyOn(webgl, "hasWebGL").mockReturnValue(true);
    const consoleErr = vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<CirculationDemo onClose={() => undefined} />);

    // jsdom 中 WebGLRenderer 构造抛错后，HeartScene 通过 try/catch 回调自动切回全屏 2D 兜底图并隐藏切口滑杆
    expect(await screen.findByText(/当前浏览器不支持 WebGL/)).toBeInTheDocument();
    expect(
      screen.getByRole("group", { name: "人体肺循环与体循环 2D 拓扑交互图" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("slider", { name: /切口深度/ })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "心脏怎样把血泵向全身" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /关闭演示/ })).toBeInTheDocument();
    consoleErr.mockRestore();
  });

  it("双循环路径追踪可逐站前进，站名与阶段同步，不再出现课堂提问入口", async () => {
    const user = userEvent.setup();
    render(<CirculationDemo onClose={() => undefined} />);

    await user.click(screen.getByRole("tab", { name: /双循环路径追踪/ }));
    expect(screen.getByText(/红细胞第 1 \/ 12 站/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /课堂提问模式/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /下一站/ }));
    expect(screen.getByText(/红细胞第 2 \/ 12 站/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "关闭红细胞站点解说" }));
    expect(screen.queryByText(/红细胞第 2 \/ 12 站/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /肺内换气/ }));
    expect(screen.getByText(/红细胞第 6 \/ 12 站/)).toBeInTheDocument();
  });

  it("二尖瓣关闭不全实验猜想可验证反流动画", async () => {
    const user = userEvent.setup();
    render(<CirculationDemo onClose={() => undefined} />);

    await user.click(screen.getByRole("button", { name: /模拟二尖瓣关闭不全/ }));
    await user.click(screen.getByRole("button", { name: "倒流回左心房" }));
    expect(screen.getByText(/猜想正确！/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "开启反流动画验证" }));
    expect(screen.getByRole("button", { name: /正在模拟二尖瓣关闭不全/ })).toBeInTheDocument();
  });

  it("跟着氧气去探险：氧气角色沿闭环前进，可暂停、重开并调速", async () => {
    const user = userEvent.setup();
    render(<CirculationDemo onClose={() => undefined} initialTab="oxygen" />);

    expect(screen.getByRole("tab", { name: /跟着氧气去探险/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const panel = screen.getByRole("region", { name: "跟着氧气去探险互动面板" });
    expect(panel).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /氧气分子角色/ })).toBeInTheDocument();
    expect(within(panel).getByText(/从全身组织出发/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /暂停探险/ }));
    expect(screen.getByRole("button", { name: /继续探险/ })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /重新出发/ }));
    expect(screen.getByRole("button", { name: /暂停探险/ })).toBeInTheDocument();

    fireEvent.change(screen.getByRole("slider", { name: "氧气探险速度" }), {
      target: { value: "2" },
    });
    expect(screen.getByText("2×")).toBeInTheDocument();
  });

  it("反流猜想弹窗是真正的模态层：焦点进入弹窗，Esc 只关闭弹窗而不退出演示", async () => {
    const user = userEvent.setup();
    render(<CirculationDemo onClose={() => undefined} />);

    await user.click(screen.getByRole("button", { name: /模拟二尖瓣关闭不全/ }));
    const dialog = screen.getByRole("dialog", { name: "二尖瓣关闭不全实验猜想" });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    expect(document.body.style.overflow).toBe("hidden");

    await user.keyboard("{Escape}");
    expect(
      screen.queryByRole("dialog", { name: "二尖瓣关闭不全实验猜想" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "心脏怎样把血泵向全身" })).toBeInTheDocument();
  });

  it("系统偏好减动效时默认停在暂停状态", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }));
    render(<CirculationDemo onClose={() => undefined} />);
    expect(screen.getByRole("button", { name: "播放" })).toBeInTheDocument();
  });
});

describe("小心科学闯关弹窗", () => {
  it("支持答题反馈与去血液循环验证联动", async () => {
    const onClose = vi.fn();
    const onLaunch = vi.fn();
    const user = userEvent.setup();
    render(
      <QuizModal
        onClose={onClose}
        onLaunchCirculation={onLaunch}
        initialQuestions={MASCOT_QUIZ_BANK.slice(0, 3)}
      />,
    );

    await user.click(screen.getByRole("button", { name: /离心为动，回心为静/ }));
    expect(screen.getByText(/回答正确！/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /去血液循环演示亲眼验证/ }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onLaunch).toHaveBeenCalledWith("rbc");
  });

  it("打开后焦点进入弹窗、背景 inert、body 锁滚动，关闭时归还焦点", async () => {
    const trigger = document.createElement("button");
    trigger.textContent = "背景触发器";
    document.body.appendChild(trigger);
    trigger.focus();
    const onClose = vi.fn();
    const user = userEvent.setup();
    const { unmount } = render(
      <QuizModal
        onClose={onClose}
        onLaunchCirculation={vi.fn()}
        initialQuestions={MASCOT_QUIZ_BANK.slice(0, 3)}
      />,
    );

    const dialog = screen.getByRole("dialog");
    await waitFor(() => expect(screen.getByRole("button", { name: "关闭科学闯关" })).toHaveFocus());
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.body.style.overflow).toBe("hidden");
    expect(trigger.closest("[inert]")).not.toBeNull();

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);

    unmount();
    expect(trigger.closest("[inert]")).toBeNull();
    expect(document.body.style.overflow).toBe("");
    expect(trigger).toHaveFocus();
    trigger.remove();
  });

  it("每题都能跳转到站内出处，或带上下文转去问小心", async () => {
    const onOpenSource = vi.fn();
    const onAskAssistant = vi.fn();
    const user = userEvent.setup();
    render(
      <QuizModal
        onClose={vi.fn()}
        onLaunchCirculation={vi.fn()}
        onOpenSource={onOpenSource}
        onAskAssistant={onAskAssistant}
        initialQuestions={[MASCOT_QUIZ_BANK[2]!]}
      />,
    );

    await user.click(screen.getByRole("button", { name: /去左心室展签/ }));
    expect(onOpenSource).toHaveBeenCalledWith({
      kind: "structure",
      id: "lv",
      label: "去左心室展签",
    });

    await user.click(screen.getByRole("button", { name: /问小心：这题为什么/ }));
    expect(onAskAssistant).toHaveBeenCalledWith("为什么左心室壁比右心室厚？用一句话回答。");
  });

  it("随机抽题避开上一轮组合并保证不重复", () => {
    const avoid = MASCOT_QUIZ_BANK.slice(0, 3).map((question) => question.id);
    const picked = pickQuizQuestions(MASCOT_QUIZ_BANK, 3, () => 0.42, avoid);
    expect(picked).toHaveLength(3);
    expect(new Set(picked.map((question) => question.id)).size).toBe(3);
    for (const question of picked) expect(avoid).not.toContain(question.id);

    const all = pickQuizQuestions(MASCOT_QUIZ_BANK, MASCOT_QUIZ_BANK.length + 5, () => 0.5);
    expect(all).toHaveLength(MASCOT_QUIZ_BANK.length);
  });
});

describe("App 的血液循环入口", () => {
  it("底部主按钮打开全屏演示，关闭后回到页面", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(shippedCatalog), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: /结构索引/ });

    await user.click(screen.getByRole("button", { name: /看血液循环/ }));
    expect(screen.getByRole("dialog", { name: "心脏怎样把血泵向全身" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /关闭演示/ }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /结构索引/ })).toBeInTheDocument();
  }, 20_000);
});

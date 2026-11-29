import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { CirculationDemo } from "../components/CirculationDemo";
import { QuizModal } from "../components/QuizModal";
import * as webgl from "../data/webgl";
import { shippedCatalog } from "./fixtures";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("CirculationDemo", () => {
  it("无 WebGL 时自动由 2D SVG 双循环图接管并隐藏剖面刀，可暂停重播与 Esc 关闭", async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<CirculationDemo onClose={onClose} />);

    expect(screen.getByRole("heading", { name: "心脏怎样把血泵向全身" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: /关闭演示/ })).toHaveFocus());
    expect(screen.getByText(/当前浏览器不支持 WebGL/)).toBeInTheDocument();
    expect(
      screen.getByRole("group", { name: "人体肺循环与体循环 2D 拓扑交互图" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("slider", { name: /剖面刀/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "暂停" }));
    expect(screen.getByRole("button", { name: "播放" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "播放" }));
    expect(screen.getByRole("button", { name: "暂停" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "重播" }));
    expect(screen.getByText(/心动周期 1 \/ 5 · 充盈/)).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  }, 20_000);

  it("阶段按钮跳到对应文案并同步瓣膜状态，切到左心显示含氧较高血液流入左心室", async () => {
    const user = userEvent.setup();
    render(<CirculationDemo onClose={() => undefined} />);

    await user.click(screen.getByRole("button", { name: "左心" }));
    expect(screen.getByText(/含氧较高的血流入左心室/)).toBeInTheDocument();
    expect(screen.queryByText(/静脉血从心房流入心室/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /瓣膜关闭/ }));
    expect(screen.getByText(/心动周期 3 \/ 5/)).toBeInTheDocument();
    expect(screen.getByText("房室瓣 关闭")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /射血/ }));
    expect(screen.getByRole("heading", { name: /左心射血 · 主动脉瓣开放/ })).toBeInTheDocument();
    expect(screen.getByText("半月瓣 开放")).toBeInTheDocument();
    expect(screen.getByText("房室瓣 关闭")).toBeInTheDocument();
  });

  it("有 WebGL 时剖面刀与视角切换会更新说明，查看左心时自动打开剖面", async () => {
    vi.spyOn(webgl, "hasWebGL").mockReturnValueOnce(true).mockReturnValue(false);
    const user = userEvent.setup();
    render(<CirculationDemo onClose={() => undefined} />);

    const knife = screen.getByRole("slider", { name: /剖面刀/ });
    fireEvent.change(knife, { target: { value: "70" } });
    expect(screen.getByText("70%")).toBeInTheDocument();
    expect(screen.queryByText(/拖动「剖面刀」/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "合上心脏" }));
    expect(screen.getByText("合上", { selector: ".hc-knife-value" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "左心" }));
    expect(screen.getByRole("button", { name: "左心" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/肺静脉 → 左心房 → 二尖瓣/)).toBeInTheDocument();
    expect(screen.getByText("72%")).toBeInTheDocument();
  });

  it("WebGL 上下文初始化抛错时不整页黑屏，自动切到 2D 双循环交互图", async () => {
    vi.spyOn(webgl, "hasWebGL").mockReturnValue(true);
    const consoleErr = vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<CirculationDemo onClose={() => undefined} />);

    // jsdom 中 WebGLRenderer 构造抛错后，HeartScene 通过 try/catch 回调自动切回全屏 2D 兜底图并隐藏剖面刀
    expect(await screen.findByText(/当前浏览器不支持 WebGL/)).toBeInTheDocument();
    expect(
      screen.getByRole("group", { name: "人体肺循环与体循环 2D 拓扑交互图" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("slider", { name: /剖面刀/ })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "心脏怎样把血泵向全身" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /关闭演示/ })).toBeInTheDocument();
    consoleErr.mockRestore();
  });

  it("双时间尺度切换与课堂提问模式（双循环路径追踪 + 隐藏/揭晓下一站）", async () => {
    const user = userEvent.setup();
    render(<CirculationDemo onClose={() => undefined} />);

    await user.click(screen.getByRole("tab", { name: /双循环路径追踪/ }));
    expect(screen.getByText(/红细胞第 1 \/ 12 站/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /下一站/ }));
    expect(screen.getByText(/红细胞第 2 \/ 12 站/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /课堂提问模式/ }));
    expect(screen.getByText(/下一站名称与节点已隐藏为「？」/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /揭晓答案/ }));
    expect(screen.getByText(/答案揭晓：下一站是/)).toBeInTheDocument();
  });

  it("血管连接辨析完成步骤一纠错与步骤二无色拓扑血氧判读", async () => {
    const user = userEvent.setup();
    render(<CirculationDemo onClose={() => undefined} initialTab="sketch" />);

    expect(
      screen.getByText(/待纠错示意图：「肺泡毛细血管网 → 肺静脉 ⇢ ❌ 右心房」/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /拆下「肺静脉」错误连线/ }));
    await user.click(screen.getByRole("button", { name: "接到 左心房" }));

    expect(screen.getByText(/步骤二 · 无色拓扑血氧判读/)).toBeInTheDocument();
    // 依次将 4 段血管标记为正确的含氧状态
    await user.click(screen.getByRole("button", { name: /肺动脉干/ }));
    await user.click(screen.getByRole("button", { name: /肺动脉干/ })); // deoxy
    await user.click(screen.getByRole("button", { name: /肺静脉（肺 → 左心房）/ })); // oxy
    await user.click(screen.getByRole("button", { name: /升主动脉/ })); // oxy
    await user.click(screen.getByRole("button", { name: /上\/下腔静脉/ }));
    await user.click(screen.getByRole("button", { name: /上\/下腔静脉/ })); // deoxy

    expect(screen.getByText(/全部判断正确（4\/4）/)).toBeInTheDocument();
  });

  it("气体交换与氧运输分流交互与二尖瓣关闭不全实验猜想", async () => {
    const user = userEvent.setup();
    render(<CirculationDemo onClose={() => undefined} />);

    await user.click(screen.getByRole("button", { name: /模拟二尖瓣关闭不全/ }));
    await user.click(screen.getByRole("button", { name: "倒流回左心房" }));
    expect(screen.getByText(/猜想正确！/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "开启反流动画验证" }));
    expect(screen.getByRole("button", { name: /正在模拟二尖瓣关闭不全/ })).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /气体交换与氧运输/ }));
    await user.click(screen.getByRole("button", { name: /把 O₂ 装进毛细血管红细胞/ }));
    await user.click(screen.getByRole("button", { name: "进入小腿肌肉细胞供能" }));
    await user.click(screen.getByRole("button", { name: "留在血管经腔静脉回右心房" }));
    expect(screen.getByText(/完全正确！O₂ 穿过毛细血管壁进入小腿肌肉细胞供能/)).toBeInTheDocument();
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
    render(<QuizModal onClose={onClose} onLaunchCirculation={onLaunch} />);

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
    const { unmount } = render(<QuizModal onClose={onClose} onLaunchCirculation={vi.fn()} />);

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

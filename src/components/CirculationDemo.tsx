import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CHAMBER_CYCLE_MS,
  CHAMBER_PHASES,
  CHAMBER_PHASE_TEXT,
  chamberPhaseCopy,
  type ChamberPhaseId,
} from "../data/chambers";
import {
  RBC_STATIONS,
  REGURGITATION_HYPOTHESIS,
  nextStationIndex,
  type CirculationTab,
} from "../data/circulationLoop";
import {
  DEOXY_BLOOD,
  FOCUS_COPY,
  HEART_ASSET_NOTE,
  HEART_NOTE,
  OXY_BLOOD,
  PLAYBACK_SPEEDS,
  type SceneFocus,
} from "../data/heartScene";
import { hasWebGL } from "../data/webgl";
import { useModalA11y } from "../hooks/useModalA11y";
import { CirculationDiagram2D } from "./CirculationDiagram2D";
import { SceneErrorBoundary } from "./SceneErrorBoundary";

const HeartScene = lazy(() => import("./HeartScene"));

interface Props {
  onClose: () => void;
  initialTab?: CirculationTab;
}

type ValveState = "open" | "closed" | "opening" | "leaking";

const VALVE_WORD: Record<ValveState, string> = {
  open: "开放",
  closed: "关闭",
  opening: "即将开放",
  leaking: "关闭不全（反流）",
};

const VIEWS: readonly SceneFocus[] = ["overview", "left", "right"];

const TABS: readonly { id: CirculationTab; label: string; badge: string }[] = [
  { id: "heartbeat", label: "心动周期演示", badge: "五期搏动" },
  { id: "rbc", label: "双循环路径追踪", badge: "12 站闭环" },
  { id: "sketch", label: "血管连接辨析", badge: "拓扑纠错" },
  { id: "oxygen", label: "气体交换与氧运输", badge: "肺泡与组织" },
];

// 12 个微观站点聚成 4 段人话路线，底部只保留 4 个跳转入口，避免一屏 12 个按钮。
const RBC_LEGS: readonly { label: string; start: number }[] = [
  { label: "回心入肺", start: 0 },
  { label: "肺内换气", start: 5 },
  { label: "回心入体", start: 6 },
  { label: "全身供氧", start: 10 },
];

function prefersReducedMotion(): boolean {
  return Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
}

/** 全屏血液循环演示：双时间尺度解耦 + 2D/3D 实时联动 + 无 WebGL 自动接管 + 教学闯关。 */
export function CirculationDemo({ onClose, initialTab = "heartbeat" }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const webglInitial = useMemo(() => hasWebGL(), []);
  const [webglFailed, setWebglFailed] = useState(false);
  const supported = webglInitial && !webglFailed;

  const [tab, setTab] = useState<CirculationTab>(initialTab);
  const [phaseId, setPhaseId] = useState<ChamberPhaseId>("fill");
  const [playing, setPlaying] = useState(() => !prefersReducedMotion());
  const [speed, setSpeed] = useState<number>(1);
  // 进入演示先把前壁剖开，第一眼就能看到四腔、瓣膜和血流，而不是一颗闭合的心脏外壳。
  const [open, setOpen] = useState(() => (initialTab === "sketch" ? 0.78 : 0.86));
  const [focus, setFocus] = useState<SceneFocus>("overview");
  const [seek, setSeek] = useState({ ms: 0, token: 0 });
  const [restartToken, setRestartToken] = useState(0);

  // 模式 B：红细胞 12 站路线
  const [stationIndex, setStationIndex] = useState(0);
  // 课堂提问模式
  const [classroomMode, setClassroomMode] = useState(false);
  const [revealed, setRevealed] = useState(false);
  // 玩法 1：给同桌改张图
  const [sketchCaseIndex, setSketchCaseIndex] = useState(0);
  const [sketchFixed, setSketchFixed] = useState(false);
  const [inspectParts, setInspectParts] = useState<readonly string[]>([]);
  // 二尖瓣反流实验
  const [regurgitation, setRegurgitation] = useState(false);
  const [regurgPromptOpen, setRegurgPromptOpen] = useState(false);
  const [regurgChoice, setRegurgChoice] = useState<string | null>(null);
  const regurgModalRef = useRef<HTMLDivElement>(null);
  const [copyCollapsed, setCopyCollapsed] = useState(false);
  // 中窄屏下在 2D 主导模式（rbc/sketch/oxygen）默认先突出 2D 互动区，点「去 3D 核对」或开关再展开 3D 对照。
  const [narrow3DOpen, setNarrow3DOpen] = useState(false);

  useModalA11y(regurgModalRef, regurgPromptOpen, () => setRegurgPromptOpen(false));

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const timer = window.setTimeout(() => closeRef.current?.focus(), 0);
    function onKey(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      previous?.focus();
    };
  }, []);

  // 模式 B 自动跟走定时器
  useEffect(() => {
    if (tab !== "rbc" || !playing) return;
    const intervalMs = Math.round(2400 / speed);
    const timer = window.setInterval(() => {
      setStationIndex((prev) => nextStationIndex(prev, 1));
      setRevealed(false);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [tab, playing, speed]);

  const handlePhaseChange = useCallback((next: ChamberPhaseId) => {
    setPhaseId(next);
  }, []);

  function seekTo(index: number): void {
    const target = CHAMBER_PHASES[index];
    if (!target) return;
    setPhaseId(target.id);
    setSeek((current) => ({ ms: target.start * CHAMBER_CYCLE_MS, token: current.token + 1 }));
  }

  function replay(): void {
    setPhaseId("fill");
    setSeek((current) => ({ ms: 0, token: current.token + 1 }));
    setRestartToken((token) => token + 1);
    if (tab === "rbc") {
      setStationIndex(0);
      setRevealed(false);
    }
    setPlaying(true);
  }

  function chooseFocus(next: SceneFocus): void {
    setFocus(next);
    if (next !== "overview") setOpen((current) => Math.max(current, 0.72));
  }

  function toggleCut(): void {
    setOpen((current) => (current > 0.6 ? 0 : 0.86));
  }

  function stepStation(delta: 1 | -1): void {
    setStationIndex((prev) => {
      const next = nextStationIndex(prev, delta);
      const station = RBC_STATIONS[next];
      if (station) {
        setFocus(station.sceneFocus);
        setInspectParts(station.highlightParts);
        if (station.sceneFocus !== "overview") {
          setOpen((current) => Math.max(current, 0.72));
        }
      }
      return next;
    });
    setRevealed(false);
  }

  function selectStation(nextIndex: number): void {
    const station = RBC_STATIONS[nextIndex];
    if (!station) return;
    setStationIndex(nextIndex);
    setRevealed(false);
    setFocus(station.sceneFocus);
    setInspectParts(station.highlightParts);
    if (station.sceneFocus !== "overview") {
      setOpen((current) => Math.max(current, 0.72));
    }
  }

  function handleInspect3D(targetFocus: SceneFocus, parts: readonly string[]): void {
    setFocus(targetFocus);
    setOpen((current) => Math.max(current, 0.78));
    setInspectParts(parts);
    setNarrow3DOpen(true);
  }

  function handleTabSwitch(nextTab: CirculationTab): void {
    setTab(nextTab);
    setRevealed(false);
    setNarrow3DOpen(false);
    if (nextTab === "rbc") {
      const station = RBC_STATIONS[stationIndex];
      if (station) {
        setFocus(station.sceneFocus);
        setInspectParts(station.highlightParts);
      }
    } else if (nextTab === "sketch") {
      setInspectParts([]);
    } else {
      setInspectParts([]);
    }
  }

  function handleToggleRegurgitation(): void {
    if (regurgitation) {
      setRegurgitation(false);
      setRegurgPromptOpen(false);
      return;
    }
    setRegurgChoice(null);
    setRegurgPromptOpen(true);
  }

  const phaseIndex = Math.max(
    0,
    CHAMBER_PHASES.findIndex((item) => item.id === phaseId),
  );
  const phase = chamberPhaseCopy(phaseId, focus);
  const avState: ValveState =
    phaseId === "fill" || phaseId === "atrial"
      ? "open"
      : phaseId === "relax"
        ? "opening"
        : regurgitation && focus !== "right"
          ? "leaking"
          : "closed";
  const semiState: ValveState = phaseId === "eject" ? "open" : "closed";
  const openPercent = Math.round(open * 100);
  const focusCopy = FOCUS_COPY[focus];
  const activeStation = RBC_STATIONS[stationIndex] ?? RBC_STATIONS[0]!;
  const nextStation = RBC_STATIONS[nextStationIndex(stationIndex, 1)] ?? RBC_STATIONS[0]!;
  const activeLeg = RBC_LEGS.reduce(
    (last, leg, idx) => (stationIndex >= leg.start ? idx : last),
    0,
  );
  const isSplitWith2D = supported && tab !== "heartbeat";
  const isGameTab = tab === "sketch" || tab === "oxygen";
  const showToolbar = tab === "heartbeat" || narrow3DOpen;

  return (
    <div
      className={`circulation is-tab-${tab}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="circ-heading"
      aria-describedby={isGameTab ? undefined : "circ-copy"}
    >
      <header className="circ-head">
        <div className="circ-head-top">
          <div className="circ-title-block">
            <p className="eyebrow">双时间尺度 · 肺循环 + 体循环 · 2D/3D 实时联动</p>
            <h2 id="circ-heading">心脏怎样把血泵向全身</h2>
          </div>

          <div className="circ-head-actions">
            {tab === "rbc" && (
              <>
                <button
                  type="button"
                  className={`circ-class-btn${classroomMode ? " is-on" : ""}`}
                  aria-pressed={classroomMode}
                  onClick={() => {
                    setClassroomMode((on) => !on);
                    setRevealed(false);
                  }}
                >
                  🎓 课堂提问模式
                </button>
                {classroomMode && (
                  <button
                    type="button"
                    className="circ-reveal-btn"
                    onClick={() => setRevealed((on) => !on)}
                  >
                    {revealed ? "隐藏答案" : "✨ 揭晓答案"}
                  </button>
                )}
              </>
            )}
            {isSplitWith2D && (
              <button
                type="button"
                className={`circ-3d-toggle${narrow3DOpen ? " is-on" : ""}`}
                aria-pressed={narrow3DOpen}
                onClick={() => setNarrow3DOpen((on) => !on)}
              >
                {narrow3DOpen ? "收起 3D" : "🧊 3D 对照"}
              </button>
            )}
            {supported && (
              <button
                type="button"
                className={`circ-cut-toggle${open > 0.6 ? " is-open" : ""}`}
                aria-pressed={open > 0.6}
                onClick={toggleCut}
              >
                {open > 0.6 ? "合上心脏" : "剖开四腔 · 看血流"}
              </button>
            )}
            <button
              ref={closeRef}
              type="button"
              className="circ-close"
              onClick={() => onCloseRef.current()}
            >
              关闭演示 <span className="circ-esc">Esc</span>
            </button>
          </div>
        </div>

        <nav className="circ-tabs" role="tablist" aria-label="血液循环学习模式">
          {TABS.map((item, tabIndex) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={`circ-tab${tab === item.id ? " is-active" : ""}`}
              onClick={() => handleTabSwitch(item.id)}
            >
              <span className="circ-tab-index">{String(tabIndex + 1).padStart(2, "0")}</span>
              <span>{item.label}</span>
              <small>{item.badge}</small>
            </button>
          ))}
        </nav>
      </header>

      <div
        className={`circ-main${isSplitWith2D ? " has-split-2d" : ""}${narrow3DOpen ? " is-narrow-3d-open" : ""}`}
      >
        <figure className="circ-figure" aria-labelledby="circ-heading">
          {supported ? (
            <SceneErrorBoundary
              onError={() => setWebglFailed(true)}
              fallback={() => (
                <div className="circ-2d-takeover">
                  <p role="status" className="circ-webgl-banner">
                    3D 视图初始化遇到环境限制，已自动切换为 2D
                    双循环交互图，所有学习与互动功能正常可用。
                  </p>
                  <CirculationDiagram2D
                    tab={tab}
                    phaseId={phaseId}
                    focus={focus}
                    stationIndex={stationIndex}
                    onSelectStation={selectStation}
                    classroomMode={classroomMode}
                    revealed={revealed}
                    regurgitation={regurgitation}
                    sketchCaseIndex={sketchCaseIndex}
                    onSketchCaseChange={setSketchCaseIndex}
                    sketchFixed={sketchFixed}
                    onSketchFixed={setSketchFixed}
                    onInspect3D={handleInspect3D}
                  />
                </div>
              )}
            >
              <Suspense
                fallback={
                  <div className="heart-scene">
                    <p role="status" className="heart-scene-status">
                      正在准备 3D 心脏…
                    </p>
                  </div>
                }
              >
                <HeartScene
                  playing={playing}
                  speed={speed}
                  openAmount={open}
                  focus={focus}
                  seekMs={seek.ms}
                  seekToken={seek.token}
                  restartToken={restartToken}
                  onPhaseChange={handlePhaseChange}
                  highlightParts={inspectParts}
                  regurgitation={regurgitation}
                  onWebGLFailed={() => setWebglFailed(true)}
                />
              </Suspense>
            </SceneErrorBoundary>
          ) : (
            <div className="circ-2d-takeover">
              <p role="status" className="circ-webgl-banner">
                当前浏览器不支持 WebGL，3D 视图已自动切换为可独立运行的 2D
                双循环交互图；所有播放、步进与改图闯关均可正常使用。
              </p>
              <CirculationDiagram2D
                tab={tab}
                phaseId={phaseId}
                focus={focus}
                stationIndex={stationIndex}
                onSelectStation={selectStation}
                classroomMode={classroomMode}
                revealed={revealed}
                regurgitation={regurgitation}
                sketchCaseIndex={sketchCaseIndex}
                onSketchCaseChange={setSketchCaseIndex}
                sketchFixed={sketchFixed}
                onSketchFixed={setSketchFixed}
                onInspect3D={handleInspect3D}
              />
            </div>
          )}
          <figcaption className="visually-hidden">
            血液循环交互演示：蓝色表示含氧较低的血，鲜红表示含氧较高的血；包含“心动周期演示”、“双循环路径追踪”、“血管连接辨析”与“气体交换与氧运输”四大模块。
          </figcaption>
          <div className="circ-legend" title="蓝色为教学示意，真实静脉血呈暗红色">
            <span>
              <i style={{ backgroundColor: DEOXY_BLOOD }} />
              含氧较低（示意蓝）
            </span>
            <span>
              <i style={{ backgroundColor: OXY_BLOOD }} />
              含氧较高（鲜红）
            </span>
          </div>
        </figure>

        {/* 有 WebGL 时，除心跳模式显示紧凑 2D 联动小窗外，其余三大模式展开 2D 交互主面板 */}
        {supported && (
          <aside
            className={`circ-2d-dock${isSplitWith2D ? " is-wide" : " is-mini"}`}
            aria-label="2D 双循环交互面板"
          >
            <CirculationDiagram2D
              tab={tab}
              phaseId={phaseId}
              focus={focus}
              stationIndex={stationIndex}
              onSelectStation={selectStation}
              classroomMode={classroomMode}
              revealed={revealed}
              regurgitation={regurgitation}
              sketchCaseIndex={sketchCaseIndex}
              onSketchCaseChange={setSketchCaseIndex}
              sketchFixed={sketchFixed}
              onSketchFixed={setSketchFixed}
              onInspect3D={handleInspect3D}
              compact={!isSplitWith2D}
            />
          </aside>
        )}

        {/* 工具栏：心跳模式常驻；2D 互动模式下仅桌面端或手动展开 3D 对照时显示 */}
        <div className={`hc-toolbar${showToolbar ? "" : " is-desktop-only"}`}>
          <p className="hc-toolbar-title">
            <span>示教控制</span>
            <strong>剖开与视角</strong>
          </p>
          <div className="hc-toolbar-row">
            <span className="hc-toolbar-label">看哪里</span>
            <div className="hc-focus" role="group" aria-label="观察视角">
              {VIEWS.map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={focus === id}
                  onClick={() => chooseFocus(id)}
                >
                  {FOCUS_COPY[id].label}
                </button>
              ))}
            </div>
            {tab === "heartbeat" && (
              <button
                type="button"
                className={`hc-exp-btn${regurgitation ? " is-active" : ""}`}
                aria-pressed={regurgitation}
                onClick={handleToggleRegurgitation}
              >
                {regurgitation ? "✓ 正在模拟二尖瓣关闭不全" : "🧪 模拟二尖瓣关闭不全"}
              </button>
            )}
          </div>

          {supported && (
            <label className="hc-knife">
              <span className="hc-toolbar-label">切口深度</span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={openPercent}
                onChange={(event) => setOpen(Number(event.target.value) / 100)}
                aria-label="切口深度：从心脏前壁向后剖开"
                aria-valuetext={openPercent === 0 ? "合上" : `已切开 ${openPercent}%`}
              />
              <span className="hc-knife-value">
                {openPercent === 0 ? "合上" : `${openPercent}%`}
              </span>
            </label>
          )}

          <p className="hc-toolbar-hint">
            {supported
              ? "拖动切口深度滑杆 · 左键旋转 · 右键平移 · 滚轮缩放"
              : "2D 拓扑视图模式 · 点击站点或按钮互动"}
          </p>
        </div>

        {/* 二尖瓣反流实验猜想弹窗 */}
        {regurgPromptOpen && (
          <div
            className="regurg-modal"
            role="dialog"
            aria-modal="true"
            aria-label="二尖瓣关闭不全实验猜想"
            ref={regurgModalRef}
            tabIndex={-1}
          >
            <h4>{REGURGITATION_HYPOTHESIS.prompt}</h4>
            <div className="regurg-options">
              {REGURGITATION_HYPOTHESIS.options.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={regurgChoice === opt.id}
                  className={
                    regurgChoice === opt.id
                      ? opt.id === REGURGITATION_HYPOTHESIS.correctId
                        ? "is-right"
                        : "is-wrong"
                      : undefined
                  }
                  onClick={() => setRegurgChoice(opt.id)}
                >
                  {opt.text}
                </button>
              ))}
            </div>
            {regurgChoice && (
              <p className="regurg-explain" role="status">
                {regurgChoice === REGURGITATION_HYPOTHESIS.correctId ? "猜想正确！" : "提示："}
                {REGURGITATION_HYPOTHESIS.explanation}
              </p>
            )}
            <div className="regurg-actions">
              <button
                type="button"
                className="diagram-btn is-accent"
                onClick={() => {
                  setRegurgitation(true);
                  setRegurgPromptOpen(false);
                  setFocus("left");
                  setOpen((current) => Math.max(current, 0.78));
                  seekTo(3);
                }}
              >
                开启反流动画验证
              </button>
              <button
                type="button"
                className="diagram-btn"
                onClick={() => setRegurgPromptOpen(false)}
              >
                取消
              </button>
            </div>
          </div>
        )}

        {/* 精简解说卡：改错图与追氧气模式聚焦任务本身，不再叠加心动周期文字块 */}
        {!isGameTab && (
          <div className={`circ-copy${copyCollapsed ? " is-collapsed" : ""}`} id="circ-copy">
            {tab === "rbc" ? (
              <>
                <div className="circ-copy-head">
                  <div className="circ-copy-title">
                    <p className="circ-step">
                      红细胞第 {activeStation.stepNumber} / {RBC_STATIONS.length} 站 ·{" "}
                      {activeStation.loopType === "pulmonary"
                        ? "肺循环"
                        : activeStation.loopType === "systemic"
                          ? "体循环"
                          : "气体交换区"}
                    </p>
                    <h3>
                      {classroomMode && !revealed && stationIndex > 0
                        ? `${activeStation.name}（下一站：？）`
                        : activeStation.name}
                    </h3>
                  </div>
                  <button
                    type="button"
                    className="circ-copy-toggle"
                    aria-expanded={!copyCollapsed}
                    onClick={() => setCopyCollapsed((c) => !c)}
                  >
                    {copyCollapsed ? "展开" : "收起"}
                  </button>
                </div>
                {!copyCollapsed && (
                  <>
                    <p>{activeStation.summary}</p>
                    <p className="hc-path">
                      <strong>下一站</strong>
                      {classroomMode && !revealed
                        ? "❓ 请全班抢答后点击「揭晓答案」"
                        : nextStation.name}
                    </p>
                  </>
                )}
              </>
            ) : (
              <>
                <div className="circ-copy-head">
                  <div className="circ-copy-title">
                    <p className="circ-step">
                      心动周期 {phaseIndex + 1} / {CHAMBER_PHASES.length} · {phase.label}
                    </p>
                    <h3>{phase.heading}</h3>
                  </div>
                  <div className="circ-copy-meta">
                    <div className="hc-valves">
                      <span className={`is-${avState}`}>
                        <i />
                        房室瓣 {VALVE_WORD[avState]}
                      </span>
                      <span className={`is-${semiState}`}>
                        <i />
                        半月瓣 {VALVE_WORD[semiState]}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="circ-copy-toggle"
                      aria-expanded={!copyCollapsed}
                      onClick={() => setCopyCollapsed((c) => !c)}
                    >
                      {copyCollapsed ? "展开" : "收起"}
                    </button>
                  </div>
                </div>
                {!copyCollapsed && (
                  <>
                    <p>{phase.detail}</p>
                    <div className="ch-cycle" aria-hidden="true">
                      {CHAMBER_PHASES.map((item) => (
                        <span
                          key={item.id}
                          className={item.id === phaseId ? "is-on" : undefined}
                          style={{ flexGrow: item.end - item.start, flexBasis: 0 }}
                        />
                      ))}
                    </div>
                    <p className="hc-path">
                      <strong>{focusCopy.label}</strong>
                      {focusCopy.path}
                    </p>
                    {supported && openPercent < 30 && (
                      <p className="hc-cut-hint">
                        点右上角「剖开四腔」或拖动切口深度滑杆：心腔里的鲜红实体是含氧较高的血，蓝紫实体是含氧较低的血。
                      </p>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* 底部播放控制条仅在时间轴模式（看一次心跳 / 跟红细胞走一圈）显示；闯关模式把全部竖向空间留给互动区 */}
      {!isGameTab && (
        <footer className="circ-foot">
          <div className="circ-timeline">
            <div className="circ-timeline-head">
              <p>{tab === "rbc" ? "红细胞路线图" : "心动周期时间轴"}</p>
              <small>
                {tab === "rbc"
                  ? `第 ${activeStation.stepNumber} / ${RBC_STATIONS.length} 站 · 点下方分段跳转`
                  : `第 ${phaseIndex + 1} / ${CHAMBER_PHASES.length} 期 · ${phase.label} · 点任意一期跳转`}
              </small>
            </div>
            {tab === "rbc" ? (
              <ol className="circ-steps circ-steps-rbc">
                {RBC_LEGS.map((leg, idx) => (
                  <li key={leg.label}>
                    <button
                      type="button"
                      aria-current={idx === activeLeg ? "step" : undefined}
                      onClick={() => selectStation(leg.start)}
                    >
                      <span>{String(idx + 1).padStart(2, "0")}</span>
                      {leg.label}
                    </button>
                  </li>
                ))}
              </ol>
            ) : (
              <ol className="circ-steps">
                {CHAMBER_PHASES.map((item, index) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-current={item.id === phaseId ? "step" : undefined}
                      onClick={() => seekTo(index)}
                    >
                      <span>{String(index + 1).padStart(2, "0")}</span>
                      {CHAMBER_PHASE_TEXT[item.id].label}
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="circ-controls">
            {tab === "rbc" && (
              <>
                <button type="button" className="circ-replay" onClick={() => stepStation(-1)}>
                  ⏮ 上一站
                </button>
                <button type="button" className="circ-replay" onClick={() => stepStation(1)}>
                  ⏭ 下一站
                </button>
              </>
            )}
            <button type="button" className="circ-play" onClick={() => setPlaying((on) => !on)}>
              {playing ? "暂停" : "播放"}
            </button>
            <button type="button" className="circ-replay" onClick={replay}>
              重播
            </button>
            <div className="circ-speeds" role="group" aria-label="播放速度">
              {PLAYBACK_SPEEDS.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={speed === value}
                  onClick={() => setSpeed(value)}
                >
                  {value}×
                </button>
              ))}
            </div>
            <p className="circ-note">
              {tab === "rbc"
                ? "空间尺度：一颗红细胞依次跑完肺循环 + 体循环需数十次心跳；"
                : "时间尺度：一次心跳左右心室同步收缩（放慢至 6.4s 便于观察）；"}
              {HEART_NOTE}；{HEART_ASSET_NOTE}
            </p>
          </div>
        </footer>
      )}
    </div>
  );
}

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
import { UiIcon } from "./UiIcon";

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

// 手术刀提示用的结构中文名；缺省时回退到部件 id。
const CUT_PART_LABELS: Record<string, string> = {
  "ventricle-wall": "心室壁",
  "atrium-wall-left": "左心房壁",
  "atrium-wall-right": "右心房壁",
  aorta: "主动脉",
  "pulmonary-trunk": "肺动脉",
  svc: "上腔静脉",
  ivc: "下腔静脉",
  "lung-right": "右肺",
  "lung-left": "左肺",
  airway: "气管与支气管",
};

const TABS: readonly { id: CirculationTab; label: string; badge: string }[] = [
  { id: "heartbeat", label: "心动周期演示", badge: "五期搏动" },
  { id: "rbc", label: "双循环路径追踪", badge: "12 站闭环" },
  { id: "oxygen", label: "跟着氧气去探险", badge: "肺泡与组织" },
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

/** 全屏血液循环演示：双时间尺度解耦 + 2D/3D 实时联动 + 无 WebGL 自动接管 + 氧气探险。 */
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
  // 进入演示先看到一颗完整闭合的心脏；由顶部「打开左心 / 打开右心」或手术刀剖开。
  const [open, setOpen] = useState(0);
  const [focus, setFocus] = useState<SceneFocus>("overview");
  const [scalpel, setScalpel] = useState(false);
  const [freeCutPart, setFreeCutPart] = useState<string | null>(null);
  const [cutEpoch, setCutEpoch] = useState(0);
  const [seek, setSeek] = useState({ ms: 0, token: 0 });
  const [restartToken, setRestartToken] = useState(0);
  // 心跳解说只在用户点选某一期后出现；示教控制先完整亮相，再收成下拉导航。
  const [cardVisible, setCardVisible] = useState(false);
  const [copyClosed, setCopyClosed] = useState(false);
  const [toolbarOpen, setToolbarOpen] = useState(true);
  const [sceneReady, setSceneReady] = useState(false);
  const sceneInteractive = sceneReady || !supported;
  const toolbarTimerRef = useRef<number | null>(null);
  const toolbarHeldRef = useRef(false);

  // 模式 B：红细胞 12 站路线
  const [stationIndex, setStationIndex] = useState(0);
  const [inspectParts, setInspectParts] = useState<readonly string[]>([]);
  // 二尖瓣反流实验
  const [regurgitation, setRegurgitation] = useState(false);
  const [regurgPromptOpen, setRegurgPromptOpen] = useState(false);
  const [regurgChoice, setRegurgChoice] = useState<string | null>(null);
  const regurgModalRef = useRef<HTMLDivElement>(null);
  const [copyCollapsed, setCopyCollapsed] = useState(false);
  // 中窄屏下在 2D 主导模式（rbc/oxygen）默认先突出 2D 互动区，点开关再展开 3D 对照。
  const [narrow3DOpen, setNarrow3DOpen] = useState(false);

  useModalA11y(regurgModalRef, regurgPromptOpen, () => setRegurgPromptOpen(false));

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // 完整控制框要等 3D 场景真正可交互后再收起，避免加载慢时用户一打开就只剩标题。
  useEffect(() => {
    if (!sceneInteractive || toolbarHeldRef.current) return;
    toolbarTimerRef.current = window.setTimeout(() => {
      toolbarTimerRef.current = null;
      setToolbarOpen(false);
    }, 2800);
    return () => {
      if (toolbarTimerRef.current !== null) window.clearTimeout(toolbarTimerRef.current);
    };
  }, [sceneInteractive]);

  function holdToolbar(): void {
    toolbarHeldRef.current = true;
    if (toolbarTimerRef.current !== null) {
      window.clearTimeout(toolbarTimerRef.current);
      toolbarTimerRef.current = null;
    }
  }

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

  /** 点哪一期：暂停心跳并平滑停在该期，同时展开解说卡。 */
  function selectPhase(index: number): void {
    setPlaying(false);
    setCopyClosed(false);
    setCopyCollapsed(false);
    setCardVisible(true);
    seekTo(index);
  }

  /** 下一步：保持暂停，平滑推进到下一期，像心电图一样滑过去。 */
  function nextPhase(): void {
    setPlaying(false);
    setCopyClosed(false);
    setCopyCollapsed(false);
    setCardVisible(true);
    seekTo((phaseIndex + 1) % CHAMBER_PHASES.length);
  }

  function replay(): void {
    setPhaseId("fill");
    setSeek((current) => ({ ms: 0, token: current.token + 1 }));
    setRestartToken((token) => token + 1);
    if (tab === "rbc") {
      setStationIndex(0);
    }
    setPlaying(true);
  }

  function chooseFocus(next: SceneFocus): void {
    setFocus(next);
  }

  /** 顶部按钮：切到对应心侧并剖开，展示这一侧怎样泵血。 */
  function openSide(side: SceneFocus): void {
    setFocus(side);
    setScalpel(false);
    clearFreeCut();
    setOpen(0.86);
  }

  function clearFreeCut(): void {
    setFreeCutPart(null);
    setCutEpoch((epoch) => epoch + 1);
  }

  function stepStation(delta: 1 | -1): void {
    setCopyClosed(false);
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
  }

  function selectStation(nextIndex: number): void {
    const station = RBC_STATIONS[nextIndex];
    if (!station) return;
    setCopyClosed(false);
    setStationIndex(nextIndex);
    setFocus(station.sceneFocus);
    setInspectParts(station.highlightParts);
    if (station.sceneFocus !== "overview") {
      setOpen((current) => Math.max(current, 0.72));
    }
  }

  function handleTabSwitch(nextTab: CirculationTab): void {
    setTab(nextTab);
    setNarrow3DOpen(false);
    if (nextTab === "rbc") {
      const station = RBC_STATIONS[stationIndex];
      if (station) {
        setFocus(station.sceneFocus);
        setInspectParts(station.highlightParts);
      }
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
  const ecgLeft = (CHAMBER_PHASES[phaseIndex]?.start ?? 0) * 100;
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
  const activeStation = RBC_STATIONS[stationIndex] ?? RBC_STATIONS[0]!;
  const nextStation = RBC_STATIONS[nextStationIndex(stationIndex, 1)] ?? RBC_STATIONS[0]!;
  const activeLeg = RBC_LEGS.reduce(
    (last, leg, idx) => (stationIndex >= leg.start ? idx : last),
    0,
  );
  const isSplitWith2D = supported && tab !== "heartbeat";
  const isGameTab = tab === "oxygen";
  const showToolbar = tab === "heartbeat" || narrow3DOpen;
  const showCopy = !isGameTab && !copyClosed && (tab !== "heartbeat" || cardVisible);

  return (
    <div
      className={`circulation is-tab-${tab}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="circ-heading"
      aria-describedby={showCopy ? "circ-copy" : undefined}
    >
      <header className="circ-head">
        <div className="circ-head-top">
          <div className="circ-title-block">
            <h2 id="circ-heading">心脏怎样把血泵向全身</h2>
          </div>

          <div className="circ-head-actions">
            {isSplitWith2D && (
              <button
                type="button"
                className={`circ-3d-toggle${narrow3DOpen ? " is-on" : ""}`}
                aria-pressed={narrow3DOpen}
                onClick={() => setNarrow3DOpen((on) => !on)}
              >
                {narrow3DOpen ? (
                  "收起 3D"
                ) : (
                  <>
                    <UiIcon name="cube" /> 3D 对照
                  </>
                )}
              </button>
            )}
            {supported && (
              <div className="circ-cut-group" role="group" aria-label="剖开心脏">
                <button type="button" className="circ-cut-toggle" onClick={() => openSide("left")}>
                  打开左心
                </button>
                <button type="button" className="circ-cut-toggle" onClick={() => openSide("right")}>
                  打开右心
                </button>
                <button
                  type="button"
                  className={`circ-scalpel${scalpel ? " is-on" : ""}`}
                  aria-pressed={scalpel}
                  title="拿起手术刀后，点选任意结构即可切开，按住向下拖动加深切口；右键拖动旋转视角"
                  onClick={() => setScalpel((on) => !on)}
                >
                  <ScalpelIcon />
                  手术刀
                </button>
                {open > 0.01 && (
                  <button
                    type="button"
                    className="circ-cut-toggle"
                    onClick={() => {
                      setScalpel(false);
                      clearFreeCut();
                      setOpen(0);
                    }}
                  >
                    合上心脏
                  </button>
                )}
              </div>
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
        className={`circ-main${isSplitWith2D ? " has-split-2d" : ""}${narrow3DOpen ? " is-narrow-3d-open" : ""}${tab === "heartbeat" && cardVisible ? " has-phase-copy" : ""}`}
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
                    regurgitation={regurgitation}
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
                  seekGlideMs={520}
                  restartToken={restartToken}
                  onPhaseChange={handlePhaseChange}
                  highlightParts={inspectParts}
                  regurgitation={regurgitation}
                  scalpel={scalpel}
                  cutEpoch={cutEpoch}
                  onFreeCut={setFreeCutPart}
                  onWebGLFailed={() => setWebglFailed(true)}
                  onReady={() => setSceneReady(true)}
                />
              </Suspense>
            </SceneErrorBoundary>
          ) : (
            <div className="circ-2d-takeover">
              <p role="status" className="circ-webgl-banner">
                当前浏览器不支持 WebGL，3D 视图已自动切换为可独立运行的 2D
                双循环交互图；所有播放、步进与氧气探险均可正常使用。
              </p>
              <CirculationDiagram2D
                tab={tab}
                phaseId={phaseId}
                focus={focus}
                stationIndex={stationIndex}
                onSelectStation={selectStation}
                regurgitation={regurgitation}
              />
            </div>
          )}
          <figcaption className="visually-hidden">
            血液循环交互演示：蓝色表示含氧较低的血，鲜红表示含氧较高的血；包含“心动周期演示”、“双循环路径追踪”与“跟着氧气去探险”三大模块。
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
          {supported && scalpel && (
            <div className="scalpel-hint">
              <span>点选要切开的结构，按住向下拖动加深切口；右键拖动旋转视角</span>
              {freeCutPart && (
                <button type="button" className="diagram-btn" onClick={clearFreeCut}>
                  复原{CUT_PART_LABELS[freeCutPart] ?? "切面"}
                </button>
              )}
            </div>
          )}
        </figure>

        {/* 有 WebGL 时，除心跳模式显示紧凑 2D 联动小窗外，其余两大模式展开 2D 交互主面板 */}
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
              regurgitation={regurgitation}
              compact={!isSplitWith2D}
            />
          </aside>
        )}

        {/* 工具栏：开场完整亮相，随后收成标题 + 下拉箭头；2D 互动模式下仅桌面端或手动展开 3D 对照时显示 */}
        <div
          className={`hc-toolbar${showToolbar ? "" : " is-desktop-only"}${toolbarOpen ? " is-open" : " is-collapsed"}`}
          onPointerEnter={holdToolbar}
          onFocusCapture={holdToolbar}
        >
          <button
            type="button"
            className="hc-toolbar-toggle"
            aria-expanded={toolbarOpen}
            aria-controls="hc-toolbar-body"
            onClick={() => {
              holdToolbar();
              setToolbarOpen((on) => !on);
            }}
          >
            <span>示教控制</span>
            <strong>剖开与视角</strong>
            <UiIcon name="chevron-down" />
          </button>
          {toolbarOpen && (
            <div className="hc-toolbar-body" id="hc-toolbar-body">
              <div className="hc-toolbar-inner">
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
                      <UiIcon name={regurgitation ? "check" : "flask"} />{" "}
                      {regurgitation ? "正在模拟二尖瓣关闭不全" : "模拟二尖瓣关闭不全"}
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
              </div>
            </div>
          )}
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

        {/* 精简解说卡：心跳模式等用户点选某一期后再展开；氧气探险模式不叠加文字块 */}
        {showCopy && (
          <div
            className={`circ-copy${copyCollapsed ? " is-collapsed" : ""}${tab === "heartbeat" ? " is-revealed" : ""}`}
            id="circ-copy"
          >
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
                    <h3>{activeStation.name}</h3>
                  </div>
                  <div className="circ-copy-meta">
                    <button
                      type="button"
                      className="circ-copy-toggle"
                      aria-expanded={!copyCollapsed}
                      onClick={() => setCopyCollapsed((c) => !c)}
                    >
                      {copyCollapsed ? "展开" : "收起"}
                    </button>
                    <button
                      type="button"
                      className="circ-copy-close"
                      aria-label="关闭红细胞站点解说"
                      onClick={() => setCopyClosed(true)}
                    >
                      <UiIcon name="close" />
                    </button>
                  </div>
                </div>
                {!copyCollapsed && (
                  <>
                    <p>{activeStation.summary}</p>
                    <p className="hc-path">
                      <strong>下一站</strong>
                      {nextStation.name}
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
                    <button
                      type="button"
                      className="circ-copy-close"
                      aria-label="关闭心动周期解说"
                      onClick={() => {
                        setCopyClosed(true);
                        setCardVisible(false);
                      }}
                    >
                      <UiIcon name="close" />
                    </button>
                  </div>
                </div>
                {!copyCollapsed && (
                  <>
                    <p className="circ-detail" key={phaseId}>
                      {phase.detail}
                    </p>
                    <div className="ch-cycle" aria-hidden="true">
                      {CHAMBER_PHASES.map((item) => (
                        <span
                          key={item.id}
                          className={item.id === phaseId ? "is-on" : undefined}
                          style={{ flexGrow: item.end - item.start, flexBasis: 0 }}
                        />
                      ))}
                    </div>
                    <div className="circ-copy-actions">
                      <button type="button" className="circ-next" onClick={nextPhase}>
                        下一步 <UiIcon name="chevron-right" />
                      </button>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* 底部播放控制条仅在时间轴模式（看一次心跳 / 跟红细胞走一圈）显示；氧气探险把全部竖向空间留给互动区 */}
      {!isGameTab && (
        <footer className="circ-foot">
          <div className="circ-timeline">
            <div className="circ-timeline-head">
              <p>{tab === "rbc" ? "红细胞路线图" : "心动周期时间轴"}</p>
            </div>
            {tab === "rbc" ? (
              <>
                <div className={`circ-ecg${playing ? " is-playing" : ""}`} aria-hidden="true">
                  <span className="circ-ecg-trace" />
                  <span
                    className="circ-ecg-dot"
                    style={{
                      left: `${(stationIndex / Math.max(1, RBC_STATIONS.length - 1)) * 100}%`,
                    }}
                  />
                </div>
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
              </>
            ) : (
              <>
                <div className={`circ-ecg${playing ? " is-playing" : ""}`} aria-hidden="true">
                  <span className="circ-ecg-trace" />
                  <span className="circ-ecg-dot" style={{ left: `${ecgLeft}%` }} />
                </div>
                <ol className="circ-steps">
                  {CHAMBER_PHASES.map((item, index) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        aria-current={item.id === phaseId ? "step" : undefined}
                        onClick={() => selectPhase(index)}
                      >
                        <span>{String(index + 1).padStart(2, "0")}</span>
                        {CHAMBER_PHASE_TEXT[item.id].label}
                      </button>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </div>

          <div className="circ-controls">
            {tab === "rbc" && (
              <>
                <button type="button" className="circ-replay" onClick={() => stepStation(-1)}>
                  <UiIcon name="chevron-left" /> 上一站
                </button>
                <button type="button" className="circ-replay" onClick={() => stepStation(1)}>
                  下一站 <UiIcon name="chevron-right" />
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
              {HEART_NOTE}；{HEART_ASSET_NOTE}
            </p>
          </div>
        </footer>
      )}
    </div>
  );
}

/** 手术刀图标：斜柄 + 柳叶刀片，与画布上的刀形光标同一造型。 */
function ScalpelIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false">
      <path
        d="M3.4 20.6 10.2 13.8"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        fill="none"
      />
      <path d="M10 14 18.6 5.4 21 7.8 12.4 16.4Z" fill="currentColor" />
      <path d="M18.6 5.4 20.2 3.8 22.4 6 21 7.8Z" fill="currentColor" opacity="0.55" />
    </svg>
  );
}

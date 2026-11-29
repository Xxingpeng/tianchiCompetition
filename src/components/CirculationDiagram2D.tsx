import { useState } from "react";
import type { ChamberPhaseId } from "../data/chambers";
import {
  BLIND_SEGMENTS,
  RBC_STATIONS,
  SKETCH_CASES,
  checkMuscleSplit,
  evaluateBlindTest,
  type BloodState,
  type CirculationTab,
  type MuscleTarget,
  type OxygenTag,
} from "../data/circulationLoop";
import { DEOXY_BLOOD, OXY_BLOOD, type SceneFocus } from "../data/heartScene";

interface Props {
  tab: CirculationTab;
  phaseId: ChamberPhaseId;
  focus: SceneFocus;
  stationIndex: number;
  onSelectStation: (index: number) => void;
  classroomMode: boolean;
  revealed: boolean;
  regurgitation: boolean;
  sketchCaseIndex: number;
  onSketchCaseChange: (index: number) => void;
  sketchFixed: boolean;
  onSketchFixed: (fixed: boolean) => void;
  onInspect3D: (focus: SceneFocus, parts: readonly string[]) => void;
  compact?: boolean;
}

const NODE_TARGETS: readonly { id: string; label: string; x: number; y: number }[] = [
  { id: "ra", label: "右心房", x: 216, y: 201 },
  { id: "rv", label: "右心室", x: 216, y: 299 },
  { id: "pa", label: "肺动脉干", x: 358, y: 116 },
  { id: "pv", label: "肺静脉", x: 478, y: 112 },
  { id: "la", label: "左心房", x: 544, y: 201 },
  { id: "lv", label: "左心室", x: 544, y: 299 },
  { id: "aorta", label: "升主动脉", x: 402, y: 162 },
];

function bloodFill(state: BloodState): string {
  if (state === "oxy") return OXY_BLOOD;
  if (state === "oxygenating") return "#d96b8a";
  if (state === "deoxygenating") return "#7a6fa8";
  return DEOXY_BLOOD;
}

/**
 * 2D SVG 双循环拓扑与互动闯关视图：
 * 1) 独立承担无 WebGL 环境下的全部循环教学；
 * 2) 与 3D 心脏按“画面左=患者右心、画面右=患者左心”同向排布并实时联动；
 * 3) 承载“给同桌改张图（含去色盲测）”与“追红细胞还是追氧气”交互关卡。
 */
export function CirculationDiagram2D({
  tab,
  phaseId,
  focus,
  stationIndex,
  onSelectStation,
  classroomMode,
  revealed,
  regurgitation,
  sketchCaseIndex,
  onSketchCaseChange,
  sketchFixed,
  onSketchFixed,
  onInspect3D,
  compact = false,
}: Props) {
  const [reconnecting, setReconnecting] = useState(false);
  const [sketchFeedback, setSketchFeedback] = useState<string | null>(null);
  const [blindAnswers, setBlindAnswers] = useState<Record<string, OxygenTag>>({});
  const [oxygenLoaded, setOxygenLoaded] = useState(false);
  const [muscleOxygen, setMuscleOxygen] = useState<MuscleTarget | null>(null);
  const [muscleRbc, setMuscleRbc] = useState<MuscleTarget | null>(null);

  const activeStation = RBC_STATIONS[stationIndex] ?? RBC_STATIONS[0]!;
  const nextIdx = (stationIndex + 1) % RBC_STATIONS.length;
  const nextStation = RBC_STATIONS[nextIdx] ?? RBC_STATIONS[0]!;
  const sketchCase = SKETCH_CASES[sketchCaseIndex] ?? SKETCH_CASES[0]!;
  const blindResult = evaluateBlindTest(blindAnswers);
  const muscleCheck = checkMuscleSplit(muscleOxygen, muscleRbc);

  // 第 2 关“去颜色盲测”开启后褪去所有红蓝提示色，只保留中性线条与流向箭头。
  const monochrome = tab === "sketch" && sketchFixed;
  const oxyColor = monochrome ? "#94a3b8" : OXY_BLOOD;
  const deoxyColor = monochrome ? "#94a3b8" : DEOXY_BLOOD;
  const avOpen = phaseId === "fill" || phaseId === "atrial" || phaseId === "relax";
  const semiOpen = phaseId === "eject";
  const chambersContracting = tab === "heartbeat" && phaseId === "eject";
  const atriaContracting = tab === "heartbeat" && phaseId === "atrial";

  function handleSketchNodePick(targetId: string): void {
    if (tab !== "sketch" || sketchFixed) return;
    if (!reconnecting) {
      setSketchFeedback("请先点击「拆下错误连线」按钮，再选择正确的解剖连接部位。");
      return;
    }
    if (targetId === sketchCase.correctTargetId) {
      setReconnecting(false);
      setSketchFeedback(sketchCase.successSummary);
      onSketchFixed(true);
      return;
    }
    const hint =
      sketchCase.wrongFeedback[targetId] ??
      `「${NODE_TARGETS.find((n) => n.id === targetId)?.label ?? targetId}」不是正确去向，建议点「🔍 去 3D 心脏核对」看清接口。`;
    setSketchFeedback(hint);
  }

  function cycleBlindTag(segmentId: string): void {
    setBlindAnswers((prev) => {
      const current = prev[segmentId] ?? "unmarked";
      const next: OxygenTag =
        current === "unmarked" ? "oxy" : current === "oxy" ? "deoxy" : "unmarked";
      return { ...prev, [segmentId]: next };
    });
  }

  function resetSketch(nextCaseIndex: number): void {
    onSketchCaseChange(nextCaseIndex);
    onSketchFixed(false);
    setReconnecting(false);
    setSketchFeedback(null);
    setBlindAnswers({});
  }

  return (
    <div
      className={`diagram-2d${compact ? " is-compact" : ""}${monochrome ? " is-monochrome" : ""}`}
    >
      <div className="diagram-2d-canvas">
        <svg
          viewBox="0 0 760 450"
          role="group"
          aria-label="人体肺循环与体循环 2D 拓扑交互图"
          className="diagram-svg"
        >
          <defs>
            <marker
              id="arrow-oxy"
              viewBox="0 0 10 10"
              refX="7"
              refY="5"
              markerWidth="5"
              markerHeight="5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill={oxyColor} />
            </marker>
            <marker
              id="arrow-deoxy"
              viewBox="0 0 10 10"
              refX="7"
              refY="5"
              markerWidth="5"
              markerHeight="5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill={deoxyColor} />
            </marker>
            <marker
              id="arrow-warn"
              viewBox="0 0 10 10"
              refX="7"
              refY="5"
              markerWidth="5"
              markerHeight="5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#f59e0b" />
            </marker>
            <linearGradient id="lung-grad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={deoxyColor} />
              <stop offset="50%" stopColor={monochrome ? "#cbd5e1" : "#d96b8a"} />
              <stop offset="100%" stopColor={oxyColor} />
            </linearGradient>
            <linearGradient id="body-grad" x1="100%" y1="0%" x2="0%" y2="0%">
              <stop offset="0%" stopColor={oxyColor} />
              <stop offset="50%" stopColor={monochrome ? "#cbd5e1" : "#7a6fa8"} />
              <stop offset="100%" stopColor={deoxyColor} />
            </linearGradient>
          </defs>

          {/* 肺部毛细血管网（顶部气体交换区） */}
          <g className="svg-capillary">
            <text x="380" y="23" textAnchor="middle" className="svg-zone-title">
              肺泡毛细血管网（拾取 O₂ · 排出 CO₂）
            </text>
            <rect
              x="260"
              y="36"
              width="240"
              height="52"
              rx="26"
              fill="rgb(15 23 42 / 78%)"
              stroke="url(#lung-grad)"
              strokeWidth="3"
            />
            <path
              d="M 288 62 C 318 44, 352 80, 380 62 C 408 44, 442 80, 472 62"
              fill="none"
              stroke="url(#lung-grad)"
              strokeWidth="3.2"
              strokeLinecap="round"
            />
          </g>

          {/* 右心与左心轮廓（患者右心在画面左，左心在画面右；中央预留流出道走廊避免血管穿过心房文字） */}
          <g className={`svg-heart-shell${focus !== "overview" ? ` focus-${focus}` : ""}`}>
            <rect
              x="176"
              y="158"
              width="408"
              height="186"
              rx="26"
              fill="rgb(15 23 42 / 62%)"
              stroke="rgb(255 255 255 / 16%)"
              strokeWidth="1.5"
            />
            <line
              x1="380"
              y1="168"
              x2="380"
              y2="334"
              stroke="rgb(255 255 255 / 22%)"
              strokeWidth="2"
              strokeDasharray="4 4"
            />
            <text x="266" y="361" textAnchor="middle" className="svg-side-caption">
              右心（泵往肺部 · 低氧血）
            </text>
            <text x="498" y="361" textAnchor="middle" className="svg-side-caption">
              左心（泵往全身 · 高氧血 · 室壁厚 3 倍）
            </text>

            {/* 右心房 & 右心室 */}
            <rect
              x="194"
              y="172"
              width="152"
              height="58"
              rx="12"
              className={`svg-chamber${atriaContracting ? " is-contracting" : ""}`}
              fill={monochrome ? "rgb(148 163 184 / 18%)" : "rgb(76 141 255 / 18%)"}
              stroke={deoxyColor}
              strokeWidth={focus === "right" ? 2.6 : 1.6}
            />
            <rect
              x="194"
              y="268"
              width="152"
              height="62"
              rx="14"
              className={`svg-chamber${chambersContracting ? " is-contracting" : ""}`}
              fill={monochrome ? "rgb(148 163 184 / 18%)" : "rgb(76 141 255 / 24%)"}
              stroke={deoxyColor}
              strokeWidth={chambersContracting || focus === "right" ? 2.8 : 1.6}
            />

            {/* 左心房 & 左心室（用较粗外框体现左室壁厚约 3 倍） */}
            <rect
              x="414"
              y="172"
              width="152"
              height="58"
              rx="12"
              className={`svg-chamber${atriaContracting ? " is-contracting" : ""}`}
              fill={monochrome ? "rgb(148 163 184 / 18%)" : "rgb(255 91 100 / 18%)"}
              stroke={oxyColor}
              strokeWidth={focus === "left" ? 2.6 : 1.6}
            />
            <rect
              x="414"
              y="268"
              width="152"
              height="62"
              rx="14"
              className={`svg-chamber${chambersContracting ? " is-contracting" : ""}`}
              fill={monochrome ? "rgb(148 163 184 / 18%)" : "rgb(255 91 100 / 24%)"}
              stroke={oxyColor}
              strokeWidth={chambersContracting ? 5.5 : 4.2}
            />

            {/* 房室瓣状态指示（左右分区清晰隔离，互不挤压） */}
            <g className={`svg-valve${avOpen ? " is-open" : " is-closed"}`}>
              <line x1="206" y1="249" x2="246" y2="249" strokeWidth="4" strokeLinecap="round" />
              <text x="254" y="253" className="svg-valve-text">
                三尖瓣 {avOpen ? "开" : "闭"}
              </text>
              <line x1="514" y1="249" x2="554" y2="249" strokeWidth="4" strokeLinecap="round" />
              <text x="506" y="253" textAnchor="end" className="svg-valve-text">
                二尖瓣 {regurgitation && !avOpen ? "漏" : avOpen ? "开" : "闭"}
              </text>
            </g>
          </g>

          {/* 肺循环连线：右心室沿中央偏左流出道 → 肺动脉干 → 肺泡 */}
          <path
            d="M 334 268 Q 358 258 358 232 L 358 118 Q 358 96 316 88"
            fill="none"
            stroke={deoxyColor}
            strokeWidth="4.5"
            markerEnd="url(#arrow-deoxy)"
          />
          <text x="342" y="112" textAnchor="end" className="svg-vessel-label">
            肺动脉干
          </text>
          <text x="344" y="162" textAnchor="end" className="svg-valve-text">
            肺动脉瓣 {semiOpen ? "开" : "闭"}
          </text>

          {/* 肺静脉连线（如果在“改错图 #1”且未修好时显示错误虚线与独立底板标签） */}
          {tab === "sketch" && sketchCase.id === "pv-to-la" && !sketchFixed ? (
            <>
              <path d="M 448 88 Q 470 98 478 112" fill="none" stroke={oxyColor} strokeWidth="4" />
              <path
                d="M 478 112 Q 360 118 268 172"
                fill="none"
                stroke="#f59e0b"
                strokeWidth="3.5"
                strokeDasharray="7 5"
                markerEnd="url(#arrow-warn)"
              />
              <g transform="translate(558, 104)">
                <rect
                  x="-96"
                  y="-12"
                  width="192"
                  height="22"
                  rx="11"
                  fill="rgb(9 13 22 / 94%)"
                  stroke="rgb(245 158 11 / 55%)"
                  strokeWidth="1.2"
                />
                <text y="3" textAnchor="middle" className="svg-warn-label">
                  错误连线：肺静脉 ⇢ ❌ 右心房
                </text>
              </g>
            </>
          ) : (
            <>
              <path
                d="M 448 88 Q 480 102 488 172"
                fill="none"
                stroke={oxyColor}
                strokeWidth="4.5"
                markerEnd="url(#arrow-oxy)"
              />
              <text x="494" y="108" className="svg-vessel-label">
                肺静脉
              </text>
            </>
          )}

          {/* 体循环连线：左心室沿中央偏右流出道 → 升主动脉弓越过左房 → 全身组织 → 上/下腔静脉回右心房 */}
          <path
            d="M 426 268 Q 402 258 402 232 L 402 146 Q 402 128 564 136 Q 642 142 642 260 Q 642 398 500 398"
            fill="none"
            stroke={oxyColor}
            strokeWidth="4.5"
            markerEnd="url(#arrow-oxy)"
          />
          <text x="416" y="162" className="svg-valve-text">
            主动脉瓣 {semiOpen ? "开" : "闭"}
          </text>
          <text x="654" y="264" textAnchor="start" className="svg-vessel-label">
            升主动脉
          </text>

          <path
            d="M 260 398 Q 118 398 118 286 Q 118 201 194 201"
            fill="none"
            stroke={deoxyColor}
            strokeWidth="4.5"
            markerEnd="url(#arrow-deoxy)"
          />
          <text x="106" y="286" textAnchor="end" className="svg-vessel-label">
            上/下腔静脉
          </text>

          {/* 改错图 #2：右心室 ⇢ ❌ 升主动脉 */}
          {tab === "sketch" && sketchCase.id === "rv-to-pa" && !sketchFixed && (
            <>
              <path
                d="M 322 282 Q 368 232 402 162"
                fill="none"
                stroke="#f59e0b"
                strokeWidth="3.5"
                strokeDasharray="7 5"
                markerEnd="url(#arrow-warn)"
              />
              <g transform="translate(380, 214)">
                <rect
                  x="-98"
                  y="-12"
                  width="196"
                  height="22"
                  rx="11"
                  fill="rgb(9 13 22 / 92%)"
                  stroke="rgb(245 158 11 / 55%)"
                  strokeWidth="1.2"
                />
                <text y="3" textAnchor="middle" className="svg-warn-label">
                  错误连线：右心室 ⇢ ❌ 升主动脉
                </text>
              </g>
            </>
          )}

          {/* 全身组织 / 肌肉毛细血管网（底部） */}
          <g className="svg-capillary">
            <rect
              x="260"
              y="374"
              width="240"
              height="48"
              rx="24"
              fill="rgb(15 23 42 / 78%)"
              stroke="url(#body-grad)"
              strokeWidth="3"
            />
            <path
              d="M 472 398 C 442 382, 408 414, 380 398 C 352 382, 318 414, 288 398"
              fill="none"
              stroke="url(#body-grad)"
              strokeWidth="3.2"
              strokeLinecap="round"
            />
            <text x="380" y="440" textAnchor="middle" className="svg-zone-title">
              全身组织毛细血管网（交出 O₂ · 带走 CO₂）
            </text>
          </g>

          {/* 二尖瓣关闭不全反流提示弧线 */}
          {regurgitation && (phaseId === "closing" || phaseId === "eject") && (
            <g className="svg-regurg">
              <path
                d="M 526 286 Q 556 250 526 214"
                fill="none"
                stroke="#f43f5e"
                strokeWidth="4"
                strokeDasharray="5 4"
                markerEnd="url(#arrow-warn)"
              />
              <g transform="translate(612, 214)">
                <rect
                  x="-64"
                  y="-11"
                  width="128"
                  height="20"
                  rx="10"
                  fill="rgb(9 13 22 / 92%)"
                  stroke="rgb(244 63 94 / 55%)"
                  strokeWidth="1.2"
                />
                <text y="3" textAnchor="middle" className="svg-warn-label">
                  异常反流回左心房！
                </text>
              </g>
            </g>
          )}

          {/* 四个心腔文本标签（与外侧交互圆点错开布局，确保红细胞/选点圆环绝不压字） */}
          <text x="272" y="206" textAnchor="middle" className="svg-chamber-name">
            右心房
          </text>
          <text x="272" y="304" textAnchor="middle" className="svg-chamber-name">
            右心室
          </text>
          <text x="488" y="206" textAnchor="middle" className="svg-chamber-name">
            左心房
          </text>
          <text x="488" y="304" textAnchor="middle" className="svg-chamber-name">
            左心室
          </text>

          {/* 红细胞游走模式：发光红细胞高亮标记 + 带深色胶囊底板的浮动铭牌 */}
          {tab === "rbc" && (
            <g>
              {RBC_STATIONS.map((station, idx) => {
                const isActive = idx === stationIndex;
                const isNext = idx === nextIdx;
                const hiddenByClass = classroomMode && !revealed && isNext;
                return (
                  <g
                    key={station.id}
                    role="button"
                    tabIndex={0}
                    aria-label={
                      hiddenByClass
                        ? `第 ${station.stepNumber} 站（课堂提问中，暂隐去名称）`
                        : `跳到第 ${station.stepNumber} 站：${station.name}`
                    }
                    className={`svg-station-dot${isActive ? " is-active" : ""}`}
                    onClick={() => onSelectStation(idx)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onSelectStation(idx);
                      }
                    }}
                  >
                    <circle
                      cx={station.svgCoord.x}
                      cy={station.svgCoord.y}
                      r={isActive ? 11 : 6.5}
                      fill={isActive ? bloodFill(station.bloodState) : "rgb(15 23 42 / 88%)"}
                      stroke={isActive ? "#ffffff" : bloodFill(station.bloodState)}
                      strokeWidth={isActive ? 2.4 : 1.5}
                    />
                    {hiddenByClass && (
                      <text
                        x={station.svgCoord.x}
                        y={station.svgCoord.y + 4}
                        textAnchor="middle"
                        className="svg-q-mark"
                      >
                        ?
                      </text>
                    )}
                  </g>
                );
              })}

              {(() => {
                const badgeText = `红细胞 · ${activeStation.name}`;
                const badgeW = Math.max(98, badgeText.length * 12 + 24);
                const badgeX =
                  activeStation.svgCoord.x < 250 ? -18 : activeStation.svgCoord.x > 510 ? 18 : 0;
                const badgeY =
                  activeStation.id === "systemic-capillaries"
                    ? -25
                    : activeStation.svgCoord.y < 95
                      ? 26
                      : -25;
                return (
                  <g
                    className="svg-rbc-token"
                    transform={`translate(${activeStation.svgCoord.x}, ${activeStation.svgCoord.y})`}
                  >
                    <circle r="16" fill={bloodFill(activeStation.bloodState)} opacity="0.28" />
                    <circle
                      r="7.5"
                      fill={bloodFill(activeStation.bloodState)}
                      stroke="#ffffff"
                      strokeWidth="2"
                    />
                    <g transform={`translate(${badgeX}, ${badgeY})`}>
                      <rect
                        x={-badgeW / 2}
                        y="-11"
                        width={badgeW}
                        height="21"
                        rx="10.5"
                        fill="rgb(9 13 22 / 94%)"
                        stroke={bloodFill(activeStation.bloodState)}
                        strokeWidth="1.3"
                      />
                      <text y="3" textAnchor="middle" className="svg-rbc-caption">
                        {badgeText}
                      </text>
                    </g>
                  </g>
                );
              })()}
            </g>
          )}

          {/* 改错图模式：第一关在 SVG 上直接提供可点击节点 */}
          {tab === "sketch" && !sketchFixed && (
            <g>
              {NODE_TARGETS.map((node) => {
                const isTargetHighlight = reconnecting;
                return (
                  <g
                    key={node.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`选择节点：${node.label}`}
                    className={`svg-pick-node${isTargetHighlight ? " is-armed" : ""}`}
                    onClick={() => handleSketchNodePick(node.id)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        handleSketchNodePick(node.id);
                      }
                    }}
                  >
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r={12}
                      fill="rgb(56 189 248 / 16%)"
                      stroke={isTargetHighlight ? "#38bdf8" : "rgb(255 255 255 / 38%)"}
                      strokeWidth={isTargetHighlight ? 2.2 : 1.3}
                      strokeDasharray={isTargetHighlight ? "3 2" : undefined}
                    />
                  </g>
                );
              })}
            </g>
          )}
        </svg>
      </div>

      {/* 课堂提问模式提示卡 */}
      {tab === "rbc" && classroomMode && (
        <div className="diagram-classroom-card" role="region" aria-label="课堂提问卡片">
          <p className="diagram-card-eyebrow">🎓 课堂提问 · 猜一猜下一站</p>
          <p className="diagram-card-q">{activeStation.questionPrompt}</p>
          {revealed ? (
            <p className="diagram-card-answer">
              答案揭晓：下一站是 <strong>{nextStation.name}</strong>（{nextStation.summary}）
            </p>
          ) : (
            <p className="diagram-card-mystery">下一站名称与节点已隐藏为「？」，请同学抢答！</p>
          )}
        </div>
      )}

      {/* 模块 3：“血管连接辨析”交互面板 */}
      {tab === "sketch" && (
        <div className="diagram-game-panel" role="region" aria-label="血管连接辨析互动面板">
          <div className="diagram-game-head">
            <div>
              <p className="diagram-card-eyebrow">
                {sketchFixed ? "步骤二 · 无色拓扑血氧判读" : "步骤一 · 解剖证据核对与纠错"}
              </p>
              <h3>{sketchCase.title}</h3>
            </div>
            <div className="diagram-case-switch">
              {SKETCH_CASES.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={idx === sketchCaseIndex}
                  onClick={() => resetSketch(idx)}
                >
                  辨析 {idx + 1}
                </button>
              ))}
            </div>
          </div>

          {!sketchFixed ? (
            <>
              <p className="diagram-game-desc">{sketchCase.wrongDescription}</p>
              <p className="diagram-game-hint">{sketchCase.evidencePrompt}</p>
              <div className="diagram-game-actions">
                <button
                  type="button"
                  className="diagram-btn is-accent"
                  onClick={() => onInspect3D(sketchCase.evidenceFocus, sketchCase.evidenceParts)}
                >
                  🔍 去 3D 心脏核对
                </button>
                <button
                  type="button"
                  className={`diagram-btn${reconnecting ? " is-armed" : ""}`}
                  aria-pressed={reconnecting}
                  onClick={() => {
                    setReconnecting((prev) => !prev);
                    setSketchFeedback(
                      `已拆下「${sketchCase.fromLabel}」的错误连线，请点击图中或下方正确的目标结构！`,
                    );
                  }}
                >
                  {reconnecting
                    ? `已抓起「${sketchCase.fromLabel}」端点 · 请点目标`
                    : `✏️ 拆下「${sketchCase.fromLabel}」错误连线`}
                </button>
              </div>
              <div className="diagram-node-pills" role="group" aria-label="选择正确连接目标">
                {NODE_TARGETS.map((node) => (
                  <button
                    key={node.id}
                    type="button"
                    className="diagram-pill"
                    onClick={() => handleSketchNodePick(node.id)}
                  >
                    接到 {node.label}
                  </button>
                ))}
              </div>
              {sketchFeedback && (
                <p className="diagram-feedback" role="status">
                  {sketchFeedback}
                </p>
              )}
            </>
          ) : (
            <div className="diagram-blind-stage">
              <p className="diagram-game-desc">
                {sketchCase.successSummary} 现在画面已<strong>褪去红蓝提示色</strong>
                ，请只凭水流拓扑方向判断每段血管里流的是高氧血还是低氧血：
              </p>
              <ul className="diagram-blind-list">
                {BLIND_SEGMENTS.map((seg) => {
                  const tag = blindAnswers[seg.id] ?? "unmarked";
                  const label =
                    tag === "oxy"
                      ? "含氧较高（动脉血）"
                      : tag === "deoxy"
                        ? "含氧较低（静脉血）"
                        : "点击标记含氧状态";
                  return (
                    <li key={seg.id}>
                      <button
                        type="button"
                        className={`diagram-blind-btn is-${tag}`}
                        onClick={() => cycleBlindTag(seg.id)}
                      >
                        <span>{seg.label}</span>
                        <strong>{label}</strong>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p className="diagram-feedback" role="status">
                {blindResult.allCorrect
                  ? `🎉 全部判断正确（${blindResult.correctCount}/${blindResult.total}）！你已经摆脱红蓝颜色依赖，真正看懂了双循环拓扑关系。`
                  : blindResult.allMarked
                    ? `当前答对 ${blindResult.correctCount}/${blindResult.total} 段，试着结合“肺泡拾氧、组织耗氧”再点击切换调整。`
                    : `已答对 ${blindResult.correctCount}/${blindResult.total} 段（点击上方血管按钮在“含氧较高 / 含氧较低”间切换）。`}
              </p>
            </div>
          )}
        </div>
      )}

      {/* 模块 4：“气体交换与氧运输”分流机制互动 */}
      {tab === "oxygen" && (
        <div className="diagram-game-panel" role="region" aria-label="气体交换与氧运输互动面板">
          <p className="diagram-card-eyebrow">气体交换与物质分流机制</p>
          <h3>肺泡摄取的 O₂ 与红细胞，在组织毛细血管处如何分流？</h3>

          <div className="oxygen-zones">
            <div className={`oxygen-zone${oxygenLoaded ? " is-done" : ""}`}>
              <h4>1. 肺泡毛细血管换气（摄取 O₂）</h4>
              <p>红细胞随肺动脉到达肺泡毛细血管网时含氧较低；肺泡内的 O₂ 经呼吸膜扩散进入血液。</p>
              <button
                type="button"
                className="diagram-btn is-accent"
                aria-pressed={oxygenLoaded}
                onClick={() => setOxygenLoaded(true)}
              >
                {oxygenLoaded ? "✓ O₂ 已结合血红蛋白（动脉血）" : "💨 把 O₂ 装进毛细血管红细胞"}
              </button>
            </div>

            <div className="oxygen-zone">
              <h4>2. 组织毛细血管换气（O₂ 弥散 · 红细胞回心）</h4>
              <p>携氧红细胞经左心室、升主动脉到达骨骼肌等组织毛细血管，请判断两者去向：</p>
              <div className="oxygen-split-row">
                <span>O₂ 分子的去向：</span>
                <div className="oxygen-btn-group">
                  <button
                    type="button"
                    aria-pressed={muscleOxygen === "muscle"}
                    onClick={() => setMuscleOxygen("muscle")}
                  >
                    进入小腿肌肉细胞供能
                  </button>
                  <button
                    type="button"
                    aria-pressed={muscleOxygen === "vein"}
                    onClick={() => setMuscleOxygen("vein")}
                  >
                    留在血管里回右心房
                  </button>
                </div>
              </div>
              <div className="oxygen-split-row">
                <span>脱氧红细胞 + CO₂：</span>
                <div className="oxygen-btn-group">
                  <button
                    type="button"
                    aria-pressed={muscleRbc === "muscle"}
                    onClick={() => setMuscleRbc("muscle")}
                  >
                    钻出血管进肌肉
                  </button>
                  <button
                    type="button"
                    aria-pressed={muscleRbc === "vein"}
                    onClick={() => setMuscleRbc("vein")}
                  >
                    留在血管经腔静脉回右心房
                  </button>
                </div>
              </div>
              <p className={`diagram-feedback${muscleCheck.correct ? " is-ok" : ""}`} role="status">
                {muscleCheck.message}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import { useState } from "react";
import type { ChamberPhaseId } from "../data/chambers";
import {
  RBC_STATIONS,
  SKETCH_CASES,
  checkMuscleSplit,
  type BloodState,
  type CirculationTab,
  type MuscleTarget,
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

const NODE_TARGETS: readonly { id: string; label: string }[] = [
  { id: "ra", label: "右心房" },
  { id: "rv", label: "右心室" },
  { id: "pa", label: "肺动脉干" },
  { id: "pv", label: "肺静脉" },
  { id: "la", label: "左心房" },
  { id: "lv", label: "左心室" },
  { id: "aorta", label: "升主动脉" },
];

function bloodFill(state: BloodState): string {
  if (state === "oxy") return OXY_BLOOD;
  if (state === "oxygenating") return "#d96b8a";
  if (state === "deoxygenating") return "#7a6fa8";
  return DEOXY_BLOOD;
}

/**
 * 2D SVG 双循环拓扑与互动闯关视图：
 * 1) 一条环形主回路，按“右心 → 肺 → 左心 → 全身 → 右心”单向阅读；
 * 2) 与 3D 心脏按“画面左=患者右心、画面右=患者左心”同向排布并实时联动；
 * 3) 承载单步连接纠错与氧气去向两步互动。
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
  const [sketchFeedback, setSketchFeedback] = useState<string | null>(null);
  const [oxygenLoaded, setOxygenLoaded] = useState(false);
  const [muscleOxygen, setMuscleOxygen] = useState<MuscleTarget | null>(null);
  const [muscleRbc, setMuscleRbc] = useState<MuscleTarget | null>(null);

  const activeStation = RBC_STATIONS[stationIndex] ?? RBC_STATIONS[0]!;
  const nextIdx = (stationIndex + 1) % RBC_STATIONS.length;
  const nextStation = RBC_STATIONS[nextIdx] ?? RBC_STATIONS[0]!;
  const sketchCase = SKETCH_CASES[sketchCaseIndex] ?? SKETCH_CASES[0]!;
  const muscleCheck = checkMuscleSplit(muscleOxygen, muscleRbc);
  const sketchChoices = [sketchCase.correctTargetId, ...Object.keys(sketchCase.wrongFeedback)]
    .slice(0, 3)
    .map((id) => ({
      id,
      label: NODE_TARGETS.find((node) => node.id === id)?.label ?? id,
    }));

  const oxyColor = OXY_BLOOD;
  const deoxyColor = DEOXY_BLOOD;
  const chambersContracting = tab === "heartbeat" && phaseId === "eject";
  const atriaContracting = tab === "heartbeat" && phaseId === "atrial";

  function handleSketchNodePick(targetId: string): void {
    if (tab !== "sketch" || sketchFixed) return;
    if (targetId === sketchCase.correctTargetId) {
      setSketchFeedback(`接对了！${sketchCase.successSummary}`);
      onSketchFixed(true);
      return;
    }
    const hint =
      sketchCase.wrongFeedback[targetId] ??
      `「${NODE_TARGETS.find((n) => n.id === targetId)?.label ?? targetId}」不是正确去向，建议点「去 3D 心脏核对」看清接口。`;
    setSketchFeedback(hint);
  }

  function resetSketch(nextCaseIndex: number): void {
    onSketchCaseChange(nextCaseIndex);
    onSketchFixed(false);
    setSketchFeedback(null);
  }

  return (
    <div className={`diagram-2d${compact ? " is-compact" : ""}`}>
      <div className="diagram-2d-canvas">
        <svg
          viewBox="0 0 760 460"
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
              <stop offset="50%" stopColor="#d96b8a" />
              <stop offset="100%" stopColor={oxyColor} />
            </linearGradient>
            <linearGradient id="body-grad" x1="100%" y1="0%" x2="0%" y2="0%">
              <stop offset="0%" stopColor={oxyColor} />
              <stop offset="50%" stopColor="#7a6fa8" />
              <stop offset="100%" stopColor={deoxyColor} />
            </linearGradient>
          </defs>

          <text x="380" y="20" textAnchor="middle" className="svg-howto-text">
            跟着箭头走一圈：右心 → 肺（换气）→ 左心 → 全身（供氧）→ 右心
          </text>
          <text x="380" y="452" textAnchor="middle" className="svg-loop-caption">
            上面是肺循环，下面是体循环；两条环路共用一颗心脏
          </text>

          {/* 肺：气体交换区 */}
          <g className="svg-capillary">
            <rect
              x="290"
              y="38"
              width="180"
              height="66"
              rx="20"
              fill="rgb(15 23 42 / 78%)"
              stroke="url(#lung-grad)"
              strokeWidth="3"
            />
            <path
              d="M 316 72 C 342 52, 368 90, 394 72 C 420 54, 446 90, 470 72"
              fill="none"
              stroke="url(#lung-grad)"
              strokeWidth="3.2"
              strokeLinecap="round"
            />
            <text x="380" y="56" textAnchor="middle" className="svg-zone-title">
              肺 · 肺泡毛细血管
            </text>
            <text x="380" y="94" textAnchor="middle" className="svg-zone-sub">
              CO₂ 出 · O₂ 进
            </text>
          </g>

          {/* 全身组织：供氧区 */}
          <g className="svg-capillary">
            <rect
              x="290"
              y="356"
              width="180"
              height="62"
              rx="20"
              fill="rgb(15 23 42 / 78%)"
              stroke="url(#body-grad)"
              strokeWidth="3"
            />
            <path
              d="M 470 388 C 444 370, 416 404, 390 388 C 364 372, 334 404, 310 388"
              fill="none"
              stroke="url(#body-grad)"
              strokeWidth="3.2"
              strokeLinecap="round"
            />
            <text x="380" y="378" textAnchor="middle" className="svg-zone-title">
              全身组织 · 肌肉与器官
            </text>
            <text x="380" y="408" textAnchor="middle" className="svg-zone-sub">
              O₂ 出 · CO₂ 进
            </text>
          </g>

          {/* 心脏：四腔只作为四个格子，上下游关系由箭头表达 */}
          <g className={`svg-heart-block${focus !== "overview" ? ` focus-${focus}` : ""}`}>
            <rect x="146" y="126" width="128" height="180" rx="14" className="svg-heart-frame" />
            <rect x="486" y="126" width="128" height="180" rx="14" className="svg-heart-frame" />
            <text x="210" y="118" textAnchor="middle" className="svg-heart-title">
              右心 · 泵向肺
            </text>
            <text x="550" y="118" textAnchor="middle" className="svg-heart-title">
              左心 · 泵向全身
            </text>

            <rect
              x="160"
              y="140"
              width="100"
              height="58"
              rx="10"
              className={`svg-chamber${atriaContracting ? " is-contracting" : ""}`}
              fill="rgb(76 141 255 / 18%)"
              stroke={deoxyColor}
              strokeWidth={focus === "right" ? 2.8 : 1.6}
            />
            <rect
              x="160"
              y="234"
              width="100"
              height="58"
              rx="12"
              className={`svg-chamber${chambersContracting ? " is-contracting" : ""}`}
              fill="rgb(76 141 255 / 24%)"
              stroke={deoxyColor}
              strokeWidth={chambersContracting || focus === "right" ? 3 : 1.6}
            />
            <rect
              x="500"
              y="140"
              width="100"
              height="58"
              rx="10"
              className={`svg-chamber${atriaContracting ? " is-contracting" : ""}`}
              fill="rgb(255 91 100 / 18%)"
              stroke={oxyColor}
              strokeWidth={focus === "left" ? 2.8 : 1.6}
            />
            <rect
              x="500"
              y="234"
              width="100"
              height="58"
              rx="12"
              className={`svg-chamber${chambersContracting ? " is-contracting" : ""}`}
              fill="rgb(255 91 100 / 24%)"
              stroke={oxyColor}
              strokeWidth={chambersContracting ? 5 : 3.4}
            />

            <text x="210" y="174" textAnchor="middle" className="svg-chamber-name">
              右心房
            </text>
            <text x="210" y="268" textAnchor="middle" className="svg-chamber-name">
              右心室
            </text>
            <text x="550" y="174" textAnchor="middle" className="svg-chamber-name">
              左心房
            </text>
            <text x="550" y="268" textAnchor="middle" className="svg-chamber-name">
              左心室
            </text>

            {/* 房室瓣：只在心房与心室之间画一小段闸门 */}
            <line x1="192" y1="202" x2="228" y2="202" className="svg-valve-gate" />
            <line x1="532" y1="202" x2="568" y2="202" className="svg-valve-gate" />

            <path
              d="M 210 198 L 210 232"
              className="svg-heart-flow"
              stroke={deoxyColor}
              markerEnd="url(#arrow-deoxy)"
            />
            <path
              d="M 550 198 L 550 232"
              className="svg-heart-flow"
              stroke={oxyColor}
              markerEnd="url(#arrow-oxy)"
            />
          </g>

          {/* 四条主通道：体 → 右心 → 肺 → 左心 → 体 */}
          <path
            d="M 290 388 C 180 388 92 352 92 260 L 92 170 Q 92 158 160 164"
            fill="none"
            stroke={deoxyColor}
            strokeWidth="5"
            markerEnd="url(#arrow-deoxy)"
          />
          <text x="84" y="300" textAnchor="end" className="svg-vessel-label">
            上/下腔静脉
          </text>

          <path
            d="M 260 250 C 282 238 286 196 292 158 Q 296 120 290 104"
            fill="none"
            stroke={deoxyColor}
            strokeWidth="5"
            markerEnd="url(#arrow-deoxy)"
          />
          <text x="306" y="196" className="svg-vessel-label">
            肺动脉
          </text>

          <path
            d="M 470 104 C 472 128 474 152 500 168"
            fill="none"
            stroke={oxyColor}
            strokeWidth="5"
            markerEnd="url(#arrow-oxy)"
          />
          <text x="462" y="134" textAnchor="end" className="svg-vessel-label">
            肺静脉
          </text>

          <path
            d="M 600 250 C 640 262 668 300 668 350 L 668 388 Q 668 400 470 394"
            fill="none"
            stroke={oxyColor}
            strokeWidth="5"
            markerEnd="url(#arrow-oxy)"
          />
          <text x="660" y="320" textAnchor="end" className="svg-vessel-label">
            升主动脉
          </text>

          {/* 改错图：把错误连线直接叠在清晰底图上 */}
          {tab === "sketch" && sketchCase.id === "pv-to-la" && !sketchFixed && (
            <path
              d="M 470 84 C 390 92 300 120 216 164"
              fill="none"
              stroke="#f59e0b"
              strokeWidth="3.5"
              strokeDasharray="7 5"
              markerEnd="url(#arrow-warn)"
            />
          )}

          {tab === "sketch" && sketchCase.id === "rv-to-pa" && !sketchFixed && (
            <path
              d="M 260 276 C 340 310 430 306 500 276"
              fill="none"
              stroke="#f59e0b"
              strokeWidth="3.5"
              strokeDasharray="7 5"
              markerEnd="url(#arrow-warn)"
            />
          )}

          {/* 二尖瓣反流：在左房与左室之间画一条逆向弧线 */}
          {regurgitation && (phaseId === "closing" || phaseId === "eject") && (
            <g className="svg-regurg">
              <path
                d="M 568 250 Q 608 222 586 186"
                fill="none"
                stroke="#f43f5e"
                strokeWidth="4"
                strokeDasharray="5 4"
                markerEnd="url(#arrow-warn)"
              />
              <text x="618" y="214" className="svg-warn-label">
                异常反流回左心房
              </text>
            </g>
          )}

          {/* 红细胞游走模式：只保留当前站点的大标记，避免 12 个点挤满画面 */}
          {tab === "rbc" && (
            <g>
              {RBC_STATIONS.map((station, idx) => {
                const isActive = idx === stationIndex;
                const isNext = idx === nextIdx;
                const hiddenByClass = classroomMode && !revealed && isNext;
                const major = [0, 2, 4, 5, 6, 7, 9, 11].includes(idx);
                if (!major && !isActive) return null;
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
                      r={isActive ? 10 : 6}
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
              </g>

              {(() => {
                const badgeText = `第 ${activeStation.stepNumber} 站 · ${activeStation.name}`;
                const badgeW = Math.max(118, badgeText.length * 12 + 36);
                return (
                  <g transform="translate(18, 46)">
                    <rect
                      x="0"
                      y="-12"
                      width={badgeW}
                      height="23"
                      rx="11.5"
                      fill="rgb(9 13 22 / 94%)"
                      stroke={bloodFill(activeStation.bloodState)}
                      strokeWidth="1.3"
                    />
                    <circle cx="13" cy="-0.5" r="4.5" fill={bloodFill(activeStation.bloodState)} />
                    <text x="24" y="3.6" className="svg-rbc-caption">
                      {badgeText}
                    </text>
                  </g>
                );
              })()}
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

      {/* 模块 3：“血管连接辨析”交互面板：一根错线、一次点选 */}
      {tab === "sketch" && (
        <div className="diagram-game-panel" role="region" aria-label="血管连接辨析互动面板">
          <div className="diagram-game-head">
            <div>
              <p className="diagram-card-eyebrow">
                {sketchFixed ? "纠错完成" : "单步纠错 · 点选正确去向"}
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
                  第 {idx + 1} 张
                </button>
              ))}
            </div>
          </div>

          {!sketchFixed ? (
            <>
              <p className="diagram-game-desc">{sketchCase.wrongDescription}</p>
              <p className="diagram-game-hint">
                黄色虚线就是接错的那一根。点图中的发光圆点，或直接点下面的目标。
              </p>
              <div className="diagram-node-pills" role="group" aria-label="选择正确连接目标">
                {sketchChoices.map((choice) => (
                  <button
                    key={choice.id}
                    type="button"
                    className="diagram-pill"
                    onClick={() => handleSketchNodePick(choice.id)}
                  >
                    接到 {choice.label}
                  </button>
                ))}
              </div>
              <div className="diagram-game-actions">
                <button
                  type="button"
                  className="diagram-btn"
                  onClick={() => onInspect3D(sketchCase.evidenceFocus, sketchCase.evidenceParts)}
                >
                  去 3D 心脏核对
                </button>
              </div>
              {sketchFeedback && (
                <p className="diagram-feedback" role="status">
                  {sketchFeedback}
                </p>
              )}
            </>
          ) : (
            <div className="diagram-sketch-success">
              <p className="diagram-feedback is-ok" role="status">
                接对了！{sketchCase.successSummary}
              </p>
              <div className="diagram-game-actions">
                <button
                  type="button"
                  className="diagram-btn"
                  onClick={() => onInspect3D(sketchCase.evidenceFocus, sketchCase.evidenceParts)}
                >
                  去 3D 看正确接口
                </button>
                <button
                  type="button"
                  className="diagram-btn is-accent"
                  onClick={() => resetSketch((sketchCaseIndex + 1) % SKETCH_CASES.length)}
                >
                  换一张再练
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 模块 4：跟着一个氧分子走，三步操作 */}
      {tab === "oxygen" && (
        <div className="diagram-game-panel" role="region" aria-label="气体交换与氧运输互动面板">
          <p className="diagram-card-eyebrow">跟着一个氧分子走</p>
          <h3>从肺到小腿肌肉：O₂ 上车、下车，红细胞继续回心</h3>

          <ol className="oxygen-steps">
            <li className={`oxygen-step${oxygenLoaded ? " is-done" : ""}`}>
              <div className="oxygen-step-head">
                <span>1</span>
                <h4>在肺：把 O₂ 装进红细胞</h4>
              </div>
              <p>肺泡里的 O₂ 穿过薄薄的呼吸膜，结合到红细胞的血红蛋白上。</p>
              <button
                type="button"
                className="diagram-btn is-accent"
                aria-pressed={oxygenLoaded}
                onClick={() => setOxygenLoaded(true)}
              >
                {oxygenLoaded ? "✓ O₂ 已上车（变成含氧较高的血）" : "把 O₂ 装进毛细血管红细胞"}
              </button>
            </li>

            <li className={`oxygen-step${muscleOxygen ? " is-done" : ""}`}>
              <div className="oxygen-step-head">
                <span>2</span>
                <h4>在组织：O₂ 在哪里下车？</h4>
              </div>
              <p>红细胞随血流到达小腿肌肉的毛细血管。氧分子应该去哪里？</p>
              <div className="oxygen-btn-group">
                <button
                  type="button"
                  aria-pressed={muscleOxygen === "muscle"}
                  disabled={!oxygenLoaded}
                  onClick={() => setMuscleOxygen("muscle")}
                >
                  穿过血管壁，进入肌肉细胞供能
                </button>
                <button
                  type="button"
                  aria-pressed={muscleOxygen === "vein"}
                  disabled={!oxygenLoaded}
                  onClick={() => setMuscleOxygen("vein")}
                >
                  留在血管里，跟着血回右心房
                </button>
              </div>
              {muscleOxygen && (
                <p
                  className={`diagram-feedback${muscleOxygen === "muscle" ? " is-ok" : ""}`}
                  role="status"
                >
                  {muscleOxygen === "muscle"
                    ? "对了：O₂ 扩散进肌肉细胞，参与细胞呼吸供能。"
                    : "再想一步：O₂ 的任务是在组织里交给细胞，不会原样坐回心脏。"}
                </p>
              )}
            </li>

            <li className={`oxygen-step${muscleRbc ? " is-done" : ""}`}>
              <div className="oxygen-step-head">
                <span>3</span>
                <h4>红细胞和 CO₂：接下来去哪？</h4>
              </div>
              <p>卸下 O₂、带上 CO₂ 的红细胞，本身要往哪里走？</p>
              <div className="oxygen-btn-group">
                <button
                  type="button"
                  aria-pressed={muscleRbc === "vein"}
                  disabled={!muscleOxygen}
                  onClick={() => setMuscleRbc("vein")}
                >
                  留在血管，经腔静脉回右心房
                </button>
                <button
                  type="button"
                  aria-pressed={muscleRbc === "muscle"}
                  disabled={!muscleOxygen}
                  onClick={() => setMuscleRbc("muscle")}
                >
                  钻出血管，住进肌肉细胞
                </button>
              </div>
              {muscleRbc && (
                <p
                  className={`diagram-feedback${muscleCheck.correct ? " is-ok" : ""}`}
                  role="status"
                >
                  {muscleCheck.correct
                    ? "完整走通一圈：O₂ 进肌肉供能；红细胞带着 CO₂ 经上/下腔静脉回到右心房。"
                    : "红细胞是运输工具，完成任务后仍留在血管里回心。"}
                </p>
              )}
            </li>
          </ol>
        </div>
      )}
    </div>
  );
}

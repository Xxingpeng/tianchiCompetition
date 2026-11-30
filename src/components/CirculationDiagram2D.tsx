import { useEffect, useRef, useState } from "react";
import type { ChamberPhaseId } from "../data/chambers";
import { RBC_STATIONS, type BloodState, type CirculationTab } from "../data/circulationLoop";
import { DEOXY_BLOOD, OXY_BLOOD, type SceneFocus } from "../data/heartScene";
import { UiIcon } from "./UiIcon";

interface Props {
  tab: CirculationTab;
  phaseId: ChamberPhaseId;
  focus: SceneFocus;
  stationIndex: number;
  onSelectStation: (index: number) => void;
  regurgitation: boolean;
  compact?: boolean;
}

function bloodFill(state: BloodState): string {
  if (state === "oxy") return OXY_BLOOD;
  if (state === "oxygenating") return "#d96b8a";
  if (state === "deoxygenating") return "#7a6fa8";
  return DEOXY_BLOOD;
}

/** 一圈闭环：全身 → 腔静脉 → 右心 → 肺动脉 → 肺泡 → 肺静脉 → 左心 → 主动脉 → 全身。 */
const OXYGEN_LOOP_PATH = [
  "M 290 388",
  "C 180 388 92 352 92 260",
  "L 92 170",
  "Q 92 158 160 164",
  "L 210 164",
  "L 210 238",
  "L 232 256",
  "C 244 264 252 260 262 248",
  "C 282 236 286 196 292 158",
  "Q 296 120 290 104",
  "L 380 104",
  "Q 380 92 470 104",
  "C 472 128 474 152 500 168",
  "L 550 168",
  "L 550 238",
  "L 572 256",
  "C 584 264 594 260 604 250",
  "C 644 262 668 300 668 350",
  "L 668 388",
  "Q 668 402 470 394",
  "L 290 388",
  "Z",
].join(" ");

const OXYGEN_LAP_MS = 24_000;

const OXYGEN_PHASES: readonly { from: number; text: string }[] = [
  { from: 0, text: "从全身组织出发：血液里 CO₂ 多、O₂ 少，沿上、下腔静脉回右心。" },
  { from: 0.25, text: "穿过右心房与三尖瓣，进入右心室。" },
  { from: 0.36, text: "右心室收缩，推开肺动脉瓣，沿肺动脉奔向肺。" },
  { from: 0.43, text: "到肺泡啦：CO₂ 呼出，O₂ 装进红细胞，血液变成鲜红。" },
  { from: 0.53, text: "经肺静脉回到左心房，再穿过二尖瓣进入左心室。" },
  { from: 0.68, text: "左心室发力射血，冲上升主动脉，奔向全身。" },
  { from: 0.77, text: "沿主动脉抵达小腿肌肉的毛细血管。" },
  { from: 0.89, text: "O₂ 下车进入肌肉细胞供能，带上 CO₂ 的血变暗，准备下一圈。" },
];

function oxygenPhaseAt(progress: number): { from: number; text: string } {
  let phase = OXYGEN_PHASES[0]!;
  for (const item of OXYGEN_PHASES) if (progress >= item.from) phase = item;
  return phase;
}

function mixHex(from: string, to: string, t: number): string {
  const a = parseInt(from.slice(1), 16);
  const b = parseInt(to.slice(1), 16);
  const ratio = Math.max(0, Math.min(1, t));
  const channel = (shift: number): string => {
    const av = (a >> shift) & 0xff;
    const bv = (b >> shift) & 0xff;
    return Math.round(av + (bv - av) * ratio)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(16)}${channel(8)}${channel(0)}`;
}

function oxygenBloodColor(progress: number): string {
  if (progress < 0.42) return DEOXY_BLOOD;
  if (progress < 0.53) return mixHex(DEOXY_BLOOD, OXY_BLOOD, (progress - 0.42) / 0.11);
  if (progress < 0.86) return OXY_BLOOD;
  if (progress < 0.96) return mixHex(OXY_BLOOD, DEOXY_BLOOD, (progress - 0.86) / 0.1);
  return DEOXY_BLOOD;
}

function prefersReducedMotion(): boolean {
  return Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
}

/**
 * 2D SVG 双循环拓扑视图：
 * 1) 一条环形主回路，按“右心 → 肺 → 左心 → 全身 → 右心”单向阅读；
 * 2) 与 3D 心脏按“画面左=患者右心、画面右=患者左心”同向排布并实时联动；
 * 3) 氧气角色沿着同一条闭环跑完整圈，速度可调，血氧颜色随行程变化。
 */
export function CirculationDiagram2D({
  tab,
  phaseId,
  focus,
  stationIndex,
  onSelectStation,
  regurgitation,
  compact = false,
}: Props) {
  const [o2Speed, setO2Speed] = useState(1);
  const [o2Playing, setO2Playing] = useState(() => !prefersReducedMotion());
  const o2PathRef = useRef<SVGPathElement>(null);
  const o2TrailRef = useRef<SVGPathElement>(null);
  const o2TravelerRef = useRef<SVGGElement>(null);
  const o2BodyRef = useRef<SVGCircleElement>(null);
  const o2CaptionRef = useRef<HTMLParagraphElement>(null);
  const o2SpeedRef = useRef(o2Speed);
  const o2PlayingRef = useRef(o2Playing);
  const o2ProgressRef = useRef(0);

  const activeStation = RBC_STATIONS[stationIndex] ?? RBC_STATIONS[0]!;

  const oxyColor = OXY_BLOOD;
  const deoxyColor = DEOXY_BLOOD;
  const chambersContracting = tab === "heartbeat" && phaseId === "eject";
  const atriaContracting = tab === "heartbeat" && phaseId === "atrial";

  useEffect(() => {
    if (tab !== "oxygen") return;
    const path = o2PathRef.current;
    const trail = o2TrailRef.current;
    const traveler = o2TravelerRef.current;
    const body = o2BodyRef.current;
    const caption = o2CaptionRef.current;
    if (!path || !trail || !traveler || !body || !caption) return;
    const total = typeof path.getTotalLength === "function" ? path.getTotalLength() : 0;
    if (total > 0) {
      trail.setAttribute("stroke-dasharray", String(total));
      trail.setAttribute("stroke-dashoffset", String(total * (1 - o2ProgressRef.current)));
    }
    caption.textContent = oxygenPhaseAt(o2ProgressRef.current).text;

    let frame = 0;
    let last = performance.now();
    const tick = (now: number): void => {
      const delta = Math.min(64, now - last);
      last = now;
      if (o2PlayingRef.current) {
        o2ProgressRef.current =
          (o2ProgressRef.current + (delta * o2SpeedRef.current) / OXYGEN_LAP_MS) % 1;
      }
      const progress = o2ProgressRef.current;
      if (total > 0) {
        const point = path.getPointAtLength(total * progress);
        traveler.setAttribute(
          "transform",
          `translate(${point.x.toFixed(2)} ${point.y.toFixed(2)})`,
        );
        trail.setAttribute("stroke-dashoffset", String(total * (1 - progress)));
      }
      const phase = oxygenPhaseAt(progress);
      if (caption.textContent !== phase.text) caption.textContent = phase.text;
      const color = oxygenBloodColor(progress);
      if (body.getAttribute("fill") !== color) body.setAttribute("fill", color);
      frame = requestAnimationFrame(tick);
    };
    if (typeof requestAnimationFrame === "function") frame = requestAnimationFrame(tick);
    return () => {
      if (frame) cancelAnimationFrame(frame);
    };
  }, [tab]);

  function toggleOxygen(): void {
    setO2Playing((playing) => {
      o2PlayingRef.current = !playing;
      return !playing;
    });
  }

  function restartOxygen(): void {
    o2ProgressRef.current = 0;
    o2PlayingRef.current = true;
    setO2Playing(true);
  }

  function changeOxygenSpeed(value: number): void {
    o2SpeedRef.current = value;
    setO2Speed(value);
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
                const major = [0, 2, 4, 5, 6, 7, 9, 11].includes(idx);
                if (!major && !isActive) return null;
                return (
                  <g
                    key={station.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`跳到第 ${station.stepNumber} 站：${station.name}`}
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

          {/* 氧气探险：一条同路闭环 + 会跑会变色的 O₂ 角色 */}
          {tab === "oxygen" && (
            <g className="svg-o2-layer">
              <path
                d={OXYGEN_LOOP_PATH}
                fill="none"
                stroke="rgb(255 255 255 / 10%)"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray="2 12"
              />
              <path ref={o2PathRef} d={OXYGEN_LOOP_PATH} fill="none" stroke="none" />
              <path
                ref={o2TrailRef}
                d={OXYGEN_LOOP_PATH}
                fill="none"
                stroke="#ffa07c"
                strokeWidth="4.5"
                strokeLinecap="round"
                opacity="0.5"
              />
              <g
                ref={o2TravelerRef}
                role="img"
                aria-label="氧气分子角色 O₂ 正沿血液循环路线前进"
                transform="translate(290 388)"
              >
                <g transform="scale(1.35)">
                  <ellipse cx="0" cy="18" rx="12" ry="4" fill="rgb(0 0 0 / 32%)" />
                  <circle r="18" fill="#ff8a7a" opacity="0.16" />
                  <circle
                    ref={o2BodyRef}
                    r="13"
                    fill={deoxyColor}
                    stroke="#ffffff"
                    strokeWidth="2"
                  />
                  <ellipse cx="-4.4" cy="-2" rx="3.1" ry="3.8" fill="#ffffff" />
                  <ellipse cx="4.4" cy="-2" rx="3.1" ry="3.8" fill="#ffffff" />
                  <circle cx="-4" cy="-1.4" r="1.55" fill="#241118" />
                  <circle cx="4.8" cy="-1.4" r="1.55" fill="#241118" />
                  <circle cx="-3.4" cy="-2.5" r="0.55" fill="#ffffff" />
                  <circle cx="5.4" cy="-2.5" r="0.55" fill="#ffffff" />
                  <path
                    d="M -3.4 5.2 Q 0 8.2 3.4 5.2"
                    fill="none"
                    stroke="#5b1620"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                  <circle cx="-8.6" cy="3.4" r="1.9" fill="#ff9db0" opacity="0.55" />
                  <circle cx="8.6" cy="3.4" r="1.9" fill="#ff9db0" opacity="0.55" />
                  <g transform="translate(0 -27)">
                    <rect
                      x="-15"
                      y="-9.5"
                      width="30"
                      height="15"
                      rx="7.5"
                      fill="rgb(9 13 22 / 92%)"
                      stroke="#ffb4a2"
                      strokeWidth="1"
                    />
                    <text x="0" y="2.6" textAnchor="middle" className="svg-o2-badge">
                      O₂
                    </text>
                  </g>
                </g>
              </g>
            </g>
          )}
        </svg>
      </div>

      {/* 氧气探险控制台：弧线图标 + 圆角速度条，胶囊按钮 */}
      {tab === "oxygen" && (
        <div
          className="diagram-game-panel oxygen-panel"
          role="region"
          aria-label="跟着氧气去探险互动面板"
        >
          <div className="oxygen-head">
            <div>
              <p className="diagram-card-eyebrow">氧气角色 · 闭环一圈</p>
              <h3>跟着氧气去探险</h3>
            </div>
            <div className="oxygen-head-actions">
              <button
                type="button"
                className="diagram-btn is-accent"
                aria-pressed={o2Playing}
                onClick={toggleOxygen}
              >
                <UiIcon name={o2Playing ? "pause" : "play"} /> {o2Playing ? "暂停探险" : "继续探险"}
              </button>
              <button type="button" className="diagram-btn" onClick={restartOxygen}>
                <UiIcon name="restart" /> 重新出发
              </button>
            </div>
          </div>
          <p className="oxygen-caption" role="status" ref={o2CaptionRef} />
          <div className="oxygen-controls">
            <label className="oxygen-speed">
              <span>探险速度</span>
              <input
                type="range"
                min={0.5}
                max={3}
                step={0.5}
                value={o2Speed}
                aria-label="氧气探险速度"
                onChange={(event) => changeOxygenSpeed(Number(event.target.value))}
              />
              <output>{o2Speed}×</output>
            </label>
            <p className="oxygen-tip">
              蓝色 = 含氧较低，鲜红 = 含氧较高；O₂ 在肺泡装上，在肌肉卸下。
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

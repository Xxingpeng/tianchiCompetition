import { useEffect, useMemo, useRef, useState } from "react";
import { ctBaseUrl, ctOverlayUrl, ctSlice, ctWindow, formatSliceLayer } from "../data/ct";
import { VENTRICLE_THICKNESS_NOTE } from "../data/flow";
import type { CtManifest, StructureRecord } from "../types";
import { UiIcon } from "./UiIcon";

interface Props {
  ct: CtManifest;
  structures: StructureRecord[];
  structure: StructureRecord;
  index: number;
  windowId: string;
  onIndex: (index: number) => void;
  onWindow: (windowId: string) => void;
  onSelect: (id: string) => void;
}

export function CtViewer({
  ct,
  structures,
  structure,
  index,
  windowId,
  onIndex,
  onWindow,
  onSelect,
}: Props) {
  const [highlight, setHighlight] = useState(true);
  const stackRef = useRef<HTMLDivElement>(null);
  const slice = ctSlice(ct, index);
  const window = ctWindow(ct, windowId);
  const selectedEntry = slice?.structures.find((entry) => entry.id === structure.id);
  const best = ct.best_slice[structure.id];
  const colorById = new Map(structures.map((item) => [item.id, item.color]));
  const presentIds = new Set(slice?.structures.map((entry) => entry.id) ?? []);
  const last = ct.slice_count - 1;
  const layer = formatSliceLayer(index);
  const showThicknessNote =
    structure.id === "lv" || structure.id === "rv" || structure.id === "myo";
  const baseSrc = ctBaseUrl(ct, index, windowId);

  // 计算 96 层整体心脏体素密度归一化高度，方便用户一眼看出心脏集中在哪些层号。
  const densityBars = useMemo(() => {
    const maxVoxels = Math.max(1, ...ct.slices.map((s) => s.voxels));
    return ct.slices.map((s) => ({
      index: s.index,
      ratio: s.voxels > 0 ? Math.max(0.12, s.voxels / maxVoxels) : 0,
    }));
  }, [ct.slices]);

  // 换窗/换层时新图可能还没解码完；记录已载入的 src，避免出现一帧纯黑底。
  const [loadedSrcs, setLoadedSrcs] = useState<ReadonlySet<string>>(() => new Set());
  const markLoaded = (src: string) =>
    setLoadedSrcs((prev) => (prev.has(src) ? prev : new Set(prev).add(src)));

  // 预取同层的所有窗预设：切换窗时直接命中浏览器缓存，不再等网络。
  useEffect(() => {
    let cancelled = false;
    for (const item of ct.windows) {
      const src = ctBaseUrl(ct, index, item.id);
      const image = new Image();
      image.onload = () => {
        if (!cancelled) markLoaded(src);
      };
      image.src = src;
    }
    return () => {
      cancelled = true;
    };
  }, [ct, index]);

  // React 19 在根节点把 wheel 注册为 passive，只能用原生 listener 才能 preventDefault。
  useEffect(() => {
    const node = stackRef.current;
    if (!node) return;
    function onWheel(event: WheelEvent): void {
      if (event.deltaY === 0) return;
      event.preventDefault();
      const next = event.deltaY > 0 ? Math.min(last, index + 1) : Math.max(0, index - 1);
      if (next !== index) onIndex(next);
    }
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [index, last, onIndex]);

  const baseLoaded = loadedSrcs.has(baseSrc);
  if (!window) return null;

  return (
    <section className="ct-viewer" aria-labelledby="ct-heading">
      <div className="panel-head">
        <div>
          <h3 id="ct-heading">CT 轴位阅片 · 逐层对照</h3>
          <p className="ct-note">{ct.note}</p>
        </div>
        <div className="ct-windows" role="group" aria-label="窗预设">
          {ct.windows.map((item) => (
            <button
              key={item.id}
              type="button"
              className="ct-window"
              aria-pressed={item.id === window.id}
              onClick={() => onWindow(item.id)}
            >
              {item.name}
              <span>
                WW {item.width} / WL {item.level}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="ct-layout">
        <div className="ct-visual">
          <div className="ct-stack" ref={stackRef}>
            {!baseLoaded && <span className="ct-skeleton" />}
            <img
              className="ct-base"
              data-loaded={baseLoaded}
              src={baseSrc}
              alt={`伪 CT 轴位第 ${layer} 层，${window.name}。示意灰度图，不是真实病例影像。`}
              width={ct.image_size[0]}
              height={ct.image_size[1]}
              onLoad={() => markLoaded(baseSrc)}
            />
            {!baseLoaded && (
              <span className="ct-loading" role="status">
                正在载入第 {layer} 层 {window.name}…
              </span>
            )}
            {highlight && selectedEntry && (
              <img
                className="ct-overlay"
                src={ctOverlayUrl(ct, structure.id, index)}
                alt=""
                aria-hidden="true"
                width={ct.image_size[0]}
                height={ct.image_size[1]}
              />
            )}
            <span className="slice-crosshair" aria-hidden="true" />
            <span className="slice-axis is-top" aria-hidden="true">
              A
            </span>
            <span className="slice-axis is-bottom" aria-hidden="true">
              P
            </span>
            <span className="slice-axis is-left" aria-hidden="true">
              R
            </span>
            <span className="slice-axis is-right" aria-hidden="true">
              L
            </span>
          </div>

          <div className="ct-scrubber">
            <div className="ct-scrubber-head">
              <label className="ct-slider-label" htmlFor="ct-slice">
                轴位层
              </label>
              <p className="ct-layer" aria-live="polite">
                第 {layer} / {ct.slice_count} 层 · 本层标注 {slice?.voxels ?? 0} 体素
              </p>
            </div>

            <div className="ct-density-bar" aria-hidden="true" title="心脏各层标注体素分布">
              {densityBars.map((bar) => (
                <span
                  key={bar.index}
                  className={bar.index === index ? "is-current" : undefined}
                  style={{ height: `${Math.round(bar.ratio * 100)}%` }}
                />
              ))}
            </div>

            <div className="ct-slider-row">
              <button
                type="button"
                className="ct-step"
                aria-label="上一层"
                disabled={index <= 0}
                onClick={() => onIndex(index - 1)}
              >
                <UiIcon name="chevron-left" />
              </button>
              <input
                id="ct-slice"
                className="ct-slider"
                type="range"
                min={0}
                max={last}
                value={index}
                aria-valuetext={`第 ${layer} 层，共 ${ct.slice_count} 层`}
                onChange={(event) => onIndex(Number(event.target.value))}
              />
              <button
                type="button"
                className="ct-step"
                aria-label="下一层"
                disabled={index >= last}
                onClick={() => onIndex(index + 1)}
              >
                <UiIcon name="chevron-right" />
              </button>
            </div>
            <p className="ct-orientation">
              上=前(A) · 下=后(P) · 左=患者右(R) · 右=患者左(L) · 图片区滚轮可切层
            </p>
          </div>
        </div>

        <div className="ct-controls">
          <div className="ct-card">
            <div className="ct-card-head">
              <span
                className="swatch"
                style={{ backgroundColor: structure.color }}
                aria-hidden="true"
              />
              <strong>{structure.name}</strong>
              <p className="ct-selected">
                {selectedEntry
                  ? `${structure.name}：本层 ${selectedEntry.voxels} 体素。`
                  : `${structure.name}：本层未见标注。`}
              </p>
            </div>

            <div className="ct-options">
              <label className="highlight-toggle">
                <input
                  type="checkbox"
                  checked={highlight}
                  onChange={(event) => setHighlight(event.target.checked)}
                />
                叠加所选结构高亮
              </label>
              {typeof best === "number" && (
                <button
                  type="button"
                  className="ct-jump"
                  onClick={() => onIndex(best)}
                  disabled={index === best}
                >
                  跳到{structure.name}最密层（第 {formatSliceLayer(best)} 层）
                </button>
              )}
            </div>

            {showThicknessNote && <p className="ct-compare">{VENTRICLE_THICKNESS_NOTE}</p>}
          </div>

          <div className="ct-card ct-card-list">
            <h4 className="ct-list-title">本层可见结构</h4>
            {slice && slice.structures.length > 0 ? (
              <ul className="ct-structures">
                {slice.structures.map((entry) => (
                  <li key={entry.id}>
                    <button
                      type="button"
                      className="ct-structure"
                      aria-pressed={entry.id === structure.id}
                      onClick={() => onSelect(entry.id)}
                    >
                      <span
                        className="swatch"
                        style={{ backgroundColor: colorById.get(entry.id) ?? "#777" }}
                        aria-hidden="true"
                      />
                      <span>{entry.name}</span>
                      <span className="ct-voxels num">{entry.voxels} 体素</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ct-empty">本层没有标注结构，拖动滑块或点下方结构直达最密层看看。</p>
            )}
          </div>
        </div>
      </div>

      <section className="ct-atlas" aria-label="全部结构快速定位">
        <div className="ct-atlas-head">
          <h4>解剖结构快速定位</h4>
          <span>点击任一结构直接切到它最清晰的最密层</span>
        </div>
        <ul className="ct-atlas-grid">
          {structures.map((item) => {
            const bestSlice = ct.best_slice[item.id];
            const isSelected = item.id === structure.id;
            const isPresent = presentIds.has(item.id);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className={`ct-atlas-item${isSelected ? " is-selected" : ""}${isPresent ? " is-present" : ""}`}
                  onClick={() => {
                    onSelect(item.id);
                    if (typeof bestSlice === "number") onIndex(bestSlice);
                  }}
                >
                  <span
                    className="swatch"
                    style={{ backgroundColor: item.color }}
                    aria-hidden="true"
                  />
                  <span className="ct-atlas-name">{item.name}</span>
                  <span className="ct-atlas-meta num">
                    {typeof bestSlice === "number" ? `第 ${formatSliceLayer(bestSlice)} 层` : "—"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </section>
  );
}

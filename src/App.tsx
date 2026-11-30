import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { AssistantPanel } from "./components/AssistantPanel";
import { CirculationDemo } from "./components/CirculationDemo";
import { CtViewer } from "./components/CtViewer";
import { InfoCard } from "./components/InfoCard";
import { QuizModal } from "./components/QuizModal";
import { SceneErrorBoundary } from "./components/SceneErrorBoundary";
import { TriView } from "./components/TriView";
import { UiIcon } from "./components/UiIcon";
import { CatalogError, loadCatalog, selectableStructures } from "./data/catalog";
import type { CirculationTab, QuizSource } from "./data/circulationLoop";
import { buildCtContext } from "./data/ct";
import { resolveStructureColor, type ColorTheme } from "./data/palettes";
import type { Catalog, StructureRecord } from "./types";
import "./styles.css";
import "./circulation.css";

// Three.js 有 600 多 KB，只有真正看 3D 时才需要，所以按需加载，首屏 JS 保持在 200 多 KB。
const HeartModel = lazy(() =>
  import("./components/HeartModel").then((module) => ({ default: module.HeartModel })),
);

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string; problems: string[] }
  | { kind: "ready"; catalog: Catalog };

export function App() {
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    loadCatalog()
      .then((catalog) => {
        if (!cancelled) setState({ kind: "ready", catalog });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setState({
          kind: "error",
          message: error instanceof Error ? error.message : String(error),
          problems: error instanceof CatalogError ? error.problems : [],
        });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        跳到主要内容
      </a>
      <header className="site-header">
        <h1>解剖智绘</h1>
      </header>

      <main id="main" className="scene-main">
        {state.kind === "loading" && <p role="status">正在载入结构目录…</p>}

        {state.kind === "error" && (
          <div role="alert">
            <h2>目录载入失败</h2>
            <p>{state.message}</p>
            {state.problems.length > 0 && (
              <ul>
                {state.problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {state.kind === "ready" && <Browser catalog={state.catalog} />}
      </main>

      <footer className="site-footer">
        {state.kind === "ready" && (
          <ul className="notices">
            {state.catalog.notices
              .filter((notice) => !notice.includes("BodyParts3D"))
              .map((notice) => (
                <li key={notice}>{notice}</li>
              ))}
          </ul>
        )}
      </footer>
    </div>
  );
}

const COLOR_THEME_KEY = "anatomy-sketch-color-theme";

function savedColorTheme(): ColorTheme {
  try {
    const raw = localStorage.getItem(COLOR_THEME_KEY);
    if (raw === "teaching" || raw === "medical") return raw;
  } catch {
    // 存储不可用时默认医学写实色。
  }
  return "medical";
}

function Browser({ catalog }: { catalog: Catalog }) {
  const rawStructures = useMemo(() => selectableStructures(catalog), [catalog]);
  const [colorTheme, setColorTheme] = useState<ColorTheme>(savedColorTheme);
  const structures = useMemo(
    () =>
      rawStructures.map((s) => ({
        ...s,
        color: resolveStructureColor(s, colorTheme),
      })),
    [rawStructures, colorTheme],
  );
  const availableIds = useMemo(() => new Set(structures.map((s) => s.id)), [structures]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredDockId, setHoveredDockId] = useState<string | null>(null);
  const [everSelected, setEverSelected] = useState(false);
  const [triOpen, setTriOpen] = useState(true);
  const [ctOpen, setCtOpen] = useState(false);
  const [circOpen, setCircOpen] = useState(false);
  const [circInitialTab, setCircInitialTab] = useState<CirculationTab>("heartbeat");
  const [quizOpen, setQuizOpen] = useState(false);
  const ctCloseRef = useRef<HTMLButtonElement>(null);
  const lastFocusRef = useRef<HTMLElement | null>(null);
  const selected = structures.find((s) => s.id === selectedId) ?? null;
  const ct = catalog.ct;
  // 授权说明挪到展签底部，像美术馆的「藏品来源」；页脚只留用途声明。
  const attribution = catalog.notices.find((notice) => notice.includes("BodyParts3D")) ?? null;
  const [ctIndex, setCtIndex] = useState(() => {
    const first = structures[0]?.id;
    return ct && first ? (ct.best_slice[first] ?? 0) : 0;
  });
  const [ctWindowId, setCtWindowId] = useState(() => ct?.default_window ?? "mediastinal");
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantPrefill, setAssistantPrefill] = useState<{
    text: string;
    token: number;
  } | null>(null);
  const prefillSeq = useRef(0);
  const [assistantWidth, setAssistantWidth] = useState<number | null>(null);
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const [dockQuery, setDockQuery] = useState("");
  const [megaOpen, setMegaOpen] = useState(false);
  const megaRef = useRef<HTMLDivElement>(null);
  const megaTriggerRef = useRef<HTMLButtonElement>(null);
  const [turn, setTurn] = useState<{ id: string; token: number } | null>(null);
  const turnTokenRef = useRef(0);
  const composingRef = useRef(false);

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // 巨型导航：点空白处收起；Esc 优先收菜单，不连带退出结构详情。
  useEffect(() => {
    if (!megaOpen) return;
    function onPointerDown(event: PointerEvent): void {
      if (megaRef.current && !megaRef.current.contains(event.target as Node)) {
        setMegaOpen(false);
      }
    }
    function onKey(event: KeyboardEvent): void {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setMegaOpen(false);
      megaTriggerRef.current?.focus();
    }
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [megaOpen]);

  const megaMatches = useMemo(() => {
    const needle = dockQuery.trim().toLowerCase();
    if (!needle) return structures;
    if (/^\d$/.test(needle)) {
      return structures.filter((structure) => structure.label === Number(needle));
    }
    return structures.filter(
      (structure) =>
        structure.name.toLowerCase().includes(needle) ||
        structure.en_name.toLowerCase().includes(needle),
    );
  }, [structures, dockQuery]);

  // 小心与信息卡并排：宽屏时把信息卡让到小心左侧；放不下时收回信息卡，避免互相遮挡。
  // 除小心自身宽度外，还要留出信息卡（24rem）和一块可看的心脏（约 30rem）。
  const assistantShift = assistantOpen && (assistantWidth ?? 480) + 860 <= viewportWidth;

  function selectStructure(id: string, keepCtLayer = false, syncQuery = true): void {
    setSelectedId(id);
    setEverSelected(true);
    const picked = structures.find((structure) => structure.id === id);
    // 从名称搜索选中时保留用户输入，避免把刚打进框里的字覆盖成编号。
    if (picked && syncQuery) setDockQuery(String(picked.label));
    if (!keepCtLayer && ct) {
      const best = ct.best_slice[id];
      if (typeof best === "number") setCtIndex(best);
    }
  }

  function toggleColorTheme(): void {
    setColorTheme((current) => {
      const next: ColorTheme = current === "medical" ? "teaching" : "medical";
      try {
        localStorage.setItem(COLOR_THEME_KEY, next);
      } catch {
        // 忽略本地存储写入异常
      }
      return next;
    });
  }

  function askAssistantWith(text: string): void {
    setQuizOpen(false);
    prefillSeq.current += 1;
    setAssistantPrefill({ text, token: prefillSeq.current });
  }

  function openQuizSource(source: QuizSource): void {
    setQuizOpen(false);
    if (source.kind === "demo") {
      openCirculation(source.tab);
      return;
    }
    if (source.kind === "structure") {
      selectStructure(source.id);
      return;
    }
    if (!selectedId) {
      const fallback = structures.find((structure) => structure.id === "myo") ?? structures[0];
      if (fallback) selectStructure(fallback.id);
    }
    setCtWindowId(source.windowId);
    setCtOpen(true);
  }

  function openCirculation(tab: CirculationTab = "heartbeat"): void {
    setCircInitialTab(tab);
    setCircOpen(true);
  }

  function openCt(): void {
    if (!selected) {
      const first = structures[0];
      if (!first) return;
      selectStructure(first.id);
    }
    setCtOpen(true);
  }

  /** 从展签或搜索框点选：除了选中，还让 3D 把该部件转到正面并打光。 */
  function selectFromIndex(id: string, syncQuery = true): void {
    turnTokenRef.current += 1;
    setTurn({ id, token: turnTokenRef.current });
    selectStructure(id, false, syncQuery);
  }

  /** 横线搜索框：单个数字按冻结编号直选，其余按中文名/英文名包含匹配。 */
  function searchDock(value: string): void {
    setDockQuery(value);
    const trimmed = value.trim();
    if (!trimmed) return;
    if (/^\d$/.test(trimmed)) {
      const match = structures.find((structure) => structure.label === Number(trimmed));
      if (match) selectFromIndex(match.id, false);
      return;
    }
    const needle = trimmed.toLowerCase();
    const exact = structures.find(
      (structure) =>
        structure.name.toLowerCase() === needle || structure.en_name.toLowerCase() === needle,
    );
    const match =
      exact ??
      structures.find(
        (structure) =>
          structure.name.toLowerCase().includes(needle) ||
          structure.en_name.toLowerCase().includes(needle),
      );
    if (match) selectFromIndex(match.id, false);
  }

  function closeDetail(): void {
    setSelectedId(null);
    setDockQuery("");
    setCtOpen(false);
    setTriOpen(true);
  }

  const ctContext = useMemo(
    () => (ct && selected ? buildCtContext(ct, ctIndex, ctWindowId, selected) : null),
    [ct, ctIndex, ctWindowId, selected],
  );

  useEffect(() => {
    if (catalog.excluded.length > 0) {
      console.warn(
        "目录中被排除的结构（几何或许可不达标）：",
        catalog.excluded.map((e) => `${e.id}：${e.reason}`),
      );
    }
  }, [catalog]);

  useEffect(() => {
    if (!selected || ctOpen || circOpen || quizOpen) return;
    function onKey(event: KeyboardEvent): void {
      if (event.key === "Escape") closeDetail();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, ctOpen, circOpen, quizOpen]);

  useEffect(() => {
    if (!ctOpen) return;
    lastFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timer = window.setTimeout(() => ctCloseRef.current?.focus(), 0);
    function onKey(event: KeyboardEvent): void {
      if (event.key === "Escape") setCtOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
      lastFocusRef.current?.focus();
    };
  }, [ctOpen]);

  return (
    <div
      className={`scene-shell${selected ? " has-detail" : ""}${ctOpen ? " ct-open" : ""}${
        assistantOpen ? " assistant-open" : ""
      }${assistantOpen ? (assistantShift ? " assistant-shift" : " assistant-hide") : ""}`}
      style={
        {
          "--assistant-live-width": `${assistantWidth ?? 480}px`,
        } as CSSProperties
      }
    >
      <section className="scene-heart" aria-label="心脏三维模型">
        {!circOpen && (
          <SceneErrorBoundary
            fallback={(error, reset) => (
              <section className="heart-viewer">
                <h2>心脏整体形态</h2>
                <p role="status" className="heart-status">
                  3D 视图加载中断（{error.message}），
                  <button type="button" onClick={reset}>
                    点此重试
                  </button>
                </p>
              </section>
            )}
          >
            <Suspense
              fallback={
                <section className="heart-viewer">
                  <h2>心脏整体形态</h2>
                  <p role="status">正在准备 3D 视图…</p>
                </section>
              }
            >
              <HeartModel
                structures={structures}
                selectedId={selectedId}
                hintDismissed={everSelected}
                turn={turn}
                externalHoveredId={hoveredDockId}
                colorTheme={colorTheme}
                onToggleTheme={toggleColorTheme}
                layoutKey={`${selectedId !== null ? 1 : 0}:${ctOpen ? 1 : 0}:${assistantOpen ? 1 : 0}`}
                overlayActive={ctOpen}
                onSelect={(structure) => selectFromIndex(structure.id)}
              />
            </Suspense>
          </SceneErrorBoundary>
        )}
      </section>

      <div
        ref={megaRef}
        className={`mega-nav${megaOpen ? " is-open" : ""}`}
        onPointerEnter={() => setMegaOpen(true)}
        onPointerLeave={() => setMegaOpen(false)}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setMegaOpen(false);
          }
        }}
      >
        <button
          ref={megaTriggerRef}
          type="button"
          className="mega-trigger"
          aria-expanded={megaOpen}
          aria-controls="heart-nav-panel"
          onClick={() => setMegaOpen(true)}
        >
          <SearchGlyph />
          <span className="mega-trigger-label">心脏导航</span>
          <span className="mega-trigger-hint" aria-hidden="true">
            悬停展开
          </span>
        </button>
        <nav id="heart-nav-panel" className="mega-panel" aria-label="结构索引" inert={!megaOpen}>
          <div className="mega-card">
            <div className="mega-head">
              <div>
                <p className="mega-eyebrow">心脏导航</p>
                <h2 id="placard-heading" className="mega-title">
                  结构索引
                </h2>
                <p className="mega-sub">点选一块结构，心脏会转向它并高亮。</p>
              </div>
              <button
                type="button"
                className="placard-theme-btn"
                aria-pressed={colorTheme === "medical"}
                onClick={toggleColorTheme}
                title="在温润的医学写实色与高对比教学分区色之间切换"
              >
                {colorTheme === "medical" ? "写实色" : "分区色"}
              </button>
            </div>
            <div className="mega-search">
              <SearchGlyph />
              <input
                className="placard-search"
                type="search"
                autoComplete="off"
                spellCheck={false}
                placeholder="搜索：左心室 / left ventricle / 3"
                aria-label="按编号或名称查找结构"
                value={dockQuery}
                onCompositionStart={() => {
                  composingRef.current = true;
                }}
                onCompositionEnd={(event) => {
                  composingRef.current = false;
                  searchDock(event.currentTarget.value);
                }}
                onChange={(event) => {
                  if (composingRef.current) setDockQuery(event.target.value);
                  else searchDock(event.target.value);
                }}
              />
            </div>
            <ul className="mega-index">
              {megaMatches.map((s) => (
                <li key={s.id}>
                  <PlacardRow
                    structure={s}
                    active={s.id === selectedId}
                    onHover={(hoverId) => setHoveredDockId(hoverId)}
                    onPick={(id) => {
                      selectFromIndex(id, false);
                      setDockQuery("");
                      setMegaOpen(false);
                    }}
                  />
                </li>
              ))}
            </ul>
            {dockQuery.trim() && megaMatches.length === 0 && (
              <p className="mega-empty" role="status">
                没有找到匹配的结构，试试编号、中文名或英文名。
              </p>
            )}
            <div className="mega-foot">
              {catalog.excluded.length > 0 && (
                <p className="placard-note">
                  未纳入：{catalog.excluded.map((e) => `${e.id}（${e.reason}）`).join("；")}
                </p>
              )}
              {attribution && <p className="placard-source">{attribution}</p>}
            </div>
          </div>
        </nav>
      </div>

      {!selected && (
        <div className="scene-actions">
          <button
            type="button"
            className="ct-cta circulation-primary"
            aria-haspopup="dialog"
            onClick={() => openCirculation("heartbeat")}
          >
            <UiIcon name="drop" />
            <span className="ct-cta-label">
              看血液循环
              <span className="ct-cta-sub">心动周期 · 双循环路径</span>
            </span>
          </button>
          <button
            type="button"
            className="ct-cta ct-secondary"
            aria-controls={ctOpen ? "ct-drawer" : undefined}
            aria-expanded={ctOpen}
            onClick={openCt}
            disabled={!ct}
          >
            <UiIcon name="scan" />
            <span className="ct-cta-label">
              看 CT
              <span className="ct-cta-sub">
                {ct ? `${ct.slice_count} 层 · 纵隔窗 / 肺窗` : "CT 资产未载入"}
              </span>
            </span>
          </button>
        </div>
      )}

      {selected && (
        <aside className="detail-panel hud-panel" aria-labelledby="detail-heading">
          <div className="detail-head">
            <div className="detail-head-title">
              <p className="eyebrow">当前结构</p>
              <h2 id="detail-heading" className="visually-hidden">
                结构详情
              </h2>
            </div>
            <button
              type="button"
              className="detail-close"
              aria-label="关闭结构说明"
              onClick={closeDetail}
            >
              <UiIcon name="arrow-left" /> 返回总览 <span className="detail-esc">Esc</span>
            </button>
          </div>

          <InfoCard
            structure={selected}
            availableIds={availableIds}
            onSelectStructure={(id) => selectFromIndex(id)}
          />

          <div className="detail-actions">
            <button
              type="button"
              className="ct-cta circulation-primary"
              aria-haspopup="dialog"
              onClick={() => openCirculation("heartbeat")}
            >
              <UiIcon name="drop" />
              <span className="ct-cta-label">
                看血液循环
                <span className="ct-cta-sub">双循环路线 · 搏动演示</span>
              </span>
            </button>
            <button
              type="button"
              className="circ-link"
              aria-controls={ctOpen ? "ct-drawer" : undefined}
              aria-expanded={ctOpen}
              onClick={openCt}
              disabled={!ct}
            >
              <UiIcon name="scan" />
              <span className="circ-link-label">
                看 CT <span>从 {selected.name} 最密层开始</span>
              </span>
            </button>
          </div>

          <div className="tri-disclosure">
            <button
              type="button"
              className="tri-toggle"
              aria-expanded={triOpen}
              aria-controls={triOpen ? "tri-panel" : undefined}
              onClick={() => setTriOpen((open) => !open)}
            >
              三视图示意切面
              <span>{triOpen ? "收起" : "展开"}</span>
            </button>
            {triOpen && (
              <div id="tri-panel">
                <TriView structure={selected} />
              </div>
            )}
          </div>
        </aside>
      )}

      {ct && selected && ctOpen && (
        <>
          <div className="ct-backdrop" aria-hidden="true" onClick={() => setCtOpen(false)} />
          <aside
            className="ct-drawer"
            id="ct-drawer"
            role="dialog"
            aria-labelledby="ct-drawer-heading"
          >
            <div className="ct-drawer-head">
              <div>
                <p className="eyebrow">教学示意 · 非真实病例</p>
                <h2 id="ct-drawer-heading">CT 阅片台</h2>
              </div>
              <button
                ref={ctCloseRef}
                type="button"
                className="ct-close"
                onClick={() => setCtOpen(false)}
              >
                收起 CT
              </button>
            </div>
            <div className="ct-drawer-body">
              <CtViewer
                ct={ct}
                structures={structures}
                structure={selected}
                index={ctIndex}
                windowId={ctWindowId}
                onIndex={setCtIndex}
                onWindow={setCtWindowId}
                onSelect={(id) => {
                  if (id !== selectedId) selectStructure(id, true);
                }}
              />
            </div>
          </aside>
        </>
      )}

      <AssistantPanel
        focus={selected}
        ct={ctOpen ? ctContext : null}
        structureCount={structures.length}
        prefill={assistantPrefill}
        onOpenChange={setAssistantOpen}
        onWidthChange={setAssistantWidth}
        onOpenQuiz={() => setQuizOpen(true)}
      />

      {circOpen && (
        <SceneErrorBoundary
          fallback={(error) => (
            <div
              className="circulation"
              role="dialog"
              aria-modal="true"
              aria-label="血液循环演示恢复"
            >
              <header className="circ-head">
                <h2>血液循环演示</h2>
                <button type="button" className="circ-close" onClick={() => setCircOpen(false)}>
                  关闭演示 <span className="circ-esc">Esc</span>
                </button>
              </header>
              <div className="circ-2d-takeover">
                <p role="alert" className="circ-webgl-banner">
                  演示初始化异常：{error.message}。请点击右上角关闭后重试。
                </p>
              </div>
            </div>
          )}
        >
          <CirculationDemo initialTab={circInitialTab} onClose={() => setCircOpen(false)} />
        </SceneErrorBoundary>
      )}

      {quizOpen && (
        <QuizModal
          onClose={() => setQuizOpen(false)}
          onLaunchCirculation={(tab) => openCirculation(tab)}
          onOpenSource={openQuizSource}
          onAskAssistant={askAssistantWith}
        />
      )}
    </div>
  );
}

function SearchGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
      <circle cx="10.5" cy="10.5" r="6.4" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M15.3 15.3 21 21" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function PlacardRow({
  structure,
  active,
  onPick,
  onHover,
}: {
  structure: StructureRecord;
  active: boolean;
  onPick: (id: string) => void;
  onHover: (id: string | null) => void;
}) {
  return (
    <button
      type="button"
      className="placard-row"
      aria-pressed={active}
      onClick={() => onPick(structure.id)}
      onPointerEnter={() => onHover(structure.id)}
      onPointerLeave={() => onHover(null)}
      onFocus={() => onHover(structure.id)}
      onBlur={() => onHover(null)}
      style={{ "--row-color": structure.color } as CSSProperties}
    >
      <span className="placard-no" aria-hidden="true">
        {structure.label}
      </span>
      <span className="placard-cn">{structure.name}</span>
      <span className="placard-latin" lang="en">
        {structure.en_name}
      </span>
    </button>
  );
}

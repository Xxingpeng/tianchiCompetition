import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import xiaoxinFace from "../assets/xiaoxin-face.webp";
import xiaoxinSit from "../assets/xiaoxin.webp";
import {
  askAssistant,
  transcribeAudio,
  type AssistantImage,
  type AssistantSource,
} from "../data/assistant";
import type { CtContext } from "../data/ct";
import {
  formatRecordingTime,
  MAX_RECORDING_MS,
  MIN_RECORDING_MS,
  preferredAudioMime,
  prepareImage,
} from "../data/media";
import { peekFor } from "../data/peek";
import type { StructureRecord } from "../types";
import { UiIcon } from "./UiIcon";

interface Turn {
  id: string;
  role: "user" | "assistant";
  text: string;
  sources: AssistantSource[];
  degraded: boolean;
  mode?: string;
  pending?: boolean;
  failed?: boolean;
  visibleSources?: number;
  ask?: string;
  askImage?: AssistantImage;
  image?: AssistantImage;
}

const IMAGE_ONLY_QUESTION = "请识别这张教学图里的解剖结构，并说明它们的位置关系。";

function welcomeTurn(structureCount?: number): Turn {
  const scope =
    structureCount && structureCount > 0 ? `站内 3D 与切面收录了 ${structureCount} 个结构；` : "";
  return {
    id: "welcome",
    role: "assistant",
    text: `你好，我是小心。${scope}瓣膜、传导系统、血流等内容可以直接问我，也可以问常见心血管疾病的概念，或 CT 的窗宽窗位这类基础知识。解剖问答会列出所用资料的来源；也可以发教学示意图给我识别。`,
    sources: [],
    degraded: false,
  };
}

const SUGGESTIONS = [
  "左心室为什么比右心室壁厚？",
  "高血压为什么伤心脏？",
  "窗宽窗位是什么？",
  "心动周期分几个时相？",
];

const CONVERSATION_ID_KEY = "anatomy-sketch-assistant-id";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function newConversationId(): string {
  try {
    const existing = sessionStorage.getItem(CONVERSATION_ID_KEY);
    if (existing && UUID_RE.test(existing)) return existing;
    const created = crypto.randomUUID();
    sessionStorage.setItem(CONVERSATION_ID_KEY, created);
    return created;
  } catch {
    return crypto.randomUUID();
  }
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

const TIP_TEXT = "让我们一起保护我们的心脏，无聊可以点点我";
const TIP_HIDE_MS = 7000;
const IDLE_PEEK_MS = 40000;
const PEEK_RETURN_MS = 520;

const OFFSET_KEY = "anatomy-sketch-assistant-offset";
const PANEL_OFFSET_KEY = "anatomy-sketch-assistant-panel-offset";
const DRAG_MARGIN = 8;
const DRAG_THRESHOLD = 6;

interface Offset {
  dx: number;
  dy: number;
}

function readOffset(key: string): Offset {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { dx: 0, dy: 0 };
    const parsed = JSON.parse(raw) as Partial<Offset>;
    if (Number.isFinite(parsed.dx) && Number.isFinite(parsed.dy)) {
      return { dx: parsed.dx!, dy: parsed.dy! };
    }
  } catch {
    // 存储不可用时回到默认角落。
  }
  return { dx: 0, dy: 0 };
}

function writeOffset(key: string, offset: Offset) {
  try {
    localStorage.setItem(key, JSON.stringify(offset));
  } catch {
    // 只影响下次进站的位置记忆。
  }
}

function savedOffset(): Offset {
  return readOffset(OFFSET_KEY);
}

function persistOffset(offset: Offset) {
  writeOffset(OFFSET_KEY, offset);
}

function savedPanelOffset(): Offset {
  return readOffset(PANEL_OFFSET_KEY);
}

function persistPanelOffset(offset: Offset) {
  writeOffset(PANEL_OFFSET_KEY, offset);
}

const PANEL_WIDTH_KEY = "anatomy-sketch-assistant-width";
const PANEL_WIDTH_DEFAULT = 480;
const PANEL_WIDTH_MIN = 320;
const PANEL_WIDTH_MAX = 760;
const PANEL_WIDTH_STEP = 32;
const PANEL_HEIGHT_KEY = "anatomy-sketch-assistant-height-v2";
const PANEL_HEIGHT_DEFAULT = 720;
const PANEL_HEIGHT_MIN = 460;
const PANEL_HEIGHT_STEP = 24;
const SOURCE_REVEAL_MS = 300;

function clampPanelWidth(value: number): number {
  let max = PANEL_WIDTH_MAX;
  try {
    max = Math.max(PANEL_WIDTH_MIN, Math.min(PANEL_WIDTH_MAX, window.innerWidth - 32));
  } catch {
    // 取不到视口时按默认上限。
  }
  return Math.round(Math.min(Math.max(value, PANEL_WIDTH_MIN), max));
}

function savedPanelWidth(): number | null {
  try {
    const raw = localStorage.getItem(PANEL_WIDTH_KEY);
    if (!raw) return null;
    const value = Number(raw);
    return Number.isFinite(value) ? clampPanelWidth(value) : null;
  } catch {
    return null;
  }
}

function panelHeightCeiling(launcherHeight = 0): number {
  let viewport = 900;
  let reserved = 216;
  try {
    viewport = window.innerHeight;
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    reserved = Math.max(launcherHeight + 28, (Number.isFinite(rem) && rem > 0 ? rem : 16) * 13.5);
  } catch {
    // 取不到视口时按保守预留。
  }
  return Math.max(PANEL_HEIGHT_MIN, Math.round(viewport - reserved));
}

function clampPanelHeight(value: number, launcherHeight = 0): number {
  return Math.round(
    Math.min(Math.max(value, PANEL_HEIGHT_MIN), panelHeightCeiling(launcherHeight)),
  );
}

function savedPanelHeight(): number | null {
  try {
    const raw = localStorage.getItem(PANEL_HEIGHT_KEY);
    if (!raw) return null;
    const value = Number(raw);
    return Number.isFinite(value) ? clampPanelHeight(value) : null;
  } catch {
    return null;
  }
}

export function AssistantPanel({
  focus,
  ct,
  structureCount,
  prefill,
  onOpenChange,
  onWidthChange,
  onOpenQuiz,
}: {
  focus: StructureRecord | null;
  ct?: CtContext | null;
  structureCount?: number;
  prefill?: { text: string; token: number } | null;
  onOpenChange?: (open: boolean) => void;
  onWidthChange?: (width: number | null) => void;
  onOpenQuiz?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [tipOpen, setTipOpen] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [nodding, setNodding] = useState(false);
  const [peeking, setPeeking] = useState(false);
  const [peekShift, setPeekShift] = useState<{ x: number; y: number; clip?: string }>({
    x: 0,
    y: 0,
  });
  const [idleStamp, setIdleStamp] = useState(0);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [image, setImage] = useState<AssistantImage | null>(null);
  const [imageConsent, setImageConsent] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [mediaError, setMediaError] = useState("");
  const [recording, setRecording] = useState(false);
  const [recordMs, setRecordMs] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [voiceSupported] = useState(
    () =>
      preferredAudioMime() !== "" &&
      typeof navigator !== "undefined" &&
      typeof navigator.mediaDevices?.getUserMedia === "function",
  );
  const fileRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef(0);
  const recordTimerRef = useRef<number | null>(null);
  const voiceAbortRef = useRef<AbortController | null>(null);
  const voiceCancelRef = useRef(false);
  const aliveRef = useRef(true);
  const [turns, setTurns] = useState<Turn[]>(() => [welcomeTurn(structureCount)]);
  const [conversationId] = useState(newConversationId);
  const abortRef = useRef<AbortController | null>(null);
  const revealTimer = useRef<number | null>(null);
  const sourceTimer = useRef<number | null>(null);
  const stopRevealRef = useRef<(() => void) | null>(null);
  const turnSeq = useRef(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState<Offset>(savedOffset);
  const offsetRef = useRef(offset);
  const [panelOffset, setPanelOffset] = useState<Offset>(savedPanelOffset);
  const panelOffsetRef = useRef(panelOffset);
  const [panelDragging, setPanelDragging] = useState(false);
  const panelDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    baseDx: number;
    baseDy: number;
    rect: DOMRect | null;
    moved: boolean;
  } | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    baseDx: number;
    baseDy: number;
    rect: DOMRect | null;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const nodTimer = useRef<number | null>(null);
  const peekOpenTimer = useRef<number | null>(null);
  const wasOpen = useRef(false);
  const [panelWidth, setPanelWidth] = useState<number | null>(savedPanelWidth);
  const widthRef = useRef<number | null>(panelWidth);
  const resizeRef = useRef<{ pointerId: number; startX: number; startWidth: number } | null>(null);
  const [panelHeight, setPanelHeight] = useState<number | null>(savedPanelHeight);
  const heightRef = useRef<number | null>(panelHeight);
  const heightResizeRef = useRef<{
    pointerId: number;
    startY: number;
    startHeight: number;
  } | null>(null);
  const openChangeRef = useRef(onOpenChange);
  const widthChangeRef = useRef(onWidthChange);

  // 玩偶与会话面板各记各的位移：拖动一边不会带走另一边。
  const clampLauncher = useCallback(() => {
    const el = launcherRef.current;
    if (!el || el.classList.contains("is-peeking")) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width && !rect.height) return;
    let { dx, dy } = offsetRef.current;
    if (rect.left < DRAG_MARGIN) dx += DRAG_MARGIN - rect.left;
    else if (rect.right > window.innerWidth - DRAG_MARGIN) {
      dx += window.innerWidth - DRAG_MARGIN - rect.right;
    }
    if (rect.top < DRAG_MARGIN) dy += DRAG_MARGIN - rect.top;
    else if (rect.bottom > window.innerHeight - DRAG_MARGIN) {
      dy += window.innerHeight - DRAG_MARGIN - rect.bottom;
    }
    if (dx === offsetRef.current.dx && dy === offsetRef.current.dy) return;
    const next = { dx, dy };
    offsetRef.current = next;
    setOffset(next);
    persistOffset(next);
  }, []);

  const clampPanel = useCallback(() => {
    const el = panelRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width && !rect.height) return;
    let { dx, dy } = panelOffsetRef.current;
    if (rect.left < DRAG_MARGIN) dx += DRAG_MARGIN - rect.left;
    else if (rect.right > window.innerWidth - DRAG_MARGIN) {
      dx += window.innerWidth - DRAG_MARGIN - rect.right;
    }
    if (rect.top < DRAG_MARGIN) dy += DRAG_MARGIN - rect.top;
    else if (rect.bottom > window.innerHeight - DRAG_MARGIN) {
      dy += window.innerHeight - DRAG_MARGIN - rect.bottom;
    }
    if (dx === panelOffsetRef.current.dx && dy === panelOffsetRef.current.dy) return;
    const next = { dx, dy };
    panelOffsetRef.current = next;
    setPanelOffset(next);
    persistPanelOffset(next);
  }, []);

  useLayoutEffect(() => {
    const clampAll = () => {
      clampLauncher();
      clampPanel();
    };
    clampAll();
    window.addEventListener("resize", clampAll);
    return () => window.removeEventListener("resize", clampAll);
  }, [clampLauncher, clampPanel]);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      clampPanel();
      const current = heightRef.current;
      if (current !== null) {
        const next = clampPanelHeight(
          current,
          launcherRef.current?.getBoundingClientRect().height ?? 0,
        );
        if (next !== current) {
          heightRef.current = next;
          setPanelHeight(next);
        }
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, clampPanel]);

  useEffect(() => {
    function handleResize() {
      const current = heightRef.current;
      if (current === null) return;
      const next = clampPanelHeight(
        current,
        launcherRef.current?.getBoundingClientRect().height ?? 0,
      );
      if (next !== current) {
        heightRef.current = next;
        setPanelHeight(next);
      }
    }
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    openChangeRef.current = onOpenChange;
    widthChangeRef.current = onWidthChange;
  });

  useEffect(() => {
    openChangeRef.current?.(open);
  }, [open]);

  useEffect(() => {
    widthChangeRef.current?.(panelWidth);
  }, [panelWidth]);

  useEffect(() => {
    if (!tipOpen) return;
    const timer = window.setTimeout(() => setTipOpen(false), TIP_HIDE_MS);
    return () => window.clearTimeout(timer);
  }, [tipOpen]);

  // 卸载时必须放开麦克风与录音计时器，避免页面离开后仍占用设备。
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      voiceCancelRef.current = true;
      voiceAbortRef.current?.abort();
      const recorder = recorderRef.current;
      recorderRef.current = null;
      if (recorder && recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          // 已停止。
        }
      }
      recordStreamRef.current?.getTracks().forEach((track) => track.stop());
      recordStreamRef.current = null;
      if (recordTimerRef.current !== null) window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    };
  }, []);

  // 40 秒没被搭理时，小心朝最近的边缩出去等用户来点；
  // 上下边只留头顶那一条，左右边裁掉身体、头按原高度从侧边探出；
  // 悬停与键盘焦点都不阻止缩回（拖拽后按钮会带焦点），面板开着聊天也一样。
  useEffect(() => {
    if (dragging || peeking) return;
    let timer: number | null = null;
    const arm = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
      if (document.hidden) return;
      timer = window.setTimeout(() => {
        timer = null;
        const el = launcherRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const peek = peekFor(rect, { width: window.innerWidth, height: window.innerHeight });
        if (!peek) return;
        setPeekShift({ x: peek.x, y: peek.y, clip: peek.clip });
        setPeeking(true);
      }, IDLE_PEEK_MS);
    };
    const handleVisibility = () => {
      if (document.hidden) {
        if (timer !== null) window.clearTimeout(timer);
        timer = null;
      } else {
        arm();
      }
    };
    arm();
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [dragging, peeking, idleStamp]);

  useEffect(() => {
    if (!peeking) return;
    function restore() {
      setPeeking(false);
    }
    window.addEventListener("resize", restore);
    return () => window.removeEventListener("resize", restore);
  }, [peeking]);

  // 题目里的「问小心」是一次外部事件：先让 effect 提交，再在计时回调里打开面板并填入问题草稿，
  // 避免在 effect 体内同步 setState 触发级联渲染（react-hooks/set-state-in-effect）。
  useEffect(() => {
    if (!prefill) return;
    let focusTimer = 0;
    const openTimer = window.setTimeout(() => {
      setPeeking(false);
      setTipOpen(false);
      setOpen(true);
      setInput(prefill.text);
      focusTimer = window.setTimeout(() => inputRef.current?.focus(), 0);
    }, 0);
    return () => {
      window.clearTimeout(openTimer);
      window.clearTimeout(focusTimer);
    };
  }, [prefill]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
    else if (wasOpen.current) launcherRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [turns, open]);

  useEffect(
    () => () => {
      stopRevealRef.current?.();
      if (sourceTimer.current !== null) {
        window.clearInterval(sourceTimer.current);
        sourceTimer.current = null;
      }
      abortRef.current?.abort();
      if (nodTimer.current !== null) {
        window.clearTimeout(nodTimer.current);
        nodTimer.current = null;
      }
      if (peekOpenTimer.current !== null) {
        window.clearTimeout(peekOpenTimer.current);
        peekOpenTimer.current = null;
      }
    },
    [],
  );

  function noteActivity() {
    setIdleStamp((value) => value + 1);
  }

  function playNod() {
    if (nodTimer.current !== null) window.clearTimeout(nodTimer.current);
    setNodding(true);
    nodTimer.current = window.setTimeout(() => {
      setNodding(false);
      nodTimer.current = null;
    }, 560);
  }

  function applyPanelWidth(next: number) {
    const value = clampPanelWidth(next);
    widthRef.current = value;
    setPanelWidth(value);
  }

  function savePanelWidth() {
    try {
      if (widthRef.current !== null) {
        localStorage.setItem(PANEL_WIDTH_KEY, String(widthRef.current));
      }
    } catch {
      // 存储不可用时只影响下次进站的宽度记忆。
    }
  }

  function applyPanelHeight(next: number) {
    const value = clampPanelHeight(next, launcherRef.current?.getBoundingClientRect().height ?? 0);
    heightRef.current = value;
    setPanelHeight(value);
  }

  function savePanelHeight() {
    try {
      if (heightRef.current !== null) {
        localStorage.setItem(PANEL_HEIGHT_KEY, String(heightRef.current));
      }
    } catch {
      // 存储不可用时只影响下次进站的高度记忆。
    }
  }

  // 按住小心只拖动玩偶与招呼气泡；位移限制在视口内并记忆到 localStorage。
  function startDrag(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    noteActivity();
    suppressClickRef.current = false;
    const rect = launcherRef.current?.getBoundingClientRect() ?? null;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      baseDx: offsetRef.current.dx,
      baseDy: offsetRef.current.dy,
      rect,
      moved: false,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // 合成指针或旧浏览器不支持捕获时，仍按普通指针事件拖动。
    }
  }

  function moveDrag(event: PointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (drag?.pointerId !== event.pointerId) return;
    const rawDx = event.clientX - drag.startX;
    const rawDy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(rawDx, rawDy) < DRAG_THRESHOLD) return;
    if (!drag.moved) {
      setDragging(true);
      if (peeking) setPeeking(false);
    }
    drag.moved = true;
    const lean = Math.max(-7, Math.min(7, rawDx / 14));
    event.currentTarget.style.setProperty("--assistant-lean", `${lean.toFixed(1)}deg`);
    let dx = drag.baseDx + rawDx;
    let dy = drag.baseDy + rawDy;
    const rect = drag.rect;
    if (rect && (rect.width || rect.height)) {
      const left = rect.left + (dx - drag.baseDx);
      const right = rect.right + (dx - drag.baseDx);
      const top = rect.top + (dy - drag.baseDy);
      const bottom = rect.bottom + (dy - drag.baseDy);
      if (left < DRAG_MARGIN) dx += DRAG_MARGIN - left;
      else if (right > window.innerWidth - DRAG_MARGIN) {
        dx += window.innerWidth - DRAG_MARGIN - right;
      }
      if (top < DRAG_MARGIN) dy += DRAG_MARGIN - top;
      else if (bottom > window.innerHeight - DRAG_MARGIN) {
        dy += window.innerHeight - DRAG_MARGIN - bottom;
      }
    }
    offsetRef.current = { dx, dy };
    setOffset({ dx, dy });
    event.preventDefault();
  }

  function endDrag(event: PointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (drag?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // 指针已释放时忽略。
    }
    if (!drag.moved) return;
    setDragging(false);
    event.currentTarget.style.removeProperty("--assistant-lean");
    suppressClickRef.current = true;
    persistOffset(offsetRef.current);
  }

  // 按住面板标题栏只移动会话框，玩偶留在原地。
  function startPanelDrag(event: PointerEvent<HTMLElement>) {
    if (event.button !== 0) return;
    if ((event.target as Element | null)?.closest("button")) return;
    noteActivity();
    panelDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      baseDx: panelOffsetRef.current.dx,
      baseDy: panelOffsetRef.current.dy,
      rect: panelRef.current?.getBoundingClientRect() ?? null,
      moved: false,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // 合成指针或旧浏览器不支持捕获时，仍按普通指针事件拖动。
    }
  }

  function movePanelDrag(event: PointerEvent<HTMLElement>) {
    const drag = panelDragRef.current;
    if (drag?.pointerId !== event.pointerId) return;
    const rawDx = event.clientX - drag.startX;
    const rawDy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(rawDx, rawDy) < DRAG_THRESHOLD) return;
    if (!drag.moved) setPanelDragging(true);
    drag.moved = true;
    let dx = drag.baseDx + rawDx;
    let dy = drag.baseDy + rawDy;
    const rect = drag.rect;
    if (rect && (rect.width || rect.height)) {
      const left = rect.left + rawDx;
      const right = rect.right + rawDx;
      const top = rect.top + rawDy;
      const bottom = rect.bottom + rawDy;
      if (left < DRAG_MARGIN) dx += DRAG_MARGIN - left;
      else if (right > window.innerWidth - DRAG_MARGIN) {
        dx += window.innerWidth - DRAG_MARGIN - right;
      }
      if (top < DRAG_MARGIN) dy += DRAG_MARGIN - top;
      else if (bottom > window.innerHeight - DRAG_MARGIN) {
        dy += window.innerHeight - DRAG_MARGIN - bottom;
      }
    }
    panelOffsetRef.current = { dx, dy };
    setPanelOffset({ dx, dy });
    event.preventDefault();
  }

  function endPanelDrag(event: PointerEvent<HTMLElement>) {
    const drag = panelDragRef.current;
    if (drag?.pointerId !== event.pointerId) return;
    panelDragRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // 指针已释放时忽略。
    }
    if (!drag.moved) return;
    setPanelDragging(false);
    persistPanelOffset(panelOffsetRef.current);
  }

  function startResize(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !panelRef.current) return;
    event.preventDefault();
    resizeRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: panelRef.current.getBoundingClientRect().width,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // 合成指针无法捕获时退回普通拖动。
    }
  }

  function moveResize(event: PointerEvent<HTMLDivElement>) {
    const start = resizeRef.current;
    if (start?.pointerId !== event.pointerId) return;
    applyPanelWidth(start.startWidth + (start.startX - event.clientX));
  }

  function endResize(event: PointerEvent<HTMLDivElement>) {
    if (resizeRef.current?.pointerId !== event.pointerId) return;
    resizeRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // 指针已释放时忽略。
    }
    savePanelWidth();
  }

  function resizeByKey(event: KeyboardEvent<HTMLDivElement>) {
    const measured = panelRef.current?.getBoundingClientRect().width ?? 0;
    const current = widthRef.current ?? (measured > 0 ? measured : PANEL_WIDTH_DEFAULT);
    let next: number;
    if (event.key === "ArrowLeft") next = current + PANEL_WIDTH_STEP;
    else if (event.key === "ArrowRight") next = current - PANEL_WIDTH_STEP;
    else if (event.key === "Home") next = PANEL_WIDTH_MIN;
    else if (event.key === "End") next = PANEL_WIDTH_MAX;
    else return;
    event.preventDefault();
    applyPanelWidth(next);
    savePanelWidth();
  }

  function startHeightResize(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !panelRef.current) return;
    event.preventDefault();
    heightResizeRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight: panelRef.current.getBoundingClientRect().height,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // 合成指针无法捕获时退回普通拖动。
    }
  }

  function moveHeightResize(event: PointerEvent<HTMLDivElement>) {
    const start = heightResizeRef.current;
    if (start?.pointerId !== event.pointerId) return;
    applyPanelHeight(start.startHeight + (start.startY - event.clientY));
  }

  function endHeightResize(event: PointerEvent<HTMLDivElement>) {
    if (!heightResizeRef.current) return;
    heightResizeRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // 指针已释放时忽略。
    }
    savePanelHeight();
  }

  function resizeHeightByKey(event: KeyboardEvent<HTMLDivElement>) {
    const measured = panelRef.current?.getBoundingClientRect().height ?? 0;
    const current =
      heightRef.current ??
      (measured > 0 ? measured : Math.min(PANEL_HEIGHT_DEFAULT, panelHeightCeiling()));
    let next: number;
    if (event.key === "ArrowUp") next = current + PANEL_HEIGHT_STEP;
    else if (event.key === "ArrowDown") next = current - PANEL_HEIGHT_STEP;
    else if (event.key === "Home") next = PANEL_HEIGHT_MIN;
    else if (event.key === "End") {
      next = panelHeightCeiling(launcherRef.current?.getBoundingClientRect().height ?? 0);
    } else return;
    event.preventDefault();
    applyPanelHeight(next);
    savePanelHeight();
  }

  function update(id: string, patch: Partial<Turn>) {
    setTurns((prev) => prev.map((turn) => (turn.id === id ? { ...turn, ...patch } : turn)));
  }

  function releaseRecorder() {
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        // 已停止。
      }
    }
    recordStreamRef.current?.getTracks().forEach((track) => track.stop());
    recordStreamRef.current = null;
    if (recordTimerRef.current !== null) window.clearInterval(recordTimerRef.current);
    recordTimerRef.current = null;
  }

  function cancelVoice() {
    voiceCancelRef.current = true;
    voiceAbortRef.current?.abort();
    voiceAbortRef.current = null;
    releaseRecorder();
    recordChunksRef.current = [];
    setRecording(false);
    setTranscribing(false);
    setRecordMs(0);
  }

  async function startRecording() {
    if (recording || transcribing || busy || imageBusy) return;
    setMediaError("");
    voiceCancelRef.current = false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!aliveRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const mime = preferredAudioMime();
      const recorder = new MediaRecorder(stream, {
        ...(mime ? { mimeType: mime } : {}),
        audioBitsPerSecond: 32_000,
      });
      recordChunksRef.current = [];
      recordStreamRef.current = stream;
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) recordChunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const chunks = recordChunksRef.current;
        recordChunksRef.current = [];
        const duration = Date.now() - recordStartRef.current;
        stopRecordTracks();
        if (!aliveRef.current || voiceCancelRef.current) {
          setRecording(false);
          return;
        }
        setRecording(false);
        if (duration < MIN_RECORDING_MS) {
          setMediaError("录音太短，请说完再点停止。");
          return;
        }
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        if (blob.size === 0) {
          setMediaError("没有录到声音，请检查麦克风后重试。");
          return;
        }
        const controller = new AbortController();
        voiceAbortRef.current = controller;
        setTranscribing(true);
        setNotice("正在转写语音…");
        void transcribeAudio(blob, controller.signal)
          .then((text) => {
            if (!aliveRef.current) return;
            setInput((prev) => {
              const joined = prev.trim() ? `${prev.trimEnd()} ${text}` : text;
              return joined.slice(0, 400);
            });
            setNotice("语音已转成文字");
            window.requestAnimationFrame(() => inputRef.current?.focus());
          })
          .catch((error) => {
            if (!aliveRef.current) return;
            if (error instanceof DOMException && error.name === "AbortError") return;
            setMediaError(error instanceof Error ? error.message : "语音转写失败，请再说一次。");
          })
          .finally(() => {
            if (voiceAbortRef.current === controller) voiceAbortRef.current = null;
            if (aliveRef.current) setTranscribing(false);
          });
      };
      recorder.start();
      recordStartRef.current = Date.now();
      setRecordMs(0);
      setRecording(true);
      setNotice("正在听你说话…");
      recordTimerRef.current = window.setInterval(() => {
        const elapsed = Date.now() - recordStartRef.current;
        setRecordMs(elapsed);
        if (elapsed >= MAX_RECORDING_MS) {
          const active = recorderRef.current;
          recorderRef.current = null;
          if (active && active.state !== "inactive") {
            try {
              active.stop();
            } catch {
              // 已停止。
            }
          }
        }
      }, 250);
    } catch {
      releaseRecorder();
      setRecording(false);
      setMediaError("没有拿到麦克风权限，请在浏览器设置里允许后重试。");
    }
  }

  function stopRecordTracks() {
    recordStreamRef.current?.getTracks().forEach((track) => track.stop());
    recordStreamRef.current = null;
    if (recordTimerRef.current !== null) window.clearInterval(recordTimerRef.current);
    recordTimerRef.current = null;
  }

  function toggleRecording() {
    if (!voiceSupported) return;
    if (recording) {
      if (recordTimerRef.current !== null) window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
      const active = recorderRef.current;
      recorderRef.current = null;
      if (active && active.state !== "inactive") {
        try {
          active.stop();
        } catch {
          stopRecordTracks();
          setRecording(false);
        }
      } else {
        stopRecordTracks();
        setRecording(false);
      }
      return;
    }
    void startRecording();
  }

  async function pickImage(file: File | undefined) {
    if (!file || busy) return;
    setMediaError("");
    setImageBusy(true);
    try {
      const prepared = await prepareImage(file);
      if (!aliveRef.current) return;
      setImage(prepared);
      setImageConsent(false);
      window.requestAnimationFrame(() => inputRef.current?.focus());
    } catch (error) {
      if (aliveRef.current)
        setMediaError(error instanceof Error ? error.message : "图片读取失败，请换一张。");
    } finally {
      if (aliveRef.current) setImageBusy(false);
    }
  }

  function handlePaste(event: ClipboardEvent<HTMLElement>) {
    if (busy) return;
    const file = Array.from(event.clipboardData?.items ?? [])
      .find((item) => item.kind === "file" && item.type.startsWith("image/"))
      ?.getAsFile();
    if (!file) return;
    event.preventDefault();
    void pickImage(file);
  }

  function clearImage() {
    setImage(null);
    setImageConsent(false);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function submit(raw: string, attach: AssistantImage | null = image) {
    const text = raw.trim() || (attach ? IMAGE_ONLY_QUESTION : "");
    if ((!text && !attach) || busy || recording || transcribing || imageBusy) return;
    if (attach && !imageConsent) {
      setMediaError("请先勾选「仅限教学示意图，不含病人信息」。");
      return;
    }
    if (sourceTimer.current !== null) {
      window.clearInterval(sourceTimer.current);
      sourceTimer.current = null;
    }
    turnSeq.current += 1;
    const assistantId = `assistant-${turnSeq.current}`;
    const history = turns
      .filter((turn) => turn.id !== "welcome" && !turn.pending && !turn.failed)
      .slice(-6)
      .map((turn) => ({ role: turn.role, text: turn.text }));
    setTurns((prev) => [
      ...prev.map((turn) =>
        turn.role === "assistant" &&
        turn.visibleSources !== undefined &&
        turn.visibleSources < turn.sources.length
          ? { ...turn, visibleSources: turn.sources.length }
          : turn,
      ),
      {
        id: `user-${assistantId}`,
        role: "user",
        text,
        sources: [],
        degraded: false,
        image: attach ?? undefined,
      },
      {
        id: assistantId,
        role: "assistant",
        text: "",
        sources: [],
        degraded: false,
        pending: true,
        ask: text,
        askImage: attach ?? undefined,
      },
    ]);
    setInput("");
    if (attach) clearImage();
    setMediaError("");
    setBusy(true);
    setNotice(attach ? "正在识别图片…" : "正在检索资料…");
    const controller = new AbortController();
    abortRef.current = controller;
    let streamed = "";
    let pending = "";
    let shown = "";
    let finished = false;
    let sourceTotal = 0;
    let sourceShown = 0;
    const stopSources = () => {
      if (sourceTimer.current !== null) {
        window.clearInterval(sourceTimer.current);
        sourceTimer.current = null;
      }
    };
    const revealSource = () => {
      if (sourceShown >= sourceTotal) {
        stopSources();
        return;
      }
      sourceShown += 1;
      update(assistantId, { visibleSources: sourceShown });
      if (sourceShown >= sourceTotal) stopSources();
    };
    const startSources = () => {
      if (sourceTimer.current !== null || sourceTotal === 0 || sourceShown > 0) return;
      revealSource();
      if (sourceShown < sourceTotal) {
        sourceTimer.current = window.setInterval(revealSource, SOURCE_REVEAL_MS);
      }
    };
    let resolveDrain: (() => void) | null = null;
    const drained = new Promise<void>((resolve) => {
      resolveDrain = resolve;
    });
    let revealStarted = 0;
    // 网关或中间代理可能把整段 SSE 一次性交给浏览器；按积压自适应逐字放出，
    // 让任何链路上都能看到"正在生成"的过程，而不是整段瞬现。
    // 后台标签页的定时器会被节流，超过 6 秒也直接铺完，避免队列拖住下一次提问。
    const stopReveal = () => {
      if (revealTimer.current !== null) {
        window.clearInterval(revealTimer.current);
        revealTimer.current = null;
      }
      resolveDrain?.();
      resolveDrain = null;
    };
    const reveal = () => {
      if (pending) {
        const flush = document.hidden || performance.now() - revealStarted > 6000;
        const take = flush
          ? pending.length
          : pending.length > 240
            ? 12
            : pending.length > 120
              ? 6
              : pending.length > 48
                ? 3
                : pending.length > 8
                  ? 2
                  : 1;
        shown += pending.slice(0, take);
        pending = pending.slice(take);
        update(assistantId, { text: shown });
      }
      if (finished && !pending) stopReveal();
    };
    const startReveal = () => {
      if (revealTimer.current !== null) return;
      revealStarted = performance.now();
      revealTimer.current = window.setInterval(reveal, 20);
    };
    stopRevealRef.current = stopReveal;
    const smooth = !prefersReducedMotion();
    try {
      const answer = await askAssistant({
        text,
        conversationId,
        focus: focus?.id,
        ct: ct ?? undefined,
        image: attach ?? undefined,
        history,
        signal: controller.signal,
        onMeta: (sources, mode) => {
          sourceTotal = sources.length;
          update(assistantId, { sources, mode, visibleSources: 0 });
          setNotice("正在作答…");
        },
        onDelta: (chunk) => {
          streamed += chunk;
          if (!smooth) {
            update(assistantId, { text: streamed });
            return;
          }
          pending += chunk;
          startReveal();
        },
      });
      if (smooth) {
        finished = true;
        if (!pending) stopReveal();
        await drained;
      }
      update(assistantId, { pending: false, degraded: answer.degraded });
      setNotice("回答完成");
      startSources();
    } catch (error) {
      stopReveal();
      const aborted = error instanceof DOMException && error.name === "AbortError";
      const message = aborted
        ? "（已停止）"
        : error instanceof Error
          ? error.message
          : "回答失败，请重试。";
      update(assistantId, {
        text: streamed ? `${streamed}\n\n${message}` : message,
        pending: false,
        failed: !aborted,
      });
      setNotice(aborted ? "已停止" : "回答失败");
      if (sourceTotal > 0 && !aborted) update(assistantId, { visibleSources: sourceTotal });
    } finally {
      stopReveal();
      stopRevealRef.current = null;
      abortRef.current = null;
      setBusy(false);
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    noteActivity();
    if (event.key === "Escape" && open) {
      event.stopPropagation();
      cancelVoice();
      setOpen(false);
    }
  }

  return (
    <div
      className="assistant"
      ref={containerRef}
      style={
        {
          "--assistant-launcher-dx": `${offset.dx}px`,
          "--assistant-launcher-dy": `${offset.dy}px`,
          "--assistant-panel-dx": `${panelOffset.dx}px`,
          "--assistant-panel-dy": `${panelOffset.dy}px`,
        } as CSSProperties
      }
      onKeyDown={handleKeyDown}
    >
      {open && (
        <section
          id="assistant-panel"
          ref={panelRef}
          className={`assistant-panel${panelDragging ? " is-panel-dragging" : ""}`}
          aria-label="小心 · 心脏学习助手"
          onPaste={handlePaste}
          onPointerDown={noteActivity}
          style={
            panelWidth === null && panelHeight === null
              ? undefined
              : ({
                  ...(panelWidth !== null ? { "--assistant-width": `${panelWidth}px` } : {}),
                  ...(panelHeight !== null ? { "--assistant-height": `${panelHeight}px` } : {}),
                } as CSSProperties)
          }
        >
          <div
            className="assistant-resizer"
            role="separator"
            aria-orientation="vertical"
            aria-label="拖动或在聚焦后按左右方向键调整小心面板宽度"
            aria-valuemin={PANEL_WIDTH_MIN}
            aria-valuemax={PANEL_WIDTH_MAX}
            aria-valuenow={panelWidth ?? PANEL_WIDTH_DEFAULT}
            tabIndex={0}
            onPointerDown={startResize}
            onPointerMove={moveResize}
            onPointerUp={endResize}
            onPointerCancel={endResize}
            onKeyDown={resizeByKey}
          />
          <div
            className="assistant-resizer assistant-resizer-top"
            role="separator"
            aria-orientation="horizontal"
            aria-label="拖动或在聚焦后按上下方向键调整小心面板高度"
            aria-valuemin={PANEL_HEIGHT_MIN}
            aria-valuemax={panelHeightCeiling()}
            aria-valuenow={panelHeight ?? Math.min(PANEL_HEIGHT_DEFAULT, panelHeightCeiling())}
            tabIndex={0}
            onPointerDown={startHeightResize}
            onPointerMove={moveHeightResize}
            onPointerUp={endHeightResize}
            onPointerCancel={endHeightResize}
            onKeyDown={resizeHeightByKey}
          />
          <header
            className="assistant-head"
            title="按住标题栏可拖动会话框"
            onPointerDown={startPanelDrag}
            onPointerMove={movePanelDrag}
            onPointerUp={endPanelDrag}
            onPointerCancel={endPanelDrag}
          >
            <img className="assistant-avatar" src={xiaoxinFace} alt="" width={40} height={40} />
            <div className="assistant-identity">
              <h2>小心</h2>
              <p className="assistant-sub">心脏学习助手</p>
            </div>
            <div className="assistant-head-actions">
              {onOpenQuiz && (
                <button
                  type="button"
                  className="assistant-head-btn"
                  aria-label="小心科学闯关"
                  title="小心科学闯关"
                  onClick={() => {
                    cancelVoice();
                    setOpen(false);
                    onOpenQuiz();
                  }}
                >
                  <UiIcon name="target" />
                </button>
              )}
              <button
                type="button"
                className="assistant-head-btn"
                aria-label="收起对话"
                title="收起对话"
                onClick={() => {
                  cancelVoice();
                  setOpen(false);
                }}
              >
                <UiIcon name="close" />
              </button>
            </div>
          </header>

          <div
            className="assistant-log"
            ref={logRef}
            role="group"
            aria-label="对话记录"
            tabIndex={0}
          >
            {turns.map((turn) => {
              if (turn.role === "user") {
                return (
                  <p key={turn.id} className="assistant-bubble user">
                    {turn.image && (
                      <img className="assistant-turn-image" src={turn.image.dataUrl} alt="" />
                    )}
                    {turn.text}
                  </p>
                );
              }
              const visibleSources = turn.visibleSources ?? turn.sources.length;
              return (
                <div key={turn.id} className="assistant-bubble bot">
                  <img
                    className="assistant-turn-avatar"
                    src={xiaoxinFace}
                    alt=""
                    width={28}
                    height={28}
                  />
                  <div className="assistant-turn-body">
                    {turn.pending && !turn.text ? (
                      <p className="assistant-thinking">
                        {turn.sources.length > 0
                          ? `已找到 ${turn.sources.length} 条资料，正在作答…`
                          : turn.mode === "vision"
                            ? "正在识别图片…"
                            : "正在检索资料…"}
                      </p>
                    ) : (
                      <p
                        className={`assistant-text${turn.failed ? " failed" : ""}${
                          turn.pending ? " streaming" : ""
                        }`}
                      >
                        {turn.text}
                      </p>
                    )}
                    {turn.mode === "tot" && <p className="assistant-badge">深入模式</p>}
                    {turn.mode === "vision" && <p className="assistant-badge">教学图识别</p>}
                    {turn.degraded && <p className="assistant-badge">资料摘录 · AI 暂不可用</p>}
                    {turn.failed && turn.ask && (
                      <button
                        type="button"
                        className="assistant-retry"
                        disabled={busy}
                        onClick={() => void submit(turn.ask ?? "", turn.askImage ?? null)}
                      >
                        重试这个问题
                      </button>
                    )}
                    {turn.sources.length > 0
                      ? !turn.pending &&
                        visibleSources > 0 && (
                          <ol className="assistant-sources">
                            {turn.sources.slice(0, visibleSources).map((source) => (
                              <li key={`${source.n}-${source.url}`}>
                                <a href={source.url} target="_blank" rel="noreferrer">
                                  [{source.n}] {source.title}
                                </a>
                                <span className="assistant-source-meta">
                                  {source.sourceName}
                                  {source.license ? ` · ${source.license}` : ""}
                                </span>
                                {source.snippet && (
                                  <span className="assistant-snippet">{source.snippet}</span>
                                )}
                              </li>
                            ))}
                          </ol>
                        )
                      : turn.id !== "welcome" &&
                        turn.mode !== "vision" &&
                        !turn.pending &&
                        !turn.failed && <p className="assistant-nosource">本次未使用外部资料</p>}
                  </div>
                </div>
              );
            })}
          </div>

          <p className="visually-hidden" role="status">
            {notice}
          </p>

          <div className="assistant-dock">
            {turns.length <= 1 && (
              <div className="assistant-chips" aria-label="示例问题">
                {(ct ? [...SUGGESTIONS, "当前 CT 这一层有哪些结构？"] : SUGGESTIONS).map(
                  (question) => (
                    <button
                      key={question}
                      type="button"
                      className="chip"
                      disabled={busy}
                      onClick={() => void submit(question, null)}
                    >
                      {question}
                    </button>
                  ),
                )}
              </div>
            )}

            <form
              className="assistant-composer"
              onSubmit={(event) => {
                event.preventDefault();
                void submit(input);
              }}
            >
              {image && (
                <div className="assistant-attachment">
                  <img src={image.dataUrl} alt="" />
                  <div className="assistant-attachment-meta">
                    <span className="assistant-attachment-name">{image.name ?? "教学图片"}</span>
                    <label className="assistant-consent">
                      <input
                        type="checkbox"
                        checked={imageConsent}
                        onChange={(event) => {
                          setImageConsent(event.target.checked);
                          if (event.target.checked) setMediaError("");
                        }}
                      />
                      仅限教学示意图，不含病人信息
                    </label>
                  </div>
                  <button
                    type="button"
                    className="assistant-attachment-remove"
                    aria-label="移除图片"
                    onClick={clearImage}
                  >
                    <UiIcon name="close" />
                  </button>
                </div>
              )}
              <label htmlFor="assistant-question" className="visually-hidden">
                向助手提问
              </label>
              <textarea
                id="assistant-question"
                ref={inputRef}
                rows={1}
                maxLength={400}
                value={input}
                placeholder="问小心：例如左心室为什么比右心室壁厚？"
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void submit(input);
                  }
                }}
              />
              <div className="assistant-composer-bar">
                <div className="assistant-tools">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="visually-hidden"
                    aria-label="选择教学图片"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      void pickImage(file);
                    }}
                  />
                  <button
                    type="button"
                    className="assistant-tool"
                    aria-label="添加教学图片"
                    title="添加教学图片"
                    disabled={busy || imageBusy || recording || transcribing}
                    onClick={() => fileRef.current?.click()}
                  >
                    <UiIcon name="image" />
                  </button>
                  {voiceSupported && (
                    <button
                      type="button"
                      className={`assistant-tool${recording ? " is-recording" : ""}`}
                      aria-label={recording ? "结束录音并转写" : "语音输入"}
                      title={recording ? "结束录音并转写" : "语音输入"}
                      aria-pressed={recording}
                      disabled={busy || imageBusy || transcribing}
                      onClick={toggleRecording}
                    >
                      <UiIcon name={recording ? "stop" : "mic"} />
                    </button>
                  )}
                </div>
                {busy ? (
                  <button
                    type="button"
                    className="assistant-send"
                    aria-label="停止"
                    title="停止"
                    onClick={stop}
                  >
                    <UiIcon name="stop" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="assistant-send"
                    aria-label="发送"
                    title="发送"
                    disabled={
                      (!input.trim() && !image) ||
                      Boolean(image && !imageConsent) ||
                      imageBusy ||
                      recording ||
                      transcribing
                    }
                  >
                    <UiIcon name="send" />
                  </button>
                )}
              </div>
              {(recording || transcribing || imageBusy || mediaError) && (
                <p className={mediaError ? "assistant-media-error" : "assistant-media-state"}>
                  {mediaError ||
                    (recording
                      ? `正在聆听 ${formatRecordingTime(recordMs)} / 1:00`
                      : imageBusy
                        ? "正在处理图片…"
                        : "正在转写…")}
                </p>
              )}
            </form>

            <p className="assistant-foot">教学示意 · 不提供医疗建议 · 请勿上传病人影像或人脸</p>
          </div>
        </section>
      )}

      {tipOpen && !open && (
        <div className="assistant-tip" role="note">
          <p className="assistant-tip-text">{TIP_TEXT}</p>
          {onOpenQuiz && (
            <div className="assistant-tip-actions">
              <button
                type="button"
                className="assistant-tip-btn"
                onClick={() => {
                  setTipOpen(false);
                  onOpenQuiz();
                }}
              >
                <UiIcon name="target" /> 快问快答
              </button>
            </div>
          )}
          <button
            type="button"
            className="assistant-tip-close"
            aria-label="关掉这条提示"
            onClick={() => setTipOpen(false)}
          >
            ×
          </button>
        </div>
      )}

      <button
        ref={launcherRef}
        type="button"
        className={`assistant-launcher${dragging ? " is-dragging" : ""}${nodding ? " is-nodding" : ""}${
          peeking ? " is-peeking" : ""
        }`}
        style={
          peeking
            ? ({
                "--assistant-peek-x": `${peekShift.x}px`,
                "--assistant-peek": `${peekShift.y}px`,
                "--assistant-peek-clip": peekShift.clip ?? "none",
              } as CSSProperties)
            : undefined
        }
        aria-expanded={open}
        aria-controls={open ? "assistant-panel" : undefined}
        onPointerDown={startDrag}
        onPointerEnter={() => {
          noteActivity();
        }}
        onPointerLeave={() => {
          noteActivity();
        }}
        onPointerMove={(event) => {
          noteActivity();
          moveDrag(event);
        }}
        onFocus={noteActivity}
        onBlur={noteActivity}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClick={() => {
          if (suppressClickRef.current) {
            suppressClickRef.current = false;
            return;
          }
          noteActivity();
          setTipOpen(false);
          if (peeking) {
            playNod();
            setPeeking(false);
            if (peekOpenTimer.current !== null) window.clearTimeout(peekOpenTimer.current);
            peekOpenTimer.current = window.setTimeout(() => {
              peekOpenTimer.current = null;
              setOpen(true);
            }, PEEK_RETURN_MS);
            return;
          }
          if (!open) playNod();
          else cancelVoice();
          setOpen((value) => !value);
        }}
      >
        <span className="assistant-launcher-body" aria-hidden="true">
          <img
            src={xiaoxinSit}
            alt=""
            width={364}
            height={560}
            decoding="async"
            draggable={false}
          />
        </span>
        <span className="visually-hidden">{open ? "收起小心" : "问问小心"}</span>
      </button>
    </div>
  );
}

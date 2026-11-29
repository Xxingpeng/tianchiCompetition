import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "textarea:not([disabled])",
  "iframe",
  "audio[controls]",
  "video[controls]",
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]:not([tabindex="-1"])',
].join(",");

function focusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (element) =>
      !element.hasAttribute("hidden") &&
      !element.hasAttribute("inert") &&
      element.getAttribute("aria-hidden") !== "true",
  );
}

/**
 * 模态层通用可访问性：焦点陷阱 + 背景 inert + body 滚动锁 + Esc 关闭 + 焦点归还。
 * 背景通过逐级给模态的兄弟节点加 inert 实现，不依赖 portal 挂载位置。
 */
export function useModalA11y(
  containerRef: RefObject<HTMLElement | null>,
  active: boolean,
  onClose?: () => void,
): void {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!active) return;
    const container = containerRef.current;
    if (!container) return;
    const root: HTMLElement = container;

    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const bodyStyle = document.body.style;
    const previousOverflow = bodyStyle.overflow;
    const previousPaddingRight = bodyStyle.paddingRight;
    const scrollbar = Math.max(0, window.innerWidth - document.documentElement.clientWidth);
    bodyStyle.overflow = "hidden";
    if (scrollbar > 0) bodyStyle.paddingRight = `${scrollbar}px`;

    const inerted: HTMLElement[] = [];
    let node: HTMLElement | null = root;
    while (node && node !== document.body) {
      const parent: HTMLElement | null = node.parentElement;
      if (!parent) break;
      for (const sibling of Array.from(parent.children)) {
        if (sibling === node || !(sibling instanceof HTMLElement)) continue;
        if (sibling.hasAttribute("inert")) continue;
        sibling.setAttribute("inert", "");
        inerted.push(sibling);
      }
      node = parent;
    }

    const focusTimer = window.setTimeout(() => {
      const first =
        root.querySelector<HTMLElement>("[data-autofocus]") ?? focusableElements(root)[0] ?? root;
      first.focus({ preventScroll: true });
    }, 0);

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape" && onCloseRef.current) {
        event.preventDefault();
        // 只关最上层弹窗：阻止事件继续冒泡到整页的 Esc 处理器。
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusableElements(root);
      if (items.length === 0) {
        event.preventDefault();
        root.focus({ preventScroll: true });
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const activeElement = document.activeElement;
      if (!root.contains(activeElement)) {
        event.preventDefault();
        first.focus({ preventScroll: true });
        return;
      }
      if (event.shiftKey && activeElement === first) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!event.shiftKey && activeElement === last) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    }

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKeyDown, true);
      for (const element of inerted) element.removeAttribute("inert");
      bodyStyle.overflow = previousOverflow;
      bodyStyle.paddingRight = previousPaddingRight;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [active, containerRef]);
}

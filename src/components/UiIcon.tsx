import type { ReactNode } from "react";

const PATHS = {
  drop: <path d="M8 1.9c2.2 2.7 4 4.9 4 7a4 4 0 1 1-8 0c0-2.1 1.8-4.3 4-7Z" />,
  scan: (
    <>
      <path d="M2.5 5.4V3.9c0-.77.63-1.4 1.4-1.4h1.5M10.6 2.5h1.5c.77 0 1.4.63 1.4 1.4v1.5M13.5 10.6v1.5c0 .77-.63 1.4-1.4 1.4h-1.5M5.4 13.5H3.9c-.77 0-1.4-.63-1.4-1.4v-1.5" />
      <circle cx="8" cy="8" r="2" />
    </>
  ),
  target: (
    <>
      <circle cx="8" cy="8" r="5.4" />
      <circle cx="8" cy="8" r="2.2" />
    </>
  ),
  cube: (
    <>
      <path d="M8 1.9 13.4 5v6L8 14.1 2.6 11V5L8 1.9Z" />
      <path d="M2.8 5.1 8 8.2l5.2-3.1M8 8.2v5.7" />
    </>
  ),
  flask: (
    <>
      <path d="M6.4 2.4h3.2M7 2.6v3.9L3.9 12a1.2 1.2 0 0 0 1 1.8h6.2a1.2 1.2 0 0 0 1-1.8L9 6.5V2.6" />
      <path d="M5.3 10.4h5.4" />
    </>
  ),
  play: <path d="M5.8 3.9v8.2L12.2 8 5.8 3.9Z" />,
  pause: <path d="M6 3.9v8.2M10 3.9v8.2" />,
  restart: (
    <>
      <path d="M3.4 8a4.6 4.6 0 1 1 1.4 3.3" />
      <path d="M3.2 4.6v3.5h3.5" />
    </>
  ),
  check: <path d="m3.5 8.4 2.9 2.9 6.1-6.6" />,
  mic: (
    <>
      <rect x="6" y="2.2" width="4" height="7" rx="2" />
      <path d="M3.8 7.6a4.2 4.2 0 0 0 8.4 0M8 11.8v2M5.8 13.8h4.4" />
    </>
  ),
  image: (
    <>
      <rect x="2.4" y="3.2" width="11.2" height="9.6" rx="1.4" />
      <circle cx="5.9" cy="6.4" r="1.1" />
      <path d="m3.2 11.6 3.1-3.1 2.4 2.4 1.7-1.7 2.4 2.4" />
    </>
  ),
  stop: <rect x="4.6" y="4.6" width="6.8" height="6.8" rx="1" fill="currentColor" stroke="none" />,
  send: <path d="M8 13.2V3.4M4.3 7.1 8 3.4l3.7 3.7" />,
  "arrow-left": <path d="M13 8H3M6.5 4.5 3 8l3.5 3.5" />,
  "chevron-left": <path d="M10 3.5 5.5 8l4.5 4.5" />,
  "chevron-right": <path d="M6 3.5 10.5 8 6 12.5" />,
  "chevron-down": <path d="M3.5 6 8 10.5 12.5 6" />,
  close: <path d="M4 4l8 8M12 4l-8 8" />,
} satisfies Record<string, ReactNode>;

export type UiIconName = keyof typeof PATHS;

export function UiIcon({ name }: { name: UiIconName }) {
  return (
    <svg
      className="ui-icon"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}

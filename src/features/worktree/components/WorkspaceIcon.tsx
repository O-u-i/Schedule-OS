import type { SVGProps } from "react";

const paths = {
  plus: "M12 5v14M5 12h14",
  search: "m20 20-4.3-4.3M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15",
  folder: "M3 7h6l2-2h10v15H3z",
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  chevron: "m9 5 7 7-7 7",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  "arrow-left": "m10 5-7 7 7 7M3 12h18",
  "arrow-up-right": "M7 17 17 7M7 7h10v10",
  select: "m5 3 14 10-7 1-3 7z",
  hand: "M8 12V6a2 2 0 0 1 4 0v5-7a2 2 0 0 1 4 0v7-5a2 2 0 0 1 4 0v9c0 4-2 7-6 7h-1c-3 0-5-2-7-5l-3-5a2 2 0 0 1 3-2l2 2",
  fit: "M8 3H3v5M16 3h5v5M21 16v5h-5M8 21H3v-5M8 8h8v8H8z",
  layout: "M3 3h7v7H3zM14 3h7v7h-7zM8 14h8v7H8zM7 10v2h10v-2M12 12v2",
  lock: "M6 10h12v11H6zM8 10V6a4 4 0 0 1 8 0v4",
  unlock: "M6 10h12v11H6zM8 10V6a4 4 0 0 1 8 0",
  home: "m3 10 9-7 9 7M5 9v12h14V9M9 21v-7h6v7",
  undo: "M9 4 3 10l6 6M3 10h11a6 6 0 0 1 0 12",
  redo: "m15 4 6 6-6 6M21 10H10a6 6 0 0 0 0 12",
  close: "m6 6 12 12M6 18 18 6",
  star: "m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z",
  check: "m5 12 4 4L19 6",
  info: "M12 11v6M12 7h.01M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0",
  edit: "m14 5 5 5M4 20l5-1L21 7l-5-5L4 14z",
  archive: "M3 3h18v5H3zM5 8v13h14V8M9 12h6",
  trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7",
  copy: "M8 8h13v13H8zM16 8V3H3v13h5",
  panel: "M3 3h18v18H3zM9 3v18",
  minus: "M5 12h14",
  file: "M6 3h8l5 5v13H6zM14 3v6h5M9 13h7M9 17h7",
  "folder-plus": "M3 7h6l2-2h10v14H3zM12 12h6M15 9v6",
  "file-plus": "M6 3h8l5 5v13H6zM14 3v6h5M12 13v6M9 16h6",
  "collapse-all": "M4 4h16v16H4zM7 8h10M7 12h10M7 16h10",
  "expand-all": "M4 4h16v16H4zM7 8h4M9 6v4M13 8h4M15 6v4M7 15h10M9 13v4M15 13v4",
  "sort-asc": "M4 7h10M4 12h7M4 17h4M18 19V5M15 8l3-3 3 3",
  "sort-desc": "M4 7h4M4 12h7M4 17h10M18 5v14M15 16l3 3 3-3"
} as const;
export type WorkspaceIconName = keyof typeof paths;
export function WorkspaceIcon({ name, ...props }: SVGProps<SVGSVGElement> & { name: WorkspaceIconName }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...props}><path d={paths[name]} /></svg>;
}

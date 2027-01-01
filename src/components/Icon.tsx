const paths: Record<string, string> = {
  plus: "M5 12h14M12 5v14",
  minus: "M5 12h14",
  down: "m6 9 6 6 6-6",
  left: "m15 5-7 7 7 7",
  right: "m9 5 7 7-7 7",
  next: "M4 12h16m-7-7 7 7-7 7",
  back: "M20 12H4m7-7-7 7 7 7",
  close: "M6 6l12 12M6 18 18 6",
  check: "m4 12 5 5L20 6",
  undo: "M3 5v7h7M3 12c3-6 9-8 14-5s5 10 1 13",
  redo: "M21 5v7h-7m7 0c-3-6-9-8-14-5S2 17 6 20",
  pen: "M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4",
  help: "M22 12a10 10 0 1 0-20 0 10 10 0 1 0 20 0M9 9a3 3 0 1 1 4.5 2.6Q12 12.5 12 14m0 3h.01",
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  layout: "M3 3h18v18H3zM11 3v18m1-10h9",
  fit: "M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6",
  sort: "M7 3v18m-4-4 4 4 4-4M17 21V3l-4 4m4-4 4 4",
  magic: "m4 20 12-12-2-2L2 18zM11 9l2 2M6 2v6M3 5h6m10 6v8m-4-4h8M19 1v5m-2.5-2.5h5",
  image: "M3 3h18v18H3zM3 17l5-5 4 4 4-5 5 6M11 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0",
  download: "M12 2v13m-5-5 5 5 5-5M3 15v6h18v-6",
  swap: "M3 7h17l-4-4m4 14H3l4 4",
  resize: "M5 3h16v16m-18-8h10v10H3zM13 11l7-7",
  rotate: "M4 4v6h6M4 10a8.5 8.5 0 1 1 1 7",
  trash: "M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7",
  paper: "M5 2h10l4 4v16H5zM15 2v5h4M9 12h6m-6 4h6",
  arrowup: "M12 20V4m-6 6 6-6 6 6",
  arrowdown: "M12 4v16m-6-6 6 6 6-6",
  ruler2: "M2 16 16 2l6 6L8 22zM6 12l3 3m0-6 2 2m1-5 3 3",
  path: "M3 15a12 12 0 0 1 12-12 6 6 0 0 1 6 6q-1 10-10 12a7 7 0 0 1-8-6ZM4 20 19 5",
  crop: "M6 2v16h16M2 6h16v16",
  menu: "M3 5h18M3 12h18M3 19h18",
  clockwise: "M20 3v6h-6M20 9a8.5 8.5 0 1 0 -1 9",
  list: "M3 6h2m4 0h12M3 12h2m4 0h12M3 18h2m4 0h12",
  printer: "M6 8V3h12v5M6 18H3a1 1 0 0 1-1-1v-6a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v6a1 1 0 0 1-1 1h-3M6 14h12v7H6zM18 11h.5",
  book: "M12 6C9 4 5 4 2 4v15c3 0 7 0 10 2 3-2 7-2 10-2V4c-3 0-7 0-10 2Zm0 0v15",
  cut: "M9.2 6a3.2 3.2 0 1 0-6.4 0 3.2 3.2 0 1 0 6.4 0M9.2 18a3.2 3.2 0 1 0-6.4 0 3.2 3.2 0 1 0 6.4 0M8.5 8 21 20M8.5 16 21 4",
  lock: "M7 10h10q2 0 2 2v7q0 2-2 2H7q-2 0-2-2v-7q0-2 2-2ZM8 10V7a4 4 0 1 1 8 0v3m-4 5v2",
};

/** Decorative line icons. Buttons provide their own text or accessible name. */
export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

import type { ReactNode } from 'react'

const icons = {
  phone: <><rect x="6" y="2" width="12" height="20" rx="3" /><path d="M11 18h2" /></>,
  computer: <><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M12 17v4M7 21h10" /></>,
  moon: <path d="M21 13.4A9.1 9.1 0 1 1 10.6 3a7.4 7.4 0 0 0 10.4 10.4Z" />,
  sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></>,
  check: <path d="m5 12 4.5 4.5L19 7" strokeWidth="2.3" />,
  single: <><path d="m17 2 4 4-4 4M7 22l-4-4 4-4M3 11V9q0-3 3-3h15M21 13v2q0 3-3 3H3"/><path d="m10.5 10.5 2-1v5"/></>,
  waveform: <path d="M2 10v4M6 6v12M10 3v18M14 8v8M18 5v14M22 10v4" strokeWidth="2.2" />,
  library: <><path d="M4 5v14M9 5v14M14 5v14M17 6l4 12" /></>,
  playlist: <><path d="M3 5h14M3 10h14M3 15h8M17 13v7l4-2" /><path d="M17 13l4 2" /></>,
  history: <><path d="M3 11a9 9 0 1 1 2.8 6.5M3 5v6h6M12 7v5l3 2" /></>,
  video: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m10 9 5 3-5 3z" /></>,
  search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  import: <path d="M12 3v11m-4-4 4 4 4-4M4 15v5h16v-5" />,
  play: <path d="m9 5 11 7-11 7z" fill="currentColor" stroke="none" />,
  pause: <path d="M9 6v12m6-12v12" strokeWidth="3" />,
  previous: <><path d="M5 6v12" /><path d="M18 6 8 12l10 6z" fill="currentColor" stroke="none" /></>,
  next: <><path d="M19 6v12" /><path d="m6 6 10 6-10 6z" fill="currentColor" stroke="none" /></>,
  shuffle: <path d="M3 6h3c4 0 5 12 10 12h5m-4-4 4 4-4 4M3 18h3c4 0 5-12 10-12h5m-4-4 4 4-4 4" />,
  repeat: <path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3" />,
  volume: <><path d="M4 9h4l4-4v14l-4-4H4zM16 9a4 4 0 0 1 0 6m2-8a7 7 0 0 1 0 10" /></>,
  mute: <path d="M4 9h4l4-4v14l-4-4H4zm12 1 4 4m0-4-4 4" />,
  queue: <path d="M3 6h17M3 12h13M3 18h9m4-3 5 3-5 3z" />,
  lyrics: <><path d="M5 4h14v16H5zM8 8h8M8 12h8m-8 4h5" /></>,
  chevron: <path d="m9 18 6-6-6-6" />,
  up: <path d="m6 15 6-6 6 6" />,
  down: <path d="m6 9 6 6 6-6" />,
  close: <path d="m6 6 12 12m0-12L6 18" />,
  more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
  external: <path d="M13 5h6v6m0-6-8 8m6 0v6H5V7h6" />,
  headphones: <><path d="M4 14v-2a8 8 0 0 1 16 0v2M4 13h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zm16 0h-3a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2z" /></>,
} satisfies Record<string, ReactNode>

export function PlayerIcon({ name, size = 19 }: { name: keyof typeof icons, size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>
}

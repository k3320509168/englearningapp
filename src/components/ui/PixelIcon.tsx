import type { CSSProperties } from 'react';

export type PixelIconName =
  | 'sword'
  | 'team'
  | 'summon'
  | 'shield'
  | 'forge'
  | 'menu'
  | 'codex'
  | 'scroll'
  | 'help'
  | 'settings'
  | 'coin'
  | 'ticket'
  | 'play'
  | 'compass'
  | 'calendar'
  | 'pin'
  | 'flame'
  | 'crown'
  | 'speaker'
  | 'turtle'
  | 'mic'
  | 'bag'
  | 'back'
  | 'seal';

interface GlyphRect {
  x: number;
  y: number;
  w: number;
  h: number;
  c?: string;
}

const GLYPHS: Record<PixelIconName, GlyphRect[]> = {
  sword: [
    { x: 12, y: 1, w: 3, h: 3, c: '#d9ecff' },
    { x: 10, y: 3, w: 3, h: 3, c: '#b8d7ff' },
    { x: 8, y: 5, w: 3, h: 3, c: '#d9ecff' },
    { x: 6, y: 7, w: 3, h: 3, c: '#b8d7ff' },
    { x: 4, y: 8, w: 5, h: 2, c: '#ffd15c' },
    { x: 6, y: 10, w: 2, h: 4, c: '#d49f1a' },
    { x: 2, y: 11, w: 3, h: 3, c: '#8c5a3c' },
  ],
  team: [
    { x: 3, y: 2, w: 4, h: 4, c: '#ffd15c' },
    { x: 2, y: 7, w: 6, h: 6, c: '#4cc9f0' },
    { x: 9, y: 4, w: 4, h: 3, c: '#f1f0f8' },
    { x: 8, y: 8, w: 6, h: 5, c: '#6ee7a8' },
  ],
  summon: [
    { x: 6, y: 1, w: 4, h: 2, c: '#d8b4fe' },
    { x: 4, y: 3, w: 8, h: 4, c: '#a78bfa' },
    { x: 3, y: 7, w: 10, h: 4, c: '#7c5ce6' },
    { x: 6, y: 5, w: 3, h: 3, c: '#f3e8ff' },
    { x: 5, y: 11, w: 6, h: 2, c: '#ffd15c' },
    { x: 3, y: 13, w: 10, h: 2, c: '#d49f1a' },
  ],
  shield: [
    { x: 3, y: 2, w: 10, h: 2, c: '#ffd15c' },
    { x: 3, y: 4, w: 10, h: 5, c: '#4cc9f0' },
    { x: 6, y: 4, w: 4, h: 8, c: '#ffd15c' },
    { x: 4, y: 9, w: 8, h: 3, c: '#2385b0' },
    { x: 6, y: 12, w: 4, h: 2, c: '#ffd15c' },
  ],
  forge: [
    { x: 2, y: 4, w: 12, h: 3, c: '#b8c4e0' },
    { x: 4, y: 7, w: 8, h: 3, c: '#7f8db0' },
    { x: 5, y: 10, w: 6, h: 3, c: '#5f6b8c' },
    { x: 3, y: 13, w: 10, h: 2, c: '#ffd15c' },
  ],
  menu: [
    { x: 2, y: 3, w: 12, h: 2 },
    { x: 2, y: 7, w: 12, h: 2 },
    { x: 2, y: 11, w: 12, h: 2 },
  ],
  codex: [
    { x: 3, y: 2, w: 10, h: 12, c: '#8e6239' },
    { x: 4, y: 3, w: 8, h: 10, c: '#f3ecdc' },
    { x: 6, y: 5, w: 5, h: 2, c: '#a78bfa' },
    { x: 6, y: 8, w: 5, h: 1, c: '#7f6d94' },
    { x: 6, y: 10, w: 4, h: 1, c: '#7f6d94' },
    { x: 2, y: 2, w: 2, h: 12, c: '#ffd15c' },
  ],
  scroll: [
    { x: 3, y: 2, w: 10, h: 2, c: '#d49f1a' },
    { x: 4, y: 4, w: 8, h: 8, c: '#f3ecdc' },
    { x: 5, y: 6, w: 6, h: 1, c: '#7c5ce6' },
    { x: 5, y: 8, w: 5, h: 1, c: '#6e657d' },
    { x: 3, y: 12, w: 10, h: 2, c: '#d49f1a' },
  ],
  help: [
    { x: 5, y: 2, w: 6, h: 2, c: '#ffd15c' },
    { x: 9, y: 4, w: 3, h: 3, c: '#ffd15c' },
    { x: 7, y: 7, w: 3, h: 3, c: '#ffd15c' },
    { x: 7, y: 12, w: 3, h: 2, c: '#ffd15c' },
  ],
  settings: [
    { x: 6, y: 1, w: 4, h: 14, c: '#b8c4e0' },
    { x: 1, y: 6, w: 14, h: 4, c: '#b8c4e0' },
    { x: 3, y: 3, w: 10, h: 10, c: '#7f8db0' },
    { x: 6, y: 6, w: 4, h: 4, c: '#161838' },
  ],
  coin: [
    { x: 5, y: 2, w: 6, h: 12, c: '#ffd15c' },
    { x: 3, y: 4, w: 10, h: 8, c: '#ffd15c' },
    { x: 5, y: 4, w: 6, h: 8, c: '#ffe89c' },
    { x: 7, y: 5, w: 2, h: 6, c: '#d49f1a' },
  ],
  ticket: [
    { x: 1, y: 4, w: 14, h: 8, c: '#a78bfa' },
    { x: 3, y: 5, w: 10, h: 6, c: '#ffd15c' },
    { x: 10, y: 5, w: 1, h: 6, c: '#282e5b' },
    { x: 5, y: 7, w: 4, h: 2, c: '#282e5b' },
  ],
  play: [
    { x: 4, y: 2, w: 2, h: 12 },
    { x: 6, y: 3, w: 2, h: 10 },
    { x: 8, y: 5, w: 2, h: 6 },
    { x: 10, y: 7, w: 2, h: 2 },
  ],
  compass: [
    { x: 5, y: 2, w: 6, h: 12, c: '#4cc9f0' },
    { x: 2, y: 5, w: 12, h: 6, c: '#4cc9f0' },
    { x: 4, y: 4, w: 8, h: 8, c: '#1b2042' },
    { x: 8, y: 5, w: 3, h: 3, c: '#ff6b81' },
    { x: 5, y: 8, w: 3, h: 3, c: '#f1f0f8' },
  ],
  calendar: [
    { x: 2, y: 3, w: 12, h: 3, c: '#4cc9f0' },
    { x: 2, y: 6, w: 12, h: 8, c: '#f1f0f8' },
    { x: 4, y: 1, w: 2, h: 3, c: '#ffd15c' },
    { x: 10, y: 1, w: 2, h: 3, c: '#ffd15c' },
    { x: 4, y: 8, w: 3, h: 2, c: '#282e5b' },
    { x: 9, y: 8, w: 3, h: 2, c: '#282e5b' },
    { x: 4, y: 11, w: 3, h: 2, c: '#2f9e68' },
  ],
  pin: [
    { x: 5, y: 2, w: 6, h: 5, c: '#ff6b81' },
    { x: 4, y: 7, w: 8, h: 2, c: '#ffd15c' },
    { x: 7, y: 9, w: 2, h: 5, c: '#b8c4e0' },
  ],
  flame: [
    { x: 7, y: 1, w: 2, h: 3, c: '#ffe89c' },
    { x: 5, y: 4, w: 6, h: 4, c: '#ff9f43' },
    { x: 4, y: 7, w: 8, h: 5, c: '#ff6b81' },
    { x: 6, y: 9, w: 4, h: 4, c: '#ffd15c' },
    { x: 5, y: 12, w: 6, h: 2, c: '#ff9f43' },
  ],
  crown: [
    { x: 2, y: 4, w: 2, h: 6, c: '#ffd15c' },
    { x: 7, y: 3, w: 2, h: 7, c: '#ffd15c' },
    { x: 12, y: 4, w: 2, h: 6, c: '#ffd15c' },
    { x: 2, y: 8, w: 12, h: 4, c: '#ffd15c' },
    { x: 4, y: 10, w: 2, h: 1, c: '#4cc9f0' },
    { x: 10, y: 10, w: 2, h: 1, c: '#ff6b81' },
  ],
  speaker: [
    { x: 2, y: 6, w: 3, h: 4 },
    { x: 5, y: 4, w: 2, h: 8 },
    { x: 7, y: 2, w: 2, h: 12 },
    { x: 11, y: 5, w: 1, h: 6, c: '#ffd15c' },
    { x: 13, y: 3, w: 1, h: 10, c: '#ffd15c' },
  ],
  turtle: [
    { x: 4, y: 5, w: 7, h: 5, c: '#6ee7a8' },
    { x: 6, y: 4, w: 3, h: 1, c: '#2f9e68' },
    { x: 11, y: 7, w: 3, h: 3, c: '#a3f0c4' },
    { x: 4, y: 10, w: 2, h: 2, c: '#2f9e68' },
    { x: 9, y: 10, w: 2, h: 2, c: '#2f9e68' },
  ],
  mic: [
    { x: 6, y: 2, w: 4, h: 6, c: '#ffd15c' },
    { x: 4, y: 6, w: 1, h: 3, c: '#b8c4e0' },
    { x: 11, y: 6, w: 1, h: 3, c: '#b8c4e0' },
    { x: 5, y: 9, w: 6, h: 1, c: '#b8c4e0' },
    { x: 7, y: 10, w: 2, h: 3, c: '#b8c4e0' },
    { x: 5, y: 13, w: 6, h: 1, c: '#b8c4e0' },
  ],
  bag: [
    { x: 6, y: 2, w: 4, h: 2, c: '#ffd15c' },
    { x: 3, y: 4, w: 10, h: 10, c: '#d96459' },
    { x: 4, y: 7, w: 8, h: 2, c: '#ffd15c' },
  ],
  back: [
    { x: 3, y: 7, w: 10, h: 2 },
    { x: 5, y: 5, w: 2, h: 6 },
    { x: 7, y: 3, w: 2, h: 2 },
    { x: 7, y: 11, w: 2, h: 2 },
  ],
  seal: [
    { x: 6, y: 1, w: 4, h: 2, c: '#ffd15c' },
    { x: 4, y: 3, w: 8, h: 10, c: '#d49f1a' },
    { x: 2, y: 5, w: 12, h: 6, c: '#ffd15c' },
    { x: 6, y: 5, w: 4, h: 6, c: '#ffe89c' },
    { x: 6, y: 13, w: 4, h: 2, c: '#ffd15c' },
  ],
};

export function PixelIcon({
  name,
  size = 16,
  className = '',
  style,
}: {
  name: PixelIconName;
  size?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const rects = GLYPHS[name];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      shapeRendering="crispEdges"
      className={`pixel-icon ${className}`.trim()}
      style={style}
    >
      {rects.map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} fill={r.c ?? 'currentColor'} />
      ))}
    </svg>
  );
}

import type { Palette } from "./theme";

function svg(body: string, width: number, height: number, viewBox = `0 0 ${width} ${height}`, attrs = `fill="none"`) {
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${viewBox}" ${attrs}>${body}</svg>`)}`;
}

function paint(body: string, color: string) {
  return body.replaceAll("currentColor", color);
}

/** oink-ui 1.0.11 Icon chrome: 20×20, stroke 1.8, round caps/joins. */
export function okIcon(body: string, color: string, size = 20) {
  return svg(
    paint(body, color),
    size,
    size,
    "0 0 20 20",
    `fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"`,
  );
}

function glyphSvg(body: string, color: string) {
  return svg(
    body,
    16,
    16,
    "0 0 16 16",
    `fill="none" stroke="${color}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"`,
  );
}

/** Paths copied from oink-ui 1.0.11 `ICONS`. */
export const ICONS = {
  search: `<circle cx="9" cy="9" r="5.5"/><path d="M13.2 13.2L17 17"/>`,
  check: `<path d="M4.500 10.500l3.500 3.500 7.500-8"/>`,
  x: `<path d="M5.500 5.500l9 9M14.500 5.500l-9 9"/>`,
  plus: `<path d="M10 4.500v11M4.500 10h11"/>`,
  minus: `<path d="M4.500 10h11"/>`,
  "chevron-right": `<path d="M7.500 4.500L13 10l-5.500 5.500"/>`,
  "chevron-down": `<path d="M4.500 7.500L10 13l5.500-5.500"/>`,
  sun: `<circle cx="10" cy="10" r="3.300"/><path d="M10 2.500v1.800M10 15.700v1.800M2.500 10h1.800M15.700 10h1.800M4.700 4.700L6 6M14 14l1.300 1.300M4.700 15.300L6 14M14 6l1.300-1.300"/>`,
  moon: `<path d="M16.500 11.800A7 7 0 1 1 8.200 3.500a5.500 5.500 0 0 0 8.300 8.300z"/>`,
  monitor: `<rect x="3" y="4" width="14" height="9.500" rx="2.200"/><path d="M7.500 16.500h5M10 13.500v3"/>`,
  copy: `<rect x="7" y="7" width="9.500" height="9.500" rx="2.500"/><path d="M13 7V5.500A2 2 0 0 0 11 3.500H5.500a2 2 0 0 0-2 2V11a2 2 0 0 0 2 2H7"/>`,
  play: `<path d="M7 4.600v10.800a.7.700 0 0 0 1.100.600l8-5.400a.7.700 0 0 0 0-1.200l-8-5.400A.7.700 0 0 0 7 4.600z" fill="currentColor" stroke="none"/>`,
  replay: `<path d="M4.300 10a5.700 5.700 0 1 0 1.900-4.200M4 3.500v3h3"/>`,
  info: `<circle cx="10" cy="10" r="7"/><path d="M10 9.300v4.200M10 6.500v.1"/>`,
  alert: `<path d="M10 3.500l7 12.500H3l7-12.500zM10 8.500v3.200M10 14v.1"/>`,
  trash: `<path d="M4.500 6h11M8 6V4.500h4V6M6 6l.7 8.800a1.600 1.600 0 0 0 1.600 1.500h3.400a1.600 1.600 0 0 0 1.600-1.500L14 6"/>`,
  edit: `<path d="M4 16l.8-3.300L13.400 4a1.700 1.700 0 0 1 2.400 0l.2.2a1.700 1.700 0 0 1 0 2.400L7.300 15.200 4 16z"/>`,
  folder: `<path d="M3.500 6A1.500 1.500 0 0 1 5 4.500h3l1.800 2H15A1.500 1.500 0 0 1 16.500 8v6.500A1.500 1.500 0 0 1 15 16H5a1.500 1.500 0 0 1-1.500-1.500V6z"/>`,
  link: `<path d="M8.500 11.500a3.200 3.200 0 0 0 4.500 0L15.500 9A3.200 3.200 0 0 0 11 4.500l-.8.8"/><path d="M11.500 8.500a3.200 3.200 0 0 0-4.500 0L4.500 11A3.200 3.200 0 0 0 9 15.500l.8-.8"/>`,
  external: `<path d="M11.500 4H16v4.500M16 4l-7 7M14 11.500V15a1.500 1.500 0 0 1-1.500 1.500H5A1.500 1.500 0 0 1 3.500 15V7.500A1.500 1.500 0 0 1 5 6h3.500"/>`,
  eye: `<path d="M2.500 10S5.200 5 10 5s7.500 5 7.500 5-2.700 5-7.500 5-7.500-5-7.500-5z"/><circle cx="10" cy="10" r="2.300"/>`,
  "eye-off": `<path d="M8.300 5.200A7 7 0 0 1 10 5c4.800 0 7.500 5 7.500 5a12.500 12.500 0 0 1-1.900 2.500M12.900 14.300A6.500 6.500 0 0 1 10 15c-4.800 0-7.500-5-7.500-5a12.300 12.300 0 0 1 3.300-3.700M3.500 3.500l13 13M8.400 8.400a2.300 2.300 0 0 0 3.200 3.200"/>`,
  lock: `<rect x="4.500" y="9" width="11" height="7.500" rx="2"/><path d="M7 9V6.500a3 3 0 0 1 6 0V9"/>`,
  "arrow-left": `<path d="M16 10H4M8.500 5.500L4 10l4.500 4.500"/>`,
  "arrow-right": `<path d="M4 10h12M11.500 5.500L16 10l-4.500 4.500"/>`,
  refresh: `<path d="M16 10a6 6 0 0 1-10.600 3.800M4 10a6 6 0 0 1 10.600-3.800M14.500 3v3.200h-3.200M5.500 17v-3.200h3.200"/>`,
  menu: `<path d="M3.500 6h13M3.500 10h13M3.500 14h13"/>`,
  sidebar: `<rect x="3" y="4" width="14" height="12" rx="2"/><path d="M8 4v12"/>`,
  close: `<path d="M5.500 5.500l9 9M14.500 5.500l-9 9"/>`,
  "check-circle": `<circle cx="10" cy="10" r="7"/><path d="M6.800 10.300l2.200 2.200 4.200-4.600"/>`,
  "x-circle": `<circle cx="10" cy="10" r="7"/><path d="M7.500 7.500l5 5M12.500 7.500l-5 5"/>`,
  globe: `<circle cx="10" cy="10" r="7"/><path d="M3 10h14M10 3c2 2.200 3 4.500 3 7s-1 4.800-3 7c-2-2.200-3-4.500-3-7s1-4.800 3-7z"/>`,
  settings: `<path d="M8.600 3h2.800l.5 2 1.800 1 2-.6 1.400 2.400-1.500 1.500v1.400l1.500 1.500-1.400 2.400-2-.6-1.800 1-.5 2H8.600l-.5-2-1.800-1-2 .6-1.400-2.400 1.500-1.500V9.300L2.900 7.800l1.400-2.400 2 .6 1.800-1z"/><circle cx="10" cy="10" r="2.500"/>`,
  layout: `<rect x="3" y="3.500" width="14" height="13" rx="2.500"/><path d="M3 8h14M8 8v8.500"/>`,
  command: `<path d="M7.500 7.500h5v5h-5zM7.500 7.500h-2a2 2 0 1 1 2-2zM12.500 7.500v-2a2 2 0 1 1 2 2zM12.500 12.500h2a2 2 0 1 1-2 2zM7.500 12.500v2a2 2 0 1 1-2-2z"/>`,
} as const;

export type IconName = keyof typeof ICONS;

export function uiIcon(name: IconName, color: string, size = 20) {
  return okIcon(ICONS[name], color, size);
}

/** Original DesktopWindow Lockup, dynamically themed. */
export function lockupIcon(p: Palette) {
  return svg(
    `<g transform="translate(8 9.5)">
      <path d="M20.5 32C20.5 46 31 54.5 45 54.5A9.5 9.5 0 1 0 36.3 41.2" fill="none" stroke="${p.accent}" stroke-width="5.5" stroke-linecap="round"/>
      <path d="M9 6V39L33.5 29.5Q23.5 15.5 9 6Z" fill="${p.lockupInk}" stroke="${p.lockupInk}" stroke-width="5" stroke-linejoin="round"/>
    </g>
    <g transform="translate(88 17) scale(0.72)" fill="none" stroke="${p.lockupInk}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="32" cy="32" r="26.5"/>
      <path d="M79.5 25.5V58.5"/>
      <circle cx="79.5" cy="7" r="6.8" fill="${p.lockupInk}" stroke="none"/>
      <path d="M102.5 25.5V58.5M102.5 38.5a13 13 0 0 1 26 0V58.5"/>
      <path d="M151.5 5.5V58.5M151.5 44L172 25.5M159.5 37.5L174.5 58.5"/>
    </g>`,
    113,
    40,
    "0 0 226 80",
  );
}

/** oink-ui MenuRadioItem check: 16×16, stroke 2.4. */
export function menuCheckIcon(color: string) {
  return svg(
    `<path d="M3.6 8.4l2.9 2.9 5.900-6.400"/>`,
    16,
    16,
    "0 0 16 16",
    `fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"`,
  );
}

export function unlockIcon(color: string, size = 17) {
  return okIcon(`<rect x="4.5" y="9" width="11" height="7.5" rx="2"/><path d="M7.2 9V6.6a2.8 2.8 0 0 1 5.5-.7"/>`, color, size);
}

export function eyeOffMenuIcon(color: string, size = 17) {
  return okIcon(`<path d="M3 10s2.6-5 7-5 7 5 7 5-2.6 5-7 5-7-5-7-5Z"/><circle cx="10" cy="10" r="2.2"/><path d="M4 4l12 12"/>`, color, size);
}

export function pauseMenuIcon(color: string, size = 17) {
  return okIcon(`<path d="M7.4 5v10M12.6 5v10"/>`, color, size);
}

export function leaveMenuIcon(color: string, size = 17) {
  return okIcon(`<path d="M8.2 3.6H5.4a1.8 1.8 0 0 0-1.8 1.8v9.2a1.8 1.8 0 0 0 1.8 1.8h2.8M12.6 6.6 16 10l-3.4 3.4M16 10H8.4"/>`, color, size);
}

export function blockMenuIcon(color: string, size = 17) {
  return okIcon(`<circle cx="10" cy="10" r="6.6"/><path d="M5.3 5.3l9.4 9.4"/>`, color, size);
}

export function quitIcon(color: string, size = 20) {
  return okIcon(`<path d="M10 3.2v6.3M6.1 5.6a6.2 6.2 0 1 0 7.8 0"/>`, color, size);
}

export function undoIcon(color: string, size = 20) {
  return okIcon(`<path d="M7.2 4.6 3.8 8l3.4 3.4M4.3 8h7.2a4.2 4.2 0 0 1 0 8.4H9.2"/>`, color, size);
}

export function redoIcon(color: string, size = 20) {
  return okIcon(`<path d="M12.8 4.6 16.2 8l-3.4 3.4M15.7 8H8.5a4.2 4.2 0 0 0 0 8.4h2.3"/>`, color, size);
}

export function compactIcon(color: string, size = 20) {
  return okIcon(
    `<path d="M2 10h5M18 10h-5"/>
     <path d="M10 2v1.2M10 6.9v1.2M10 11.9v1.2M10 16.8v1.2"/>
     <path d="M15.5 7.5 13 10l2.5 2.5M4.5 12.5 7 10 4.5 7.5"/>`,
    color,
    size,
  );
}

export function paletteIcon(color: string, size = 20) {
  return okIcon(
    `<path d="M10 2.8a7.2 7.2 0 0 0 0 14.4c1 0 1.5-.6 1.5-1.4 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.8.7-1.5 1.5-1.5h1.6a3.9 3.9 0 0 0 3.9-3.9C17.7 5.6 14.3 2.8 10 2.8z"/>
     <circle cx="6.4" cy="9.4" r=".9" fill="${color}" stroke="none"/>
     <circle cx="8.6" cy="6.2" r=".9" fill="${color}" stroke="none"/>
     <circle cx="12.4" cy="6.4" r=".9" fill="${color}" stroke="none"/>`,
    color,
    size,
  );
}

export function keyboardNavIcon(color: string, size = 20) {
  return okIcon(
    `<rect x="2.2" y="4.8" width="15.6" height="10.4" rx="2"/>
     <path d="M5.5 8.2h.01M8.5 8.2h.01M11.5 8.2h.01M14.5 8.2h.01M6.5 11.8h7"/>`,
    color,
    size,
  );
}

export function clipboardNavIcon(color: string, size = 20) {
  return okIcon(
    `<path d="M7.2 3.8H6A2 2 0 0 0 4 5.8v9.4a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V5.8a2 2 0 0 0-2-2h-1.2"/>
     <rect x="7.2" y="2.4" width="5.6" height="3" rx="1.1"/>`,
    color,
    size,
  );
}

export function speakerNavIcon(color: string, size = 20) {
  return okIcon(
    `<path d="M3 7.6h2.6L9.4 4.4v11.2L5.6 12.4H3z"/>
     <path d="M12.6 7.2a3.6 3.6 0 0 1 0 5.6M14.8 5a6.6 6.6 0 0 1 0 10"/>`,
    color,
    size,
  );
}

export function pulseNavIcon(color: string, size = 20) {
  return okIcon(`<path d="M2.5 10.5h3.2l2-5 3.4 9 2-4h4.4"/>`, color, size);
}

export function winMinIcon(color: string) {
  return svg(`<path d="M0 5.5h10" fill="none" stroke="${color}" stroke-width="1"/>`, 10, 10, "0 0 10 10");
}

export function winMaxIcon(color: string) {
  return svg(`<rect x=".5" y=".5" width="9" height="9" rx="1" fill="none" stroke="${color}" stroke-width="1"/>`, 10, 10, "0 0 10 10");
}

export function winRestoreIcon(color: string) {
  return svg(`<path d="M2.5 2.5V1.5A1 1 0 0 1 3.5.5h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-1M1.5 2.5h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1z" fill="none" stroke="${color}" stroke-width="1"/>`, 10, 10, "0 0 10 10");
}

export function winCloseIcon(color: string) {
  return svg(`<path d="M.5.5l9 9M9.5.5l-9 9" fill="none" stroke="${color}" stroke-width="1"/>`, 10, 10, "0 0 10 10");
}

export function coffeeIcon(color: string) {
  return svg(
    `<path d="M1.4 6.2h10.2v3.9a4.1 4.1 0 0 1-4.1 4.1H5.5a4.1 4.1 0 0 1-4.1-4.1Z" fill="${color}"/>
     <path d="M11.6 7.4h1a2.05 2.05 0 0 1 0 4.1h-1.2" fill="none" stroke="${color}" stroke-width="1.6"/>
     <path d="M4.6 1.6c-.65.8-.65 1.6 0 2.4M7.6 1.6c-.65.8-.65 1.6 0 2.4" fill="none" stroke="${color}" stroke-width="1.3" stroke-linecap="round"/>`,
    16,
    16,
  );
}

export function githubIcon(color: string) {
  return svg(
    `<path fill="${color}" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/>`,
    16,
    16,
    "0 0 16 16",
    `fill="${color}"`,
  );
}

export function wordmarkIcon(color: string) {
  return svg(
    `<g fill="none" stroke="${color}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="32" cy="32" r="26.5"/>
      <path d="M79.5 25.5V58.5"/>
      <circle cx="79.5" cy="7" r="6.8" fill="${color}" stroke="none"/>
      <path d="M102.5 25.5V58.5M102.5 38.5a13 13 0 0 1 26 0V58.5"/>
      <path d="M151.5 5.5V58.5M151.5 44L172 25.5M159.5 37.5L174.5 58.5"/>
    </g>`,
    91,
    33,
    "-1 -1 183 67",
  );
}

export function macAppIcon(accent: string) {
  return svg(
    `<rect x="8" y="8" width="240" height="240" rx="56" fill="#1B1E28"/>
     <g transform="translate(22.4 22.4) scale(3.3)">
       <g transform="translate(0 1.5)">
         <path d="M20.5 32C20.5 46 31 54.5 45 54.5A9.5 9.5 0 1 0 36.3 41.2" fill="none" stroke="${accent}" stroke-width="5.5" stroke-linecap="round"/>
         <path d="M9 6V39L33.5 29.5Q23.5 15.5 9 6Z" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="5" stroke-linejoin="round"/>
       </g>
     </g>`,
    76,
    76,
    "8 8 240 240",
  );
}

export function winAppIcon(accent: string) {
  return svg(
    `<rect x="8" y="8" width="240" height="240" rx="44" fill="#1B1E28"/>
     <g transform="translate(22.4 22.4) scale(3.3)">
       <g transform="translate(0 1.5)">
         <path d="M20.5 32C20.5 46 31 54.5 45 54.5A9.5 9.5 0 1 0 36.3 41.2" fill="none" stroke="${accent}" stroke-width="5.5" stroke-linecap="round"/>
         <path d="M9 6V39L33.5 29.5Q23.5 15.5 9 6Z" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="5" stroke-linejoin="round"/>
       </g>
     </g>`,
    76,
    76,
    "8 8 240 240",
  );
}

export function aboutDoodleIcon(p: Palette) {
  const s = p.doodleStroke;
  const f = p.surface;
  return svg(
    `<path d="M24 151.5H336" stroke-dasharray="1 7"/>
     <g>
       <circle cx="61" cy="126" r="8" fill="${f}"/>
       <path d="M118 104C96 98 66 106 64 129C63 144 74 151 90 151H127C132 151 134 146 130 140C126 132 124 121 127 110Z" fill="${f}"/>
       <path d="M80 151C80 137 93 129 106 137"/>
       <ellipse cx="93" cy="150" rx="15" ry="4.5" fill="${f}"/>
       <ellipse cx="126" cy="150" rx="8" ry="3.8" fill="${f}"/>
       <path d="M120 76C108 80 102 94 104 106C105 113 110 115 114 111C118 106 118 92 124 80Z" fill="${f}"/>
       <circle cx="134" cy="90" r="22" fill="${f}"/>
       <path d="M122 72C115 77 112 88 113 100C114 110 118 116 123 115C129 114 130 104 131 94C132 85 133.5 78 134.5 73C135.5 68.5 131 66.5 126.5 67.5C124.5 68 123 69.8 122 72Z" fill="${f}"/>
       <path d="M121 82C118 92 118 102 120 108" stroke-width="1.6"/>
       <circle cx="141" cy="86" r="2.4" fill="${s}" stroke="none"/>
       <ellipse cx="154.5" cy="94" rx="2" ry="1.5" fill="${s}" stroke="none"/>
       <path d="M158 97l12-2.5M158 100.5l11 4"/>
       <path d="M142 100c2 3 6 3 8 0"/>
     </g>
     <path d="M180 62c-3-5-11-3-9 3 1 3 5 6 9 9 4-3 8-6 9-9 2-6-6-8-9-3z"/>
     <g>
       <path d="M321 113c8-2 11 5 6 8-5 2-7-5 0-9 4-2 8 0 9 3"/>
       <path d="M249 143v8M263 145v6M291 145v6M306 140v11"/>
       <path d="M234 112C238 96 255 88 277 88C305 88 323 102 323 120C323 138 305 147 279 147C259 147 241 141 235 129Z" fill="${f}"/>
       <path d="M209 90C204 84 203 77 205.5 73C207.5 71 210.5 71.5 213 73C217.5 76 221 80 223 84Z" fill="${f}"/>
       <path d="M232 84C235.5 78 240 73.5 245 72C247.8 71.3 249.8 73 250 75.6C250.3 80 249 85.5 246 90Z" fill="${f}"/>
       <path d="M209.5 77.5c1.6 1.4 3.2 3.4 4.4 5.6M245.6 77c-.7 2.2-1.6 4.4-2.8 6.4" stroke-width="1.6"/>
       <circle cx="226" cy="106" r="25" fill="${f}"/>
       <ellipse cx="205" cy="113" rx="11" ry="8.5" fill="${f}"/>
       <circle cx="201.5" cy="113" r="1.8" fill="${s}" stroke="none"/>
       <circle cx="208.5" cy="113" r="1.8" fill="${s}" stroke="none"/>
       <circle cx="219" cy="99" r="2.4" fill="${s}" stroke="none"/>
       <path d="M232 117c3 2 7 2 9-1"/>
     </g>`,
    360,
    160,
    "0 0 360 160",
    `fill="none" stroke="${s}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"`,
  );
}

const APPLE = `<path d="M15.6 1.5c.1 1.3-.4 2.6-1.2 3.5-.8.9-2 1.6-3.1 1.5-.1-1.3.5-2.6 1.2-3.4.8-.9 2.1-1.5 3.1-1.6z"/>
  <path d="M19.6 17c-.5 1.2-.8 1.7-1.5 2.8-1 1.5-2.3 3.3-4 3.3-1.5 0-1.9-1-3.9-1s-2.5 1-4 1c-1.7 0-2.9-1.7-3.9-3.1C-.4 15.9-.6 11.1 1 8.6c1.2-1.8 3-2.8 4.8-2.8s2.9 1 4.4 1c1.4 0 2.3-1 4.4-1 1.6 0 3.2.9 4.4 2.3-3.9 2.1-3.3 7.6.6 8.9z"/>`;

const ANDROID_HEAD_VIEWBOX = "0.459 0.555 151 88";
const ANDROID_CROWN_VIEWBOX = "0.459 -23.445 151 136";
const ANDROID_CROWN = "M55 15.9A86.2 86.2 0 0 1 97 15.9L102 -12L88 -1L76 -20L64 -1L50 -12Z";
const ANDROID_HEAD = "M151.025 85.224q-.071-.464-.147-.92a75.665 75.665 0 0 0-7.546-22.597 76.5 76.5 0 0 0-5.511-8.995 76 76 0 0 0-8.322-9.808 76.034 76.034 0 0 0-13.398-10.626q.042-.074.085-.148 2.286-3.948 4.572-7.897l4.47-7.712a3946 3946 0 0 0 3.208-5.54q.38-.658.604-1.355a6.97 6.97 0 0 0-.652-5.702 6.9 6.9 0 0 0-2.406-2.398 7 7 0 0 0-2.954-.95 7 7 0 0 0-2.376.206 6.93 6.93 0 0 0-4.22 3.227q-1.606 2.77-3.208 5.54l-4.47 7.712c-1.523 2.634-3.05 5.263-4.573 7.897q-.25.43-.5.865c-.232-.092-.46-.184-.692-.272-8.398-3.205-17.511-4.958-27.036-4.958q-.39-.001-.78.004A75.7 75.7 0 0 0 50.977 25q-1.317.46-2.608.968-.234-.404-.467-.806-2.286-3.95-4.573-7.897l-4.47-7.713a4385 4385 0 0 1-3.208-5.54A6.93 6.93 0 0 0 29.055.58a6.9 6.9 0 0 0-2.954.95 6.92 6.92 0 0 0-3.157 4.185 6.96 6.96 0 0 0 .703 5.27l3.208 5.54 4.47 7.713c1.523 2.634 3.05 5.263 4.573 7.897.01.022.025.044.036.066a76.3 76.3 0 0 0-13.527 10.711 76.5 76.5 0 0 0-8.322 9.808 75.4 75.4 0 0 0-5.51 8.995 75.7 75.7 0 0 0-7.546 22.597 76.038 76.038 0 0 0-.581 4.247h151a77 77 0 0 0-.434-3.327z";
const ANDROID_EYES = "M115.225 67.663c3.022-2.012 3.461-6.668.981-10.4-2.48-3.73-6.939-5.123-9.96-3.11-3.021 2.012-3.46 6.668-.98 10.4 2.479 3.73 6.938 5.123 9.959 3.11M46.762 64.564c2.48-3.73 2.04-8.387-.98-10.4-3.022-2.012-7.481-.619-9.96 3.112s-2.041 8.387.98 10.4 7.48.62 9.96-3.112";

export function osLogo(
  os: string,
  p: Palette,
  opts?: { logo?: string; offline?: boolean; knock?: string },
) {
  const knock = opts?.knock ?? p.surface;
  const offline = !!opts?.offline;
  const privileged = opts?.logo === "android_privileged" && !offline;

  if (os === "android") {
    const color = offline ? p.text3 : "#34A853";
    if (privileged) {
      return svg(
        `<path d="${ANDROID_HEAD}" fill="${color}"/>
         <path d="${ANDROID_EYES}" fill="${knock}"/>
         <path d="${ANDROID_CROWN}" fill="${p.crownEdge}" stroke="${p.crownEdge}" stroke-width="5" stroke-linejoin="round"/>
         <path d="${ANDROID_CROWN}" fill="${p.crown}"/>`,
        21.4,
        19.27,
        ANDROID_CROWN_VIEWBOX,
      );
    }
    return svg(`<path d="${ANDROID_HEAD}" fill="${color}"/><path d="${ANDROID_EYES}" fill="${knock}"/>`, 21.4, 12.5, ANDROID_HEAD_VIEWBOX);
  }
  if (os === "ios") {
    const color = offline ? p.text3 : p.text;
    const ipad = opts?.logo === "ipad";
    const corner = ipad
      ? `<g transform="translate(12 13) rotate(90) scale(0.55) translate(-8 -10)"><rect x="0" y="0" width="16" height="20" rx="3" fill="${knock}" stroke="${knock}" stroke-width="2.5"/><rect x="1" y="1" width="14" height="18" rx="2.4" fill="none" stroke="${color}" stroke-width="1.8"/><path d="M6 17h4" stroke="${color}" stroke-width="1.8" stroke-linecap="round"/></g>`
      : `<g transform="translate(13.2 12.5) scale(0.55)"><rect x="1.5" y="0" width="13" height="20" rx="3" fill="${knock}" stroke="${knock}" stroke-width="2.5"/><rect x="3" y="1" width="10" height="18" rx="2.4" fill="none" stroke="${color}" stroke-width="1.8"/><path d="M6 3h4M6 17h4" stroke="${color}" stroke-width="1.8" stroke-linecap="round"/></g>`;
    return svg(`<g fill="${color}">${APPLE}</g>${corner}`, 24, 24, "0 0 24 24");
  }
  if (os === "macos" || os === "mac") {
    const color = offline ? p.text3 : p.text;
    return svg(APPLE, 20, 20, "0 0 24 24", `fill="${color}"`);
  }
  if (os === "linux" || os === "other") {
    const color = offline ? p.text3 : p.text;
    return svg(
      `<rect x="2" y="3" width="20" height="14" rx="2" fill="none" stroke="${color}" stroke-width="2"/><path d="M8 22h8M12 17v5" stroke="${color}" stroke-width="2"/>`,
      20,
      20,
      "0 0 24 24",
    );
  }
  const winColor = offline ? p.text3 : p.winLogo;
  return svg(
    `<path fill="${winColor}" d="M0 12.4 35.7 7.5v34.4L0 42.2zM35.7 45.9v34.5L0 75.5V45.7zM40 6.9 87.3 0v41.5L40 41.9zM87.3 46.3v41.3L40 80.9V46.2z"/>`,
    17,
    17,
    "0 0 88 88",
    `fill="${winColor}"`,
  );
}

export function osLogoSize(os: string, logo?: string, offline?: boolean) {
  if (os === "ios") return { width: 24, height: 24 };
  if (os === "android") return logo === "android_privileged" && !offline ? { width: 21.4, height: 19.27 } : { width: 21.4, height: 12.5 };
  if (os === "macos" || os === "mac" || os === "linux" || os === "other") return { width: 20, height: 20 };
  return { width: 17, height: 17 };
}

export function upgradeMark(p: Palette, knock: string) {
  return svg(
    `<circle cx="8" cy="8" r="7.5" fill="${knock}"/>
     <circle cx="8" cy="8" r="6.2" fill="none" stroke="${p.warning}" stroke-width="1.25"/>
     <path d="M8 4.3v5.2M5.8 7.3 8 9.5l2.2-2.2M5.4 12h5.2" fill="none" stroke="${p.warning}" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>`,
    15,
    15,
    "0 0 16 16",
  );
}

export function cursorIcon(accent: string) {
  return svg(
    `<path d="M13 1 1.4 6l4.9 1.7L8 12.6z" fill="${accent}"/>`,
    15,
    15,
    "-3 -3 20 20",
    `fill="${accent}"`,
  );
}

export function lockedCursorIcon(knock: string, accent: string) {
  return svg(
    `<path d="M4.3 6.6V4.6a2.7 2.7 0 0 1 5.4 0v2" fill="none" stroke="${accent}" stroke-width="1.7" stroke-linecap="round"/>
     <rect x="2.4" y="6.2" width="9.2" height="7" rx="1.8" fill="${accent}"/>
     <circle cx="7" cy="9.7" r="1" fill="${knock}"/>`,
    15,
    15,
    "-3 -3 20 20",
  );
}

const GAMEPAD = "M5.1 4.3h5.8a3.6 3.6 0 0 1 3.5 2.8l.9 4.1a1.9 1.9 0 0 1-3.2 1.7l-1.6-1.8H5.5l-1.6 1.8a1.9 1.9 0 0 1-3.2-1.7l.9-4.1a3.6 3.6 0 0 1 3.5-2.8z";

export function gameMark(knock: string, accent: string) {
  return svg(
    `<path d="${GAMEPAD}" fill="${knock}" stroke="${knock}" stroke-width="3" stroke-linejoin="round"/>
     <path d="${GAMEPAD}" fill="${accent}"/>
     <path d="M4.7 6.9v2.2M3.6 8h2.2" fill="none" stroke="${knock}" stroke-width="1.3" stroke-linecap="round"/>
     <circle cx="10.9" cy="7.3" r=".85" fill="${knock}"/>
     <circle cx="12.3" cy="8.8" r=".85" fill="${knock}"/>`,
    17,
    17,
    "-1.5 -1.5 19 19",
  );
}

export function pauseMark(danger: string, knock?: string) {
  if (knock) {
    return svg(
      `<circle cx="6" cy="6" r="7.5" fill="${knock}"/>
       <circle cx="6" cy="6" r="6" fill="${danger}"/>
       <path d="M4.6 3.7v4.6M7.4 3.7v4.6" fill="none" stroke="#FFFFFF" stroke-width="1.6" stroke-linecap="round"/>`,
      16,
      16,
      "-2 -2 16 16",
    );
  }
  return svg(
    `<circle cx="6" cy="6" r="6" fill="${danger}"/>
     <path d="M4.6 3.7v4.6M7.4 3.7v4.6" fill="none" stroke="#FFFFFF" stroke-width="1.7" stroke-linecap="round"/>`,
    16,
    16,
    "0 0 12 12",
  );
}

export function requestMarkDot(kind: "accept" | "reject", p: Palette, knock: string) {
  const fill = kind === "accept" ? p.successSoft : p.dangerSoft;
  const stroke = kind === "accept" ? p.successText : p.dangerText;
  const path = kind === "accept" ? "M3.7 6.2 5.3 7.8 8.4 4.5" : "M4.2 4.2l3.6 3.6M7.8 4.2 4.2 7.8";
  return svg(
    `<circle cx="6" cy="6" r="6" fill="${fill}" stroke="${knock}" stroke-width="3" paint-order="stroke"/>
     <path d="${path}" fill="none" stroke="${stroke}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`,
    15,
    15,
    "-1.5 -1.5 15 15",
  );
}

export function hiddenEyeIcon(color: string) {
  return svg(
    `<path d="M2 8s2.3-4.2 6-4.2S14 8 14 8s-2.3 4.2-6 4.2S2 8 2 8Z"/><circle cx="8" cy="8" r="1.8"/><path d="M3 3l10 10"/>`,
    14,
    14,
    "0 0 16 16",
    `fill="none" stroke="${color}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"`,
  );
}

export function accessibilityMissingIcon(color: string) {
  return svg(
    `<circle cx="8" cy="8" r="5.5"/><path d="m4.1 4.1 7.8 7.8"/>`,
    16,
    16,
    "0 0 16 16",
    `fill="none" stroke="${color}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"`,
  );
}

export function offlineMonitorIcon(color: string) {
  return svg(
    `${paint(ICONS.monitor, color)}<path d="M3 3 17 17"/>`,
    20,
    20,
    "0 0 20 20",
    `fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"`,
  );
}

export function failedXIcon(color: string) {
  return svg(
    `<path d="M6 6l8 8M14 6l-8 8"/>`,
    22,
    22,
    "0 0 20 20",
    `fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round"`,
  );
}

export type BadgeName = "wifi" | "ban" | "warning" | "receive" | "send" | "mute";

export function badgeIcon(name: BadgeName, color: string, knock: string, p: Palette) {
  const body = name === "wifi"
    ? `<path d="M1.6 4.6a4.8 4.8 0 0 1 6.8 0"/><path d="M3.2 6.2a2.5 2.5 0 0 1 3.6 0"/><circle cx="5" cy="8" r=".95" fill="${color}" stroke="none"/>`
    : name === "ban"
      ? `<circle cx="5" cy="5" r="3.7"/><path d="M2.4 2.4l5.2 5.2"/>`
      : name === "warning"
        ? `<path d="M5 1 9.4 8.8H.6z" fill="${p.warning}" stroke="none"/><path d="M5 3.9v2.2M5 7.5v.01" fill="none" stroke="#1B1C22" stroke-width="1.2" stroke-linecap="round"/>`
        : name === "receive"
          ? `<path d="M5 1.2v4.6M3 3.9 5 5.9l2-2"/><path d="M1.6 6.6v1.4h6.8V6.6"/>`
          : name === "send"
            ? `<path d="M5 5.9V1.3M3 3.3 5 1.3l2 2"/><path d="M1.6 6.6v1.4h6.8V6.6"/>`
            : `<path d="M2.6 2.6l4.8 4.8M7.4 2.6l-4.8 4.8"/>`;
  const badgeColor = name === "receive" && color !== p.success ? p.accent : color;
  return svg(
    `<circle cx="5" cy="5" r="6" fill="${knock}"/>${body}`,
    10,
    10,
    "-1 -1 12 12",
    `fill="none" stroke="${badgeColor}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"`,
  );
}

export function mouseGlyph(color: string) {
  return glyphSvg(`<rect x="4.2" y="1.7" width="7.6" height="12.6" rx="3.8"/><path d="M8 4.2v2.4"/>`, color);
}

export function keyboardGlyph(color: string) {
  return glyphSvg(
    `<rect x="1.2" y="3.7" width="13.6" height="8.6" rx="1.7"/><path d="M4 6.7h.01M6.7 6.7h.01M9.3 6.7h.01M12 6.7h.01M5.2 9.4h5.6"/>`,
    color,
  );
}

export function speakerGlyph(color: string, waves: number, muted: boolean, size = 16) {
  const arcs = [2.6, 4.4, 6.2, 8].slice(0, waves).map((r) => {
    const c = 6.6, a = Math.SQRT1_2 * r;
    return `<path d="M${(c + a).toFixed(2)} ${(8 - a).toFixed(2)}A${r} ${r} 0 0 1 ${(c + a).toFixed(2)} ${(8 + a).toFixed(2)}" opacity="${muted ? 0.38 : 1}"/>`;
  }).join("");
  return svg(
    `<path d="M1.5 5.8h2.3L7.2 3v10L3.8 10.2H1.5z" fill="${color}" stroke="none"/>${arcs}`,
    size,
    size,
    "0 0 16 16",
    `fill="none" stroke="${color}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"`,
  );
}

export function micGlyph(color: string, size = 16) {
  return svg(
    `<rect x="5.7" y="1.7" width="4.6" height="8" rx="2.3"/><path d="M4.2 7.4v.7a3.8 3.8 0 0 0 7.6 0v-.7M8 11.9v2.4M5.9 14.3h4.2"/>`,
    size,
    size,
    "0 0 16 16",
    `fill="none" stroke="${color}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"`,
  );
}

export function menuGlyph(kind: "keyboard" | "game" | "speaker" | "mouse" | "microphone", color: string) {
  if (kind === "keyboard") return keyboardGlyph(color);
  if (kind === "mouse") return mouseGlyph(color);
  if (kind === "microphone") return micGlyph(color);
  if (kind === "speaker") return speakerGlyph(color, 3, false);
  return glyphSvg(
    `<path d="${GAMEPAD}"/><path d="M4.7 6.9v2.2M3.6 8h2.2"/><circle cx="10.9" cy="7.3" r=".7" fill="${color}" stroke="none"/><circle cx="12.3" cy="8.8" r=".7" fill="${color}" stroke="none"/>`,
    color,
  );
}

export function welcomeMark(p: Palette) {
  return svg(
    `<g transform="translate(0 1.5)">
      <path d="M20.5 32C20.5 46 31 54.5 45 54.5A9.5 9.5 0 1 0 36.3 41.2" fill="none" stroke="${p.accent}" stroke-width="5.5" stroke-linecap="round"/>
      <path d="M9 6V39L33.5 29.5Q23.5 15.5 9 6Z" fill="${p.lockupInk}" stroke="${p.lockupInk}" stroke-width="5" stroke-linejoin="round"/>
    </g>`,
    84,
    95,
    "2 0 60 68",
  );
}

export function welcomeWord(p: Palette) {
  return svg(
    `<g fill="none" stroke="${p.lockupInk}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round">
      <path d="M32 5.5a26.5 26.5 0 1 0 0 53a26.5 26.5 0 1 0 0 -53"/>
      <path d="M79.5 25.5V58.5"/>
      <path d="M79.5 7h0" stroke-width="13.6"/>
      <path d="M102.5 25.5V58.5"/>
      <path d="M102.5 58.5V38.5a13 13 0 0 1 26 0V58.5"/>
      <path d="M151.5 5.5V58.5"/>
      <path d="M172 25.5L151.5 44"/>
      <path d="M159.5 37.5L174.5 58.5"/>
    </g>`,
    112,
    45,
    "-6 -6 193 77",
  );
}

function miniUi(tone: "light" | "dark", accent: string) {
  const c = tone === "light"
    ? { desk: "#E3E4E9", win: "#FDFDFE", side: "#F4F4F6", line: "#DCDDE3", ink: "#B9BBC5", canvas: "#ECECEF", scr: "#D3D5DD", scr2: "#C4C7D1", edge: "rgb(27 28 34 / .12)" }
    : { desk: "#0E0F12", win: "#1E1F24", side: "#26272D", line: "#383941", ink: "#5A5C67", canvas: "#16171B", scr: "#3A3C46", scr2: "#4B4E5A", edge: "rgb(255 255 255 / .1)" };
  return `<rect width="140" height="96" fill="${c.desk}"/>
    <rect x="12" y="12" width="128" height="84" rx="9" fill="${c.win}" stroke="${c.edge}"/>
    <path d="M21 12.5H50V95.5H21A8.5 8.5 0 0 1 12.5 87V21A8.5 8.5 0 0 1 21 12.5Z" fill="${c.side}"/>
    <circle cx="20" cy="20" r="1.9" fill="#FF5F57"/>
    <circle cx="26" cy="20" r="1.9" fill="#FEBC2E"/>
    <circle cx="32" cy="20" r="1.9" fill="#28C840"/>
    ${[0, 1, 2].map((i) => `<g transform="translate(0 ${32 + i * 13})">
      ${i === 0 ? `<rect x="15" y="-5" width="32" height="10" rx="3" fill="${c.line}" opacity=".7"/>` : ""}
      <circle cx="21" cy="0" r="3" fill="${c.ink}"/>
      <rect x="27" y="-2.6" width="${i === 1 ? 16 : 13}" height="2.2" rx="1.1" fill="${c.ink}"/>
      <rect x="27" y="1.2" width="9" height="1.8" rx=".9" fill="${c.line}"/>
      ${i === 1 ? `<circle cx="44" cy="0" r="1.6" fill="${accent}"/>` : ""}
    </g>`).join("")}
    <rect x="16" y="84" width="7" height="5" rx="1.5" fill="${c.line}"/>
    <rect x="26" y="84" width="7" height="5" rx="1.5" fill="${c.line}"/>
    <rect x="54" y="18" width="80" height="72" rx="6" fill="${c.canvas}"/>
    <rect x="64" y="34" width="34" height="21" rx="3.5" fill="${c.scr}"/>
    <rect x="71" y="55" width="22" height="14" rx="3" fill="${c.scr2}"/>
    <rect x="98" y="38" width="26" height="16" rx="3" fill="${accent}" fill-opacity=".3" stroke="${accent}" stroke-width="1.5"/>`;
}

export function themeCard(mode: "system" | "light" | "dark", accent: string) {
  if (mode === "light") return svg(miniUi("light", accent), 128, 88, "0 0 140 96");
  if (mode === "dark") return svg(miniUi("dark", accent), 128, 88, "0 0 140 96");
  return svg(
    `${miniUi("light", accent)}<defs><clipPath id="sys"><rect x="70" width="70" height="96"/></clipPath></defs><g clip-path="url(#sys)">${miniUi("dark", accent)}</g>`,
    128,
    88,
    "0 0 140 96",
  );
}

export function signalGlyph(level: number, tone: "good" | "fair" | "poor" | "off", p: Palette, offline = false) {
  const on = tone === "good" ? p.success : tone === "fair" ? p.warning : tone === "poor" ? p.danger : p.well2;
  const bars = [
    { x: 1, y: 8, h: 4 },
    { x: 5.5, y: 5, h: 7 },
    { x: 10, y: 2, h: 10 },
  ];
  const slash = offline ? `<path d="M1.5 1.5 12.5 12" fill="none" stroke="${p.text3}" stroke-width="1.4" stroke-linecap="round"/>` : "";
  return svg(
    `${bars.map((bar, i) => `<rect x="${bar.x}" y="${bar.y}" width="3" height="${bar.h}" rx=".9" fill="${!offline && i < level ? on : p.well2}"/>`).join("")}${slash}`,
    14,
    13,
    "0 0 14 13",
  );
}

export function mouseKeyIcon(mouseKey: string, color: string, accent: string) {
  return svg(
    `<path d="M7 11V9a6.5 6.5 0 0 1 13 0v10a6.5 6.5 0 0 1-13 0v-1"/>
     <path d="M13.5 3v3m0 6v3M8 14h11" opacity=".45"/>
     <rect x="12" y="6" width="3" height="6" rx="1.5" fill="${mouseKey === "Mouse3" ? accent : "none"}"/>
     <rect x="4" y="9" width="3" height="5" rx="1.2" fill="${mouseKey === "Mouse5" ? accent : "none"}"/>
     <rect x="4" y="15.5" width="3" height="5" rx="1.2" fill="${mouseKey === "Mouse4" ? accent : "none"}"/>`,
    16,
    18,
    "0 0 24 28",
    `fill="none" stroke="${color}" stroke-width="1.5" stroke-linejoin="round"`,
  );
}

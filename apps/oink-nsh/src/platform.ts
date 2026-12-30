import { platform } from "nsh";

export const isMac = platform.os === "macos";
export const titleBarHeight = isMac ? 44 : 48;

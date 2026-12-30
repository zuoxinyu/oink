import { signal } from "nsh";
import { call } from "./api";
import { audio, cards, fail, fileProvider, permissions, refresh } from "./state";

export type PermissionId = "accessibility" | "input" | "network" | "files" | "audio" | "microphone";
export type PermState =
  | "granted"
  | "not_granted"
  | "not_determined"
  | "denied"
  | "not_required"
  | "unknown"
  | "unsupported"
  | "restart_required";

export const filesAsk = signal(false);
const requested = signal<PermissionId[]>([]);
const pending = signal<PermissionId[]>([]);

const KIND: Record<Exclude<PermissionId, "files">, string> = {
  accessibility: "accessibility",
  input: "input_monitoring",
  network: "local_network",
  audio: "audio_capture",
  microphone: "microphone",
};

function fromBackend(state: string | undefined): PermState {
  if (state === "Granted") return "granted";
  if (state === "NotApplicable") return "not_required";
  if (state === "NotGranted") return "not_granted";
  if (state === "NotDetermined") return "not_determined";
  if (state === "Denied") return "denied";
  return "unknown";
}

export function permStates(): Record<PermissionId, PermState> {
  const items = permissions();
  const next: Record<PermissionId, PermState> = {
    accessibility: "unknown",
    input: "unknown",
    network: "unknown",
    files: "unknown",
    audio: "unknown",
    microphone: "unknown",
  };
  for (const [id, kind] of Object.entries(KIND) as Array<[Exclude<PermissionId, "files">, string]>) {
    next[id] = fromBackend(items.find((item) => item.kind === kind)?.state);
  }
  if (!items.some((item) => item.kind === "local_network")) next.network = "not_required";
  const local = cards().find((card) => card.isSelf)?.status;
  if ([local?.mouse.fault?.code, local?.keyboard.fault?.code].includes("capture_unavailable")) {
    if (next.accessibility === "granted") next.accessibility = "restart_required";
    if (next.input === "granted") next.input = "restart_required";
  }
  const fileState = fileProvider()?.state;
  if (fileState) {
    next.files = fileState === "available" ? "granted"
      : fileState === "unsupported" ? "unsupported"
      : fileState === "checking" ? "unknown"
      : fileState === "error" ? "restart_required"
      : "denied";
  }
  const capture = audio()?.capture_permission;
  if (capture) {
    next.audio = capture === "authorized" ? "granted"
      : capture === "not_required" ? "not_required"
      : capture === "not_requested" ? "not_determined"
      : capture === "unknown" ? "unknown"
      : "denied";
  }
  return next;
}

export function grantLabel(id: PermissionId, state: PermState) {
  if (id === "files") return "启用";
  if (requested().includes(id) || (id === "network" && state === "denied")) return "打开设置";
  return "前往授权";
}

export function isGranted(state: PermState) {
  return state === "granted" || state === "not_required" || state === "unsupported";
}

export function isPending(id: PermissionId) {
  return pending().includes(id);
}

async function request(id: PermissionId) {
  if (id === "files") {
    filesAsk.set(true);
    return;
  }
  await call("request_permission", { kind: KIND[id] });
}

async function openSettings(id: PermissionId) {
  if (id === "files") {
    filesAsk.set(true);
    return;
  }
  const kind = id === "input" ? "input_monitoring" : id === "network" ? "local_network" : id === "audio" ? "audio_capture" : id === "microphone" ? "microphone" : "accessibility";
  await call("open_permission_settings", { kind });
}

export async function grantPermission(id: PermissionId) {
  if (pending().includes(id)) return;
  pending.set([...pending(), id]);
  try {
    if (requested().includes(id) && id !== "files") await openSettings(id);
    else {
      await request(id);
      requested.set([...requested(), id]);
    }
    await refresh().catch(() => undefined);
  } catch (error) {
    fail(error);
  } finally {
    pending.set(pending().filter((item) => item !== id));
  }
}

export async function confirmFileProvider() {
  filesAsk.set(false);
  try {
    await call("open_file_provider_enable");
    await refresh().catch(() => undefined);
  } catch (error) {
    fail(error);
  }
}


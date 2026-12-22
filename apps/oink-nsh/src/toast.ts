import { signal } from "nsh";

export type ToastTone = "neutral" | "info" | "success" | "warning" | "danger";

export interface ToastAction {
  label: string;
  onPress: () => void;
}

export interface ToastEntry {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
  duration?: number;
  action?: ToastAction;
}

export const toasts = signal<ToastEntry[]>([]);

const timers = new Map<string, ReturnType<typeof setTimeout>>();

let seq = 0;

function clearTimer(id: string) {
  const timer = timers.get(id);
  if (timer) {
    clearTimeout(timer);
    timers.delete(id);
  }
}

export function dismissToast(id: string) {
  clearTimer(id);
  const current = toasts();
  if (!current.some((item) => item.id === id)) return;
  toasts.set(current.filter((item) => item.id !== id));
}

export function dismissNewestToast() {
  const current = toasts();
  if (!current.length) return;
  dismissToast(current[current.length - 1].id);
}

export function showToast(input: Omit<ToastEntry, "id" | "tone"> & { id?: string; tone?: ToastTone }) {
  const id = input.id ?? `toast-${++seq}`;
  const entry: ToastEntry = {
    id,
    title: input.title,
    description: input.description,
    tone: input.tone ?? "neutral",
    duration: input.duration ?? 4500,
    action: input.action,
  };
  clearTimer(id);
  const current = toasts();
  const existing = current.findIndex((item) => item.id === id);
  if (existing >= 0) {
    const next = [...current];
    next[existing] = entry;
    toasts.set(next);
  } else {
    toasts.set([...current.slice(-4), entry]);
  }
  if (entry.duration && entry.duration > 0) {
    timers.set(id, setTimeout(() => dismissToast(id), entry.duration));
  }
  return id;
}

export const toast = {
  info: (input: Omit<ToastEntry, "id" | "tone"> & { id?: string }) => showToast({ ...input, tone: "info" }),
  success: (input: Omit<ToastEntry, "id" | "tone"> & { id?: string }) => showToast({ ...input, tone: "success" }),
  warning: (input: Omit<ToastEntry, "id" | "tone"> & { id?: string }) => showToast({ ...input, tone: "warning" }),
  danger: (input: Omit<ToastEntry, "id" | "tone"> & { id?: string }) => showToast({ ...input, tone: "danger" }),
  dismiss: dismissToast,
};

import { Oink } from "oink-native";

export async function call<T>(method: string, params?: Record<string, unknown>): Promise<T> {
  const request = params ? { method, params } : { method };
  const raw = await Oink.call(JSON.stringify(request));
  const value = JSON.parse(raw) as T | { type?: string; problem?: unknown; error?: unknown };
  if (value && typeof value === "object" && "type" in value && (value.type === "problem" || value.type === "profile_error")) {
    throw new Error(raw);
  }
  return value as T;
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

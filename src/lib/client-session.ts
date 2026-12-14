"use client";

const TOKEN_PREFIX = "kairos_ipl_token_";
const NAME_KEY = "kairos_ipl_display_name";

export function getStoredParticipantToken(roomCode: string): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(`${TOKEN_PREFIX}${roomCode.toUpperCase()}`);
}

export function setStoredParticipantToken(
  roomCode: string,
  token: string
): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(`${TOKEN_PREFIX}${roomCode.toUpperCase()}`, token);
}

export function getOrCreateDraftToken(): string {
  if (typeof window === "undefined") return "";
  const existing = window.localStorage.getItem("kairos_ipl_global_client_id");
  if (existing) return existing;
  const fresh =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  window.localStorage.setItem("kairos_ipl_global_client_id", fresh);
  return fresh;
}

export function getSavedDisplayName(): string {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(NAME_KEY) ?? "";
}

export function saveDisplayName(name: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(NAME_KEY, name.trim());
}

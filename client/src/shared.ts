import type { ApiResponse } from "./api";
import type { api } from "./api";

export type StateData = ApiResponse<typeof api, "getState">;
export type Player = StateData["player"];
export type MatchTable = StateData["tables"][number];
export type Tx = StateData["transactions"][number];
export type GameInfo = StateData["openGames"][number];

export function taka(paisa: number): string {
  return `৳${(paisa / 100).toFixed(2)}`;
}

export function takaShort(paisa: number): string {
  const v = paisa / 100;
  return `৳ ${Number.isInteger(v) ? v.toFixed(1) : v.toFixed(2)}`;
}

export function methodLabel(method: string): string {
  if (method === "bkash") return "bKash";
  if (method === "rocket") return "Rocket";
  if (method === "nagad") return "Nagad";
  return method;
}

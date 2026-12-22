import { emptyState, FIELDS, MISSING, NO_DETECTION, parseState, serialize, statusLabel } from "./filter-state";
import type { Field, State } from "./filter-state";

export type Chip = { id: Field | "query" | "usageDate" | "configurationDate"; label: string; values: string[] };
const labelValue = (value: string) => value === MISSING ? "No value" : value === NO_DETECTION ? "No detection record" : value || "Empty string";

export function appliedChips(state: State): Chip[] {
  const chips: Chip[] = [];
  if (state.query.trim()) chips.push({ id: "query", label: "Search", values: [state.query] });
  // Stable order regardless of which view last wrote the shared JSON.
  const fields: Field[] = ["project", "status", ...Object.keys(FIELDS).filter(field => field !== "project" && field !== "status") as Field[]];
  for (const field of fields) {
    const rule = state.rules[field];
    if (!rule) continue;
    const values = [...new Set(rule.values.map(value => labelValue(field === "status" ? statusLabel(value) : value)))];
    if (rule.prefix) values.push(`Starts with “${rule.prefix}”`);
    if (values.length) chips.push({ id: field, label: field === "status" ? "Status" : FIELDS[field].label, values });
  }
  if (state.usage?.mode === "date") chips.push({ id: "usageDate", label: "Usage as of", values: [state.usage.date!] });
  if (state.configuration?.mode === "date") chips.push({ id: "configurationDate", label: "Configuration as of", values: [state.configuration.date!] });
  return chips;
}

export function removeChip(state: State, id: Chip["id"]): State {
  const next = structuredClone(state);
  if (id === "query") next.query = "";
  else if (id === "usageDate") delete next.usage;
  else if (id === "configurationDate") delete next.configuration;
  else delete next.rules[id];
  return next;
}

export type SummaryBridge = { incoming?: string; state: State; pending: string[] };
export const createBridge = (): SummaryBridge => ({ state: emptyState(), pending: [] });

// Keep rapid removals cumulative while Workshop acknowledges event updates.
export function receiveState(bridge: SummaryBridge, raw: string | undefined): State {
  const state = parseState(raw), key = serialize(state);
  if (key === bridge.incoming) return bridge.state;
  bridge.incoming = key;
  const acknowledged = bridge.pending.indexOf(key);
  if (acknowledged >= 0) {
    bridge.pending.splice(0, acknowledged + 1);
    if (bridge.pending.length) return bridge.state;
  } else bridge.pending = [];
  bridge.state = state;
  return state;
}

export function publishState(bridge: SummaryBridge, state: State): string {
  const key = serialize(state);
  bridge.state = state;
  bridge.pending.push(key);
  return key;
}

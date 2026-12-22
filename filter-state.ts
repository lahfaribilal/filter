export const MISSING = "__missing__";
export const NO_DETECTION = "__no_detection__";
export const STATUS_ORDER = ["Customer Usage", "Functional Partial", "Blocking Point", "Workshop Activities", "In transit / Shipment", "Flying Test", "Update xCU", "Commissioning Phase 1", "Commissioning Phase 2", "Commissioning Phase 3", "Commissioning Phase 4", "Commissioning Phase 5", "General Assembly", "Scrapped"];
const key = (value: string) => value.trim().replace(/\s+/g, " ").replace(/\s*\/\s*/g, "/").toLowerCase();
export function statusLabel(value: string) {
  return STATUS_ORDER.find(label => key(label) === key(value)) ?? (key(value) === "shipment" ? "In transit / Shipment" : value);
}
export const FIELDS = {
  vehicleId: { label: "Vehicle ID", group: "Identification" },
  contremarque: { label: "Contremarque", group: "Identification" },
  vin: { label: "VIN", group: "Identification" },
  step: { label: "Step", group: "Vehicle attributes" },
  silh: { label: "Silhouette", group: "Vehicle attributes" },
  energy: { label: "Energy", group: "Vehicle attributes" },
  drivetrain: { label: "Drivetrain", group: "Vehicle attributes" },
  powertrain: { label: "Powertrain", group: "Vehicle attributes" },
  aee: { label: "E/E architecture", group: "Vehicle attributes" },
  program: { label: "Program", group: "Vehicle attributes" },
  plateform: { label: "Platform", group: "Vehicle attributes" },
  adasWave: { label: "ADAS Wave", group: "Vehicle attributes" },
  regulation: { label: "Regulation", group: "Vehicle attributes" },
  project: { label: "Project", group: "Project and status" },
  status: { label: "Current real status", group: "Project and status" },
  usageType: { label: "Usage Type", group: "Vehicle usage" },
  usageDetail: { label: "Fleet Name / Customer", group: "Vehicle usage" },
  configuration: { label: "Detected configuration", group: "Detected configuration" },
} as const;
export type Field = keyof typeof FIELDS;
export type Rule = { values: string[]; prefix?: string };
export type State = { version: 1; query: string; rules: Partial<Record<Field, Rule>>; usage?: { mode: "current" | "date"; date?: string }; configuration?: { mode: "latest" | "date"; date?: string } };
export const emptyState = (): State => ({ version: 1, query: "", rules: {} });
export const serialize = (state: State) => JSON.stringify(state);
export function parseState(raw?: string): State {
  if (!raw) return emptyState();
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object") throw new Error("Invalid saved filter state.");
  const state = parsed as Partial<State>;
  if (state.version !== 1 || typeof state.query !== "string" || !state.rules || typeof state.rules !== "object") throw new Error("Unsupported saved filter state.");
  for (const [field, rule] of Object.entries(state.rules)) {
    if (!(field in FIELDS) || !rule || !Array.isArray(rule.values) || rule.values.some(value => typeof value !== "string") || (rule.prefix !== undefined && (field !== "contremarque" || typeof rule.prefix !== "string"))) throw new Error("Invalid saved filter rule.");
  }
  if (state.usage !== undefined && (!state.usage || typeof state.usage !== "object" || !["current", "date"].includes(state.usage.mode) || (state.usage.date !== undefined && (typeof state.usage.date !== "string" || !validUsageDate(state.usage.date))))) throw new Error("Invalid saved usage date.");
  if (state.usage?.mode === "date" && !state.usage.date) throw new Error("Choose a usage assessment date.");
  if (state.configuration !== undefined && (!state.configuration || typeof state.configuration !== "object" || !["latest", "date"].includes(state.configuration.mode) || (state.configuration.date !== undefined && (typeof state.configuration.date !== "string" || !validUsageDate(state.configuration.date))))) throw new Error("Invalid saved configuration date.");
  if (state.configuration?.mode === "date" && !state.configuration.date) throw new Error("Choose a configuration assessment date.");
  return structuredClone(state as State);
}
export function setRule(state: State, field: Field, rule: Rule): State {
  const next = structuredClone(state);
  if (!rule.values.length && !rule.prefix) delete next.rules[field];
  else next.rules[field] = rule;
  return next;
}
export function toggle(state: State, field: Field, value: string, checked: boolean): State {
  const values = state.rules[field]?.values ?? [];
  return setRule(state, field, { values: checked ? [...new Set([...values, value])] : values.filter(item => item !== value) });
}
export function validUsageDate(date: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(`${date}T00:00:00.000Z`)) && new Date(`${date}T00:00:00.000Z`).toISOString().slice(0, 10) === date;
}


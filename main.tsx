import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { FoundryWidget, useFoundryWidgetContext } from "@osdk/widget.client-react";
import Config from "./main.config";
import { client, counts, emptyState, FIELDS, LINKS, MISSING, NO_DETECTION, options, parseState, resolveScope, serialize, setRule, toggle } from "./filters";
import type { Field, Option, State, Vehicles } from "./filters";
import "./widget.css";
const useContext = useFoundryWidgetContext.withTypes<typeof Config>();
const message = (error: unknown) => error instanceof Error ? error.message : "Unable to load filters.";
const categories = ["Projects", "Current status", "Identification", "Vehicle attributes", "Vehicle usage", "Detected configuration"] as const;
type Category = typeof categories[number];
const categoryOf = (field: Field): Category => field === "project" ? "Projects" : field === "status" ? "Current status" : FIELDS[field].group as Category;
const valueLabel = (value: string) => value === NO_DETECTION ? "No detection record" : value === MISSING ? "No value" : value || "Empty string";
// Selection exports for native Workshop consumers; never derive these from result rows.
// Keep missing-value markers distinct from empty strings and unselected fields.
const selectedFilterValues = (state: State) => ({
  selectedProjects: [...(state.rules.project?.values ?? [])],
  selectedStatuses: [...(state.rules.status?.values ?? [])],
  selectedPlatforms: [...(state.rules.plateform?.values ?? [])],
  selectedSilhs: [...(state.rules.silh?.values ?? [])],
  selectedSteps: [...(state.rules.step?.values ?? [])],
  selectedAees: [...(state.rules.aee?.values ?? [])],
});
const selectionFields = { selectedProjects: "project", selectedStatuses: "status", selectedPlatforms: "plateform", selectedSilhs: "silh", selectedSteps: "step", selectedAees: "aee" } as const;
type SelectionId = keyof typeof selectionFields;
const selectionIds = Object.keys(selectionFields) as SelectionId[];
const selectionKey = (values: readonly string[]) => JSON.stringify([...new Set(values)].sort());
type SelectionBridge = {
  incoming?: string; state?: State; pending: string[];
  seen: Partial<Record<SelectionId, string>>;
  echoes: Partial<Record<SelectionId, string[]>>;
};
function rememberSelectionExports(bridge: SelectionBridge, state: State) {
  const values = selectedFilterValues(state);
  for (const id of selectionIds) {
    const key = selectionKey(values[id]);
    const queue = bridge.echoes[id] ??= [];
    if (!queue.includes(key)) queue.push(key);
  }
}
const colors: Record<string, string> = { "Customer Usage": "#008553", "Functional Partial": "#c47b15", "Blocking Point": "#d34250", "Workshop Activities": "#aa7d45", "In transit / Shipment": "#417fda", "Flying Test": "#408e9c", "General Assembly": "#8796a2", "Scrapped": "#788489" };
export function ChoiceList({ base, state, field, disabled, onChange, controls, beforeOptions }: { base: Vehicles; state: State; field: Field; disabled: boolean; onChange: (next: State) => void; controls?: ReactNode; beforeOptions?: ReactNode }) {
  const [search, setSearch] = useState("");
  const [result, setResult] = useState<{ key: string; items: Option[]; limited: boolean; error: string }>();
  const stateKey = serialize(state), requestKey = `${field}:${stateKey}:${search}`;
  useEffect(() => {
    let live = true;
    const timer = window.setTimeout(() => { options(base, state, LINKS, field, search).then(data => { if (live) setResult({ ...data, key: requestKey, error: "" }); }).catch(error => { if (live) setResult({ key: requestKey, items: [], limited: false, error: message(error) }); }); }, 200);
    return () => { live = false; clearTimeout(timer); };
  }, [base, state, field, search, requestKey]);
  const selected = state.rules[field]?.values ?? [];
  const ready = result?.key === requestKey;
  const choices = ready ? [...result.items].sort((a, b) => Number(selected.includes(b.value)) - Number(selected.includes(a.value))) : [];
  return <div className="choice-group"><div className={`choice-controls${controls ? "" : " single"}`}>{controls}
    <label className="field">Search values<input disabled={disabled} className="list-search" type="search" value={search} placeholder={`Search ${FIELDS[field].label.toLowerCase()}…`} onChange={event => setSearch(event.target.value)} /></label></div>
    {beforeOptions}<div className="list-head"><strong>{FIELDS[field].label}</strong><span>{selected.length} selected</span></div>
    <div className="option-list" aria-busy={!ready}>{!ready ? <p className="empty" role="status">Loading choices…</p> : result.error ? <p className="error" role="alert">{result.error}</p> : <>{choices.map(choice => <label className={`option${selected.includes(choice.value) ? " selected" : ""}`} key={choice.value}><input type="checkbox" disabled={disabled} checked={selected.includes(choice.value)} onChange={event => onChange(toggle(state, field, choice.value, event.target.checked))} /><span className="option-name">{field === "status" && <i className="status-dot" aria-hidden="true" style={{ background: colors[choice.value] ?? "#9364b4" }} />}{valueLabel(choice.value)}</span><small>{choice.count?.toLocaleString()}</small></label>)}{!choices.length && <p className="empty">No matching values. Try another search or clear a criterion.</p>}</>}</div>
    {ready && result.limited && <p className="hint">Showing up to 1,000 values. Narrow the search; selected values remain visible.</p>}</div>;
}
export function Widget() {
  const { parameters, emitEvent } = useContext(), p = parameters.values;
  const parsed = useMemo(() => { try { return { state: parseState(p.filterState), error: "" }; } catch (error) { return { state: emptyState(), error: message(error) }; } }, [p.filterState]);
  const base = p.baseVehicles?.objectSet;
  const [draft, setDraft] = useState(parsed.state);
  const [category, setCategory] = useState<Category>("Projects");
  const [identity, setIdentity] = useState<Field>("contremarque"), [attribute, setAttribute] = useState<Field>("energy");
  const [usageField, setUsageField] = useState<Field>("usageType");
  const [prefix, setPrefix] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [pending, setPending] = useState<string>();
  const [countState, setCountState] = useState<{ key: string; vehicles?: number; associations?: number; error: string }>();
  const lastPublished = useRef<{ key: string; base: Vehicles }>();
  const publication = useRef(0);
  const bridge = useRef<SelectionBridge>({ pending: [], seen: {}, echoes: {} });
  const boundSelections = useMemo(() => ({
    selectedProjects: p.selectedProjects, selectedStatuses: p.selectedStatuses,
    selectedPlatforms: p.selectedPlatforms, selectedSilhs: p.selectedSilhs,
    selectedSteps: p.selectedSteps, selectedAees: p.selectedAees,
  }), [p.selectedProjects, p.selectedStatuses, p.selectedPlatforms, p.selectedSilhs, p.selectedSteps, p.selectedAees]);
  const snapshot = serialize(draft), active = p.panelOpen !== false, locked = busy || pending !== undefined;
  const currentCounts = countState?.key === snapshot ? countState : undefined;
  const counting = !currentCounts && !parsed.error, fault = parsed.error || error || currentCounts?.error;
  useEffect(() => { setDraft(parsed.state); setPrefix(parsed.state.rules.contremarque?.prefix ?? ""); setError(""); setPending(undefined); }, [parsed.state, p.panelOpen]);
  useEffect(() => {
    if (parsed.error || parameters.state !== "loaded") return;
    const sync = bridge.current, incoming = serialize(parsed.state);
    const jsonChanged = sync.incoming !== incoming;
    if (jsonChanged) {
      const acknowledged = sync.pending.indexOf(incoming);
      if (acknowledged >= 0) sync.pending.splice(0, acknowledged + 1);
      else sync.pending = []; // A new external JSON (including restored views) wins.
      if (!sync.pending.length) sync.state = parsed.state;
      sync.incoming = incoming;
      rememberSelectionExports(sync, sync.state ?? parsed.state);
    }
    let next = sync.state ?? parsed.state;
    for (const id of selectionIds) {
      const values = boundSelections[id];
      // Unbound/loading inputs are not a request to clear a selection.
      if (!Array.isArray(values)) continue;
      const key = selectionKey(values), previous = sync.seen[id];
      sync.seen[id] = key;
      const queue = sync.echoes[id] ??= [], echo = queue.indexOf(key);
      if (echo >= 0) { queue.splice(echo, 1); continue; }
      // JSON is authoritative on initialization and simultaneous/restored updates.
      if (jsonChanged || previous === undefined || previous === key) continue;
      const field = selectionFields[id];
      if (key !== selectionKey(next.rules[field]?.values ?? [])) {
        next = { ...next, rules: { ...next.rules } };
        if (values.length) next.rules[field] = { values: [...new Set(values)] };
        else delete next.rules[field];
      }
    }
    if (serialize(next) !== serialize(sync.state ?? parsed.state)) {
      sync.state = next;
      const key = serialize(next);
      sync.pending.push(key);
      ++publication.current; // Invalidate queries for the previous selection immediately.
      emitEvent("filterStateChanged", { parameterUpdates: { filterState: key } });
    }
  }, [parsed.state, parsed.error, parameters.state, emitEvent, boundSelections]);
  useEffect(() => {
    if (!base || parsed.error || bridge.current.pending.length || (parameters.state !== "loaded" && parameters.state !== "reloading")) return;
    const key = serialize(parsed.state);
    if (lastPublished.current?.key === key && lastPublished.current.base === base) return;
    let live = true;
    const revision = ++publication.current;
    const timer = window.setTimeout(() => {
      resolveScope(base, parsed.state, LINKS).then(async scope => { if (!scope.associations) throw new Error("The vehicle–project association population is unavailable."); await counts(scope); if (live && revision === publication.current) { lastPublished.current = { key, base }; setError(""); rememberSelectionExports(bridge.current, parsed.state); emitEvent("populationsUpdated", { parameterUpdates: { matchingVehicles: scope.vehicles, matchingAssociations: scope.associations, ...selectedFilterValues(parsed.state) } }); } }).catch(reason => { if (live && revision === publication.current) setError(message(reason)); });
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [base, parsed.state, parsed.error, emitEvent, parameters.state]);
  useEffect(() => {
    // Draft counts and choices are only needed while open; applied-state
    // publication above remains active in the background.
    if (!base || !active || parsed.error) return;
    let live = true;
    const timer = window.setTimeout(() => { resolveScope(base, draft, LINKS).then(counts).then(result => { if (live) setCountState({ ...result, key: snapshot, error: "" }); }).catch(reason => { if (live) setCountState({ key: snapshot, error: message(reason) }); }); }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [base, draft, snapshot, parsed.error, active]);
  function close() { setDraft(parsed.state); setPrefix(parsed.state.rules.contremarque?.prefix ?? ""); emitEvent("closeFilters", { parameterUpdates: { panelOpen: false } }); }
  async function apply() {
    if (!base || locked || counting || fault) return;
    setBusy(true); setError("");
    const revision = ++publication.current;
    try { const scope = await resolveScope(base, draft, LINKS); if (!scope.associations) throw new Error("The vehicle–project association population is unavailable."); await counts(scope); if (revision !== publication.current) return; lastPublished.current = { key: snapshot, base }; bridge.current.state = draft; if (snapshot !== bridge.current.incoming) bridge.current.pending.push(snapshot); rememberSelectionExports(bridge.current, draft); emitEvent("filtersApplied", { parameterUpdates: { filterState: snapshot, matchingVehicles: scope.vehicles, matchingAssociations: scope.associations, panelOpen: false, ...selectedFilterValues(draft) } }); if (snapshot !== serialize(parsed.state)) setPending(snapshot); }
    catch (reason) { setError(message(reason)); } finally { setBusy(false); }
  }
  function edit(field: Field) { setCategory(categoryOf(field)); if (categoryOf(field) === "Identification") setIdentity(field); else if (categoryOf(field) === "Vehicle attributes") setAttribute(field); else if (categoryOf(field) === "Vehicle usage") setUsageField(field); }
  const ruleFields = Object.keys(draft.rules) as Field[];
  if (!base) return <div className="setup" role="status">Bind Base vehicles to the vehicle population before user filters.</div>;
  if (!active) return null;
  return <div className="filter-modal">
    <header><h1>Vehicle filters</h1><button type="button" className="close" aria-label="Close filters" disabled={busy} onClick={close}>×</button></header>
    <div className="modal-body"><nav aria-label="Filter categories">{categories.map(name => { const number = ruleFields.filter(field => categoryOf(field) === name).length; return <button type="button" key={name} disabled={locked} aria-current={category === name ? "true" : undefined} onClick={() => setCategory(name)}>{name}{number > 0 && <span className="badge">{number}</span>}</button>; })}</nav>
    <main className="content"><div className="chips">{draft.query && <span className="chip"><span>Search: {draft.query}</span><button type="button" disabled={locked} aria-label="Remove keyword filter" onClick={() => setDraft({ ...draft, query: "" })}>×</button></span>}{ruleFields.map(field => <span className="chip" key={field}><button type="button" disabled={locked} onClick={() => edit(field)}>{FIELDS[field].label}: {draft.rules[field]?.prefix ? `Starts with ${draft.rules[field]?.prefix}` : draft.rules[field]?.values.map(valueLabel).join(", ")}{categoryOf(field) === "Vehicle usage" && ` · ${draft.usage?.mode === "date" ? draft.usage.date || "Choose date" : "Current"}`}{field === "configuration" && ` · ${draft.configuration?.mode === "date" ? draft.configuration.date || "Choose date" : "Latest known"}`}</button><button type="button" disabled={locked} aria-label={`Remove ${FIELDS[field].label}`} onClick={() => { setDraft(setRule(draft, field, { values: [] })); if (field === "contremarque") setPrefix(""); }}>×</button></span>)}</div>
    <div className="panel-heading"><h2>{category}</h2></div>{category === "Projects" || category === "Current status" ? <ChoiceList key={category} base={base} state={draft} field={category === "Projects" ? "project" : "status"} disabled={locked} onChange={setDraft} /> : category === "Vehicle usage" ? <>
      <div className="usage-controls"><label className="field">Assess usage<select disabled={locked} value={draft.usage?.mode ?? "current"} onChange={event => setDraft({ ...draft, usage: { mode: event.target.value as "current" | "date", date: draft.usage?.date || new Date().toISOString().slice(0, 10) } })}><option value="current">Current</option><option value="date">At a date</option></select></label>
      {draft.usage?.mode === "date" && <label className="field">Assessment date<input type="date" disabled={locked} required value={draft.usage.date ?? ""} onChange={event => setDraft({ ...draft, usage: { mode: "date", date: event.target.value } })} /></label>}
      </div>
      <p className="usage-hint">{draft.usage?.mode === "date" ? "Usage effective at 00:00 UTC on the selected date." : "Usage effective now."} Type and Fleet / Customer must match the same history record. No value means a missing field on an effective record.</p>
      <ChoiceList key={usageField} base={base} state={draft} field={usageField} disabled={locked} onChange={setDraft} controls={<label className="field">Usage criterion<select disabled={locked} value={usageField} onChange={event => setUsageField(event.target.value as Field)}><option value="usageType">Usage Type</option><option value="usageDetail">Fleet Name / Customer</option></select></label>} />
    </> : category === "Detected configuration" ? <>
      <div className="usage-controls"><label className="field">Assess configuration<select disabled={locked} value={draft.configuration?.mode ?? "latest"} onChange={event => setDraft({ ...draft, configuration: { mode: event.target.value as "latest" | "date", date: draft.configuration?.date || new Date().toISOString().slice(0, 10) } })}><option value="latest">Latest known</option><option value="date">At a date</option></select></label>
      {draft.configuration?.mode === "date" && <label className="field">Configuration date<input type="date" disabled={locked} required value={draft.configuration.date ?? ""} onChange={event => setDraft({ ...draft, configuration: { mode: "date", date: event.target.value } })} /></label>}</div>
      <p className="usage-hint">{draft.configuration?.mode === "date" ? "Detection covering 00:00 UTC on the selected date." : "Latest detection starting on or before now, even if its period has ended."} Project, status and configuration must match the same association. This date is independent of Vehicle usage.</p>
      <ChoiceList key="configuration" base={base} state={draft} field="configuration" disabled={locked} onChange={setDraft} />
    </> : <>

    <ChoiceList key={category === "Identification" ? identity : attribute} base={base} state={draft} field={category === "Identification" ? identity : attribute} disabled={locked} onChange={next => { setDraft(next); if (category === "Identification" && identity === "contremarque") setPrefix(""); }} controls={<label className="field">Field<select disabled={locked} value={category === "Identification" ? identity : attribute} onChange={event => category === "Identification" ? setIdentity(event.target.value as Field) : setAttribute(event.target.value as Field)}>{(Object.keys(FIELDS) as Field[]).filter(field => categoryOf(field) === category).map(field => <option key={field} value={field}>{FIELDS[field].label}</option>)}</select></label>} beforeOptions={category === "Identification" && identity === "contremarque" && <div className="prefix"><label className="field">Contremarque starts with (case-sensitive)<input disabled={locked} value={prefix} onChange={event => setPrefix(event.target.value)} placeholder="e.g. 02Q" /></label><button type="button" disabled={locked} onClick={() => setDraft(setRule(draft, "contremarque", { values: [], prefix: prefix.trim() }))}>Use prefix</button></div>} /></>}</main></div>
    {fault && <div className="error" role="alert">{fault}<button type="button" className="link" disabled={locked} onClick={() => setError("")}>Dismiss</button></div>}{pending !== undefined && <p className="hint" role="status">Waiting for Workshop to acknowledge the update. If this persists, verify the parameter bindings.</p>}
    <footer><div className="totals" role="status">{counting ? "Counting…" : currentCounts?.vehicles !== undefined ? <><strong>{currentCounts.vehicles.toLocaleString()} vehicles match</strong><span>{currentCounts.associations?.toLocaleString() ?? "—"} vehicle–project associations</span></> : "Counts unavailable"}</div><div className="actions"><button type="button" className="link" disabled={locked} onClick={() => { setDraft(emptyState()); setPrefix(""); setError(""); }}>Clear all</button><button type="button" disabled={busy} onClick={close}>Cancel</button><button type="button" className="primary" disabled={locked || counting || Boolean(fault)} onClick={() => void apply()}>{busy ? "Applying…" : "Apply filters"}</button></div></footer>
  </div>;
}
createRoot(document.getElementById("root")!).render(<FoundryWidget config={Config} client={client}><Widget /></FoundryWidget>);

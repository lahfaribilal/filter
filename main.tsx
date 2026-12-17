import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { FoundryWidget, useFoundryWidgetContext } from "@osdk/widget.client-react";
import Config from "./main.config";
import { client, counts, emptyState, FIELDS, LINKS, MISSING, options, parseState, resolveScope, serialize, setRule, toggle } from "./filters";
import type { Field, Option, State } from "./filters";
import "./widget.css";

const useContext = useFoundryWidgetContext.withTypes<typeof Config>();
const message = (error: unknown) => error instanceof Error ? error.message : "Unable to load filters.";
const groups = [...new Set(Object.values(FIELDS).map(field => field.group))];
function Widget() {
  const { parameters, emitEvent } = useContext();
  const p = parameters.values;
  const panel = p.displayMode === "panel";
  const parsed = useMemo(() => {
    try { return { state: parseState(p.filterState), error: "" }; }
    catch (error) { return { state: emptyState(), error: message(error) }; }
  }, [p.filterState]);
  const [draft, setDraft] = useState<State>(parsed.state);
  const [field, setField] = useState<Field>("contremarque");
  const [search, setSearch] = useState("");
  const [prefix, setPrefix] = useState("");
  const [keyword, setKeyword] = useState(parsed.state.query);
  const [projectOpen, setProjectOpen] = useState(false);
  const [projectDraft, setProjectDraft] = useState(parsed.state);
  const [projectSearch, setProjectSearch] = useState("");
  const [projectChoices, setProjectChoices] = useState<Option[]>([]);
  const [projectLoading, setProjectLoading] = useState(false);
  const [projectError, setProjectError] = useState("");
  const projectButton = useRef<HTMLButtonElement>(null);
  const projectDropdown = useRef<HTMLElement>(null);
  const [choices, setChoices] = useState<Option[]>([]);
  const [limited, setLimited] = useState(false);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [totals, setTotals] = useState<{ vehicles: number; associations?: number }>();
  const [loadingCount, setLoadingCount] = useState(true);
  const [error, setError] = useState("");
  const [optionError, setOptionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<string>();
  const base = p.baseVehicles?.objectSet;
  const serial = useRef(0);
  const lastPublished = useRef<string | undefined>(undefined);
  const state = panel ? draft : parsed.state;
  const stateKey = serialize(state);
  useEffect(() => {
    setDraft(parsed.state); setKeyword(parsed.state.query); setError("");
    if (p.panelField && p.panelField in FIELDS) setField(p.panelField as Field);
    setSearch("");
  }, [parsed.state, p.panelOpen, p.panelField]);
  useEffect(() => { setPrefix(draft.rules.contremarque?.prefix ?? ""); }, [draft.rules.contremarque?.prefix]);
  useEffect(() => { if (pending === p.filterState) setPending(undefined); }, [p.filterState, pending]);
  useEffect(() => { setProjectDraft(parsed.state); }, [parsed.state]);
  useEffect(() => {
    if (!projectOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setProjectOpen(false);
      projectButton.current?.focus();
    };
    document.addEventListener("keydown", closeOnEscape);
    const closeOutside = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || projectDropdown.current?.contains(event.target) || projectButton.current?.contains(event.target)) return;
      setProjectOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => {
      document.removeEventListener("keydown", closeOnEscape);
      document.removeEventListener("pointerdown", closeOutside);
    };
  }, [projectOpen]);
  useEffect(() => {
    if (!projectOpen || panel || !base) return;
    let live = true;
    setProjectLoading(true); setProjectError(""); setProjectChoices([]);
    options(base, parsed.state, LINKS, "project", "").then(result => {
      if (live) setProjectChoices(result.items);
    }).catch(reason => { if (live) setProjectError(message(reason)); }).finally(() => { if (live) setProjectLoading(false); });
    return () => { live = false; };
  }, [projectOpen, panel, base, parsed.state]);
  useEffect(() => {
    let live = true;
    setTotals(undefined); setLoadingCount(true);
    if (!base || parsed.error) { setLoadingCount(false); return; }
    const timer = window.setTimeout(() => {
      resolveScope(base, state, LINKS).then(async scope => {
        const result = await counts(scope);
        if (!live) return;
        setTotals(result); setError("");
        // Rebuild from semantic state on mount / saved-view restoration. Never echo from the panel.
        if (!panel && lastPublished.current !== stateKey) {
          lastPublished.current = stateKey;
          emitEvent("filtersApplied", { parameterUpdates: { filterState: stateKey, matchingVehicles: scope.vehicles, matchingAssociations: scope.associations } });
        }
      }).catch(reason => { if (live) setError(message(reason)); }).finally(() => { if (live) setLoadingCount(false); });
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [base, stateKey, parsed.error]);
  useEffect(() => {
    if (!panel || !base) return;
    let live = true;
    setChoices([]); setOptionError(""); setLoadingOptions(true);
    const timer = window.setTimeout(() => {
      options(base, draft, LINKS, field, search).then(result => { if (live) { setChoices(result.items); setLimited(result.limited); } }).catch(reason => { if (live) setOptionError(message(reason)); }).finally(() => { if (live) setLoadingOptions(false); });
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [panel, base, stateKey, field, search]);
  async function apply(next: State) {
    if (!base || busy || parsed.error) return;
    const id = ++serial.current;
    setBusy(true); setError("");
    try {
      const result = await resolveScope(base, next, LINKS);
      await counts(result); // Check query validity before asking the host to use it.
      if (id !== serial.current) return;
      lastPublished.current = serialize(next);
      emitEvent("filtersApplied", { parameterUpdates: { filterState: serialize(next), matchingVehicles: result.vehicles, matchingAssociations: result.associations, panelOpen: false } });
      setPending(serialize(next));
      setProjectOpen(false);
    } catch (reason) { setError(message(reason)); }
    finally { if (id === serial.current) setBusy(false); }
  }
  const locked = busy || pending !== undefined;
  const selectedProjects = projectDraft.rules.project?.values ?? [];
  const projectsChanged = JSON.stringify([...selectedProjects].sort()) !== JSON.stringify([...(parsed.state.rules.project?.values ?? [])].sort());
  const visibleProjects = projectChoices.filter(item => item.label.toLowerCase().includes(projectSearch.trim().toLowerCase()) || selectedProjects.includes(item.value))
    .sort((a, b) => Number(selectedProjects.includes(b.value)) - Number(selectedProjects.includes(a.value)) || a.label.localeCompare(b.label, "en", { numeric: true }));
  function open(selected: Field = "contremarque") {
    if (selected === "project" && !panel) {
      setProjectDraft(parsed.state); setProjectSearch(""); setProjectOpen(true); return;
    }
    emitEvent("openFilters", { parameterUpdates: { panelField: selected, panelOpen: true } });
  }
  function changeField(next: Field) { setField(next); setSearch(""); }
  const countText = loadingCount ? "Counting…" : totals ? `${totals.vehicles.toLocaleString()} vehicles${totals.associations === undefined ? "" : ` · ${totals.associations.toLocaleString()} associations`}` : "Count unavailable";
  const fault = parsed.error || error;
  if (!base) return <div className="fc setup" role="status">Bind Base vehicles to the vehicle population before user filters.</div>;
  return <div className={`fc ${panel ? "panel" : "bar"}`}>
    {!panel ? <>
      <div className="toolbar">
        <button ref={projectButton} type="button" className="project" disabled={locked} aria-expanded={projectOpen} aria-controls="project-choices" onClick={() => { if (projectOpen) setProjectOpen(false); else open("project"); }}><small>Project</small><strong>{state.rules.project?.values.length ? `${state.rules.project.values.length} selected` : "All projects"}</strong><span>⌄</span></button>
        <label className="keyword"><span className="sr">Search vehicles</span><input type="search" value={keyword} disabled={locked} placeholder="Search VIN, ID, title or contremarque…" onChange={event => setKeyword(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void apply({ ...state, query: keyword.trim() }); } }} /><button type="button" disabled={locked} onClick={() => void apply({ ...state, query: keyword.trim() })}>Search</button></label>
        <button type="button" className="primary" disabled={locked} onClick={() => open()}>Filters{Object.keys(state.rules).length ? ` · ${Object.keys(state.rules).length}` : ""}</button>
        <span className="count" role="status">{countText}</span>
      </div>
      {projectOpen && <section ref={projectDropdown} id="project-choices" className="project-dropdown" aria-label="Choose projects">
        <div className="project-heading"><small role="status">{selectedProjects.length} selected</small><button type="button" aria-label="Close project choices" onClick={() => { setProjectOpen(false); projectButton.current?.focus(); }}>×</button></div>
        <label className="field"><span className="sr">Search projects</span><input type="search" value={projectSearch} onChange={event => setProjectSearch(event.target.value)} placeholder="Search projects…" /></label>
        {projectLoading ? <p role="status">Loading projects…</p> : projectError ? <p className="error" role="alert">{projectError}</p> : <div className="options">{visibleProjects.map(item => <label className={`option${selectedProjects.includes(item.value) ? " selected" : ""}`} key={item.value}><input type="checkbox" disabled={locked} checked={selectedProjects.includes(item.value)} onChange={event => setProjectDraft(toggle(projectDraft, "project", item.value, event.target.checked))} /><span>{item.label}</span><small aria-label={`${item.count ?? 0} vehicles`}>{item.count?.toLocaleString()}</small></label>)}{!visibleProjects.length && <p>No matching projects.</p>}</div>}
        <div className="project-actions"><button type="button" className="link" disabled={locked || !selectedProjects.length} onClick={() => setProjectDraft(setRule(projectDraft, "project", { values: [] }))}>Clear</button><button type="button" className="primary" disabled={locked || !projectsChanged || projectLoading || Boolean(projectError)} onClick={() => void apply(projectDraft)}>{busy ? "Applying…" : "Apply"}</button></div>
      </section>}
      {(state.query || Object.keys(state.rules).length > 0) && <div className="chips">
        {state.query && <span className="chip"><span>Search: {state.query}</span><button type="button" disabled={locked} aria-label="Remove keyword filter" onClick={() => void apply({ ...state, query: "" })}>×</button></span>}
        {(Object.keys(state.rules) as Field[]).map(name => {
          const rule = state.rules[name]!;
          return <span className="chip" key={name}><button type="button" disabled={locked} onClick={() => open(name)}>{FIELDS[name].label}: {rule.prefix ? `Starts with ${rule.prefix}` : rule.values.map(value => value === MISSING ? "No value" : value).join(", ")}</button><button type="button" disabled={locked} aria-label={`Remove ${FIELDS[name].label} filter`} onClick={() => void apply(setRule(state, name, { values: [] }))}>×</button></span>;
        })}
        <button type="button" className="link" disabled={locked} onClick={() => void apply(emptyState())}>Clear all</button>
      </div>}
    </> : <>
      <header><div><small>VEHICLE MANAGEMENT</small><h1>Filters</h1></div><button type="button" disabled={busy} aria-label="Close filters" onClick={() => emitEvent("closeFilters", { parameterUpdates: { panelOpen: false } })}>×</button></header>
      <fieldset disabled={locked} className="panel-body"><nav aria-label="Filter categories">{groups.map(group => <button type="button" key={group} aria-current={FIELDS[field].group === group ? "true" : undefined} onClick={() => changeField((Object.keys(FIELDS) as Field[]).find(name => FIELDS[name].group === group)!)}>{group}</button>)}<p>Historical Usage and Configuration will follow once their data sources are connected.</p></nav>
        <section aria-label="Filter choices"><label className="field">Filter by<select value={field} onChange={event => changeField(event.target.value as Field)}>{(Object.keys(FIELDS) as Field[]).filter(name => FIELDS[name].group === FIELDS[field].group).map(name => <option key={name} value={name}>{FIELDS[name].label}</option>)}</select></label>
          <label className="field">Search available values<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search…" /></label>
          {field === "contremarque" && <div className="prefix"><label className="field">Starts with (case-sensitive)<input value={prefix} onChange={event => setPrefix(event.target.value)} placeholder="e.g. 02Q" /></label><button type="button" onClick={() => setDraft(setRule(draft, field, { values: [], prefix: prefix.trim() }))}>Use prefix</button>{draft.rules.contremarque?.prefix && <button type="button" className="link" onClick={() => setDraft(setRule(draft, field, { values: [] }))}>Remove prefix</button>}</div>}
          {field === "status" && <p className="hint">Current real status on the selected vehicle–project association.</p>}
          {optionError && <p role="alert" className="error">{optionError}</p>}
          {loadingOptions ? <p role="status">Loading choices…</p> : <div className="options">{choices.map(choice => <label className="option" key={choice.value}><input type="checkbox" checked={draft.rules[field]?.values.includes(choice.value) ?? false} onChange={event => setDraft(toggle(draft, field, choice.value, event.target.checked))} /><span>{choice.label}</span><small>{choice.count?.toLocaleString() ?? ""}</small></label>)}{!choices.length && !optionError && <p>No matching values. Try another search or clear a criterion.</p>}</div>}
          {limited && <p className="hint">Showing up to 1,000 values. Narrow the search. Selected values remain available.</p>}
          {Object.keys(draft.rules).length > 0 && <div className="draft-summary"><strong>Selected criteria</strong>{(Object.keys(draft.rules) as Field[]).map(name => <div key={name}><button type="button" className="link" onClick={() => changeField(name)}>{FIELDS[name].label}: {draft.rules[name]?.prefix ? `Starts with ${draft.rules[name]?.prefix}` : draft.rules[name]?.values.map(value => value === MISSING ? "No value" : value).join(", ")}</button><button type="button" aria-label={`Clear ${FIELDS[name].label}`} onClick={() => setDraft(setRule(draft, name, { values: [] }))}>×</button></div>)}</div>}
        </section>
      </fieldset>
      <footer><span role="status">{countText}</span><div><button type="button" disabled={locked} className="link" onClick={() => setDraft(emptyState())}>Clear all</button><button type="button" disabled={busy} onClick={() => emitEvent("closeFilters", { parameterUpdates: { panelOpen: false } })}>Cancel</button><button type="button" className="primary" disabled={locked || loadingCount || Boolean(fault)} onClick={() => void apply(draft)}>{busy ? "Applying…" : "Apply filters"}</button></div></footer>
    </>}
    {fault && <div className="error" role="alert">{fault}<button type="button" onClick={() => { setError(""); setDraft(emptyState()); }}>Dismiss</button></div>}
    {pending !== undefined && <p className="hint" role="status">Waiting for Workshop to acknowledge the filter update. If it does not complete, verify parameter-update bindings.</p>}
  </div>;
}

createRoot(document.getElementById("root")!).render(<FoundryWidget config={Config} client={client}><Widget /></FoundryWidget>);

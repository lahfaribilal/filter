import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { FoundryWidget, useFoundryWidgetContext } from "@osdk/widget.client-react";
import Config from "./summary.config";
import { emptyState, parseState } from "./filter-state";
import { appliedChips, createBridge, publishState, receiveState, removeChip } from "./applied-filters";
import type { Chip } from "./applied-filters";
import type { State } from "./filter-state";
import "./summary.css";

const useContext = useFoundryWidgetContext.withTypes<typeof Config>();

export function FilterSummary() {
  const { parameters, emitEvent } = useContext();
  const raw = parameters.values.filterState;
  const incoming = useMemo(() => {
    try { return { state: parseState(raw), error: "" }; }
    catch (error) { return { state: emptyState(), error: error instanceof Error ? error.message : "Unable to read shared filters." }; }
  }, [raw]);
  const bridge = useRef(createBridge());
  const [state, setState] = useState(incoming.state);
  const [expanded, setExpanded] = useState<Chip["id"]>();
  const openButton = useRef<HTMLButtonElement>(null);
  const ready = parameters.state === "loaded";
  const bound = raw !== undefined;
  const disabled = !ready || !bound || Boolean(incoming.error);

  useEffect(() => {
    if (!ready || incoming.error) return;
    setState(receiveState(bridge.current, raw));
    setExpanded(undefined);
  }, [ready, incoming, raw]);

  const chips = appliedChips(state);
  const detail = chips.find(chip => chip.id === expanded);
  const change = (next: State) => {
    if (disabled) return;
    const filterState = publishState(bridge.current, next);
    setState(next);
    setExpanded(undefined);
    emitEvent("filterStateChanged", { parameterUpdates: { filterState } });
    openButton.current?.focus();
  };

  return <section className="filter-summary" aria-label="Applied vehicle filters">
    <div className="summary-heading">
      <button ref={openButton} type="button" className="summary-open" disabled={!ready} onClick={() => emitEvent("openFilters", { parameterUpdates: {} })}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M3 4h18l-7 8v7l-4 2v-9z" /></svg>
        Filter vehicles{!disabled && chips.length > 0 && <span className="summary-count" aria-label={`${chips.length} active filter groups`}>{chips.length}</span>}
      </button>
      <span className="summary-caption">{!ready ? "Loading filters…" : !bound ? "Bind the shared filter state" : incoming.error ? "Filter state unavailable" : chips.length ? "Applied filters" : "All vehicles · No filters applied"}</span>
      {!disabled && chips.length > 0 && <button type="button" className="summary-clear" onClick={() => change(emptyState())}>Clear all</button>}
    </div>
    {incoming.error ? <p className="summary-error" role="alert">{incoming.error} Open filters to review the shared state.</p> : !disabled && chips.length > 0 && <div className="summary-chips">
      {chips.map(chip => <div className="summary-chip" key={chip.id}>
        <button type="button" className="summary-chip-label" aria-expanded={expanded === chip.id} aria-controls="summary-selection-details" onClick={() => setExpanded(expanded === chip.id ? undefined : chip.id)}>
          <span>{chip.label}: </span><strong>{chip.values[0]}</strong>{chip.values.length > 1 && <span className="summary-more">+{chip.values.length - 1}</span>}
        </button>
        <button type="button" className="summary-remove" aria-label={`Remove ${chip.label} filter`} onClick={() => change(removeChip(bridge.current.state, chip.id))}>×</button>
      </div>)}
    </div>}
    {detail && !disabled && <div id="summary-selection-details" className="summary-details">
      <div><strong>{detail.label}</strong><button type="button" aria-label="Close selection details" onClick={() => { setExpanded(undefined); openButton.current?.focus(); }}>×</button></div>
      <ul>{detail.values.map((value, index) => <li key={`${index}:${value}`}>{value}</li>)}</ul>
    </div>}
  </section>;
}

createRoot(document.getElementById("root")!).render(<FoundryWidget config={Config}><FilterSummary /></FoundryWidget>);


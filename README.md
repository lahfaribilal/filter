# Shared Vehicle Management filter center

Filter controls only; existing Workshop navigation, Grid/Table and Actions stay native. This folder is an independent Git repository. Copy the five runtime files together into a folder in the existing Foundry widget scaffold:

```text
filters.ts       # Client, rules, server-side queries, counts and choices
main.config.ts   # Widget bindings/events
main.tsx         # Bar and modal panel, selected through displayMode
widget.css
index.html       # Register this entry with the host's widget Vite configuration
```

Use existing React, OSDK and widget dependencies; there is intentionally no new application scaffold. Ensure the generated SDK includes `VmVehicleManagementMain`, `VehicleManagementByProjectTable1`, and their links `vehicleManagementByProjectTable1s` / `vmVehicleManagementMain`. Supplied user excerpts establish these exact names. Generated SDK typechecking must run in Foundry.

## Workshop setup

1. Create a base Main Object Set before user filters. Keep `Tag = Test` here only for testing. Do not bind the existing final filtered population as the base.
2. Create writable variables for matching Main objects, matching By Project objects, filter state (string, initially empty), modal open (Boolean, initially false), and panel field (string, initially `contremarque`). Initialize matching vehicles to the base population until the first Apply; associate selections only become authoritative after Apply.
3. Place this widget above the existing display with `displayMode` = `bar`. Place a second instance inside a native **modal overlay**, with `displayMode` = `panel`. Both bind the same base/result/state/open/field variables.
4. Bind the modal's variable-backed open state to `panelOpen`. Native header/backdrop closing must update that Boolean. This resets panel drafts even if the widget stays mounted.
5. Enable the widget event parameter updates to those writable variables. `openFilters` sets the field and open state; `filtersApplied` writes rules and both result sets and closes the modal; `closeFilters` closes without applying. If the host requires explicit Set variable actions for parameter updates, configure them using the event's updated values. No Refresh data event is needed for selection changes.
6. Bind a duplicate native Grid/Table to matching vehicles first. Do not add old fixed/dynamic outputs or project restrictions onto the result. After verification, rewire intended consumers. Their displayed project/status arrays still contain the full vehicle properties; showing only matching associations in native cells requires separate display configuration.
7. Set the bar's height to Auto with room for chips; use a suitable modal width (about 900 px), bounded host height and internal scrolling. Panel content flows; the parent modal provides the overlay, not an iframe dialog. No native form submission or storage permissions are needed.
8. Enable Workshop state saving for `filterState` with a stable external ID. Save semantic rules rather than depending solely on a temporary Object Set RID. The bar rebuilds and republishes result sets on mount and when restored semantic state changes. Verify the complete saved-view round trip live.

## Implemented scope / limits

- Project + current real Status match the same association via server-side pivots. Matching vehicles remain inside the base set. Unrestricted vehicles without a project remain visible. Counts are full-query aggregates before native pagination.
- IDs, Contremarque, VIN, Step, Silhouette, Energy, Drivetrain, Powertrain, AEE, Program, Platform, ADAS Wave and Regulation use documented scalar fields. Current Usage and detected Configuration are deliberately deferred until their source schemas/temporal rules are available; Main summary fields do not substitute for those requirements.
- OR values / AND criteria; explicit null sentinel survives JSON round trips. **No value means null/missing, not an empty string.** Empty strings remain separate exact values.
- Contremarque literal Starts with uses a case-sensitive lexical range. Keyword search uses OSDK term-prefix queries on title, ID, Contremarque and VIN; Enter or Search applies it. Project opens an inline searchable multi-select with Apply projects; it works without a modal binding. The list expands within the widget bounds, so allow Auto height up to about 500 px.
- Project choices use unique Main.projectConcerned array elements from the vehicle population constrained by other criteria (excluding Project itself). Only that array property is fetched, across all snapshot pages, with per-vehicle deduplication and retained selected zero-result values. No separate Project object or By Project project catalogue is used. Project/Status matching still uses association records.
- Other facets exclude their own criterion, retain selected absent options, cap at 1,000 buckets, and search scalar fields server-side. Status aliases normalize for display and resolve stored variants before filtering. Combined alias facet counts are omitted where summing would double-count vehicles. Association counts are distinct vehicles where available.
- No mock data, Action or ontology write. Project choice extraction reads only the project array across the filtered population; other facets use server aggregates. Dynamic addition is limited to supported fields in the category selector.
- Host acknowledgement is required after Apply. SDK temporary-set creation failures may not surface to the emitter; if the waiting message persists, inspect Network and bindings. No false success is shown.

## Validation

Run `node --test filters.test.mjs` where TypeScript is installed (or set `TYPESCRIPT_PATH` to the compiler). Focused tests cover null/clear semantics, prefix bounds, state validation, aliases, association query construction and retained zero-result choices. Run the external repository's TypeScript/lint checks after copying; no local Foundry build was available.

Live checks: apply/clear/broaden, no-value plus a named value, cancel/reopen, modal header close/reopen, cross-project mismatch, selected zero-result removal, saved-state restoration/republication, and counts versus native pagination. Permissions and actual link directions need live validation.

Official references: [parameters and Object Set updates](https://www.palantir.com/docs/foundry/custom-widgets/parameters-and-events), [links and sets](https://palantir.github.io/osdk-ts/sdk/links), [filter predicates](https://palantir.github.io/osdk-ts/sdk/filtering), [Workshop overlays](https://www.palantir.com/docs/foundry/workshop/variable-backed-layouts).

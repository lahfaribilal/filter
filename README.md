# Vehicle Management filter center

One filter-only widget inside a native Workshop **modal overlay**. Existing Grid/Table, navigation and Actions stay native. This is an independent Git repository.

## Production files

Copy these five runtime files together into the existing Foundry scaffold and register `index.html` with the host widget Vite setup:

- `filters.ts`: own Foundry client, rule state, queries, choices and counts.
- `main.config.ts`: Workshop bindings and events.
- `main.tsx`: unified modal; no separate bar/panel modes.
- `widget.css`: modal layout, responsive columns and internal scrolling.
- `index.html`: widget entry.

Uses existing React/OSDK dependencies and generated `@custom-widget/sdk`. Generated types must include Main, By Project, **`VmswAndHwConfiguration`** (display name Vehicle Usage History), and **`ConfigurationManagementConfDetectionTimeline`** (actual detection events, not the similarly named Gantt resource object). Confirmed links: Main → `vehicleManagementByProjectTable1s`, By Project → `vmVehicleManagementMain`, Usage History → `vmVehicleManagementMain`.

## Workshop integration / migration

1. Place **one instance** inside a native modal, approximately 900 px wide and 620 px high, bounded by the available viewport. Give the widget Flex/fill sizing; its compact header/footer stay visible; only the option lists scroll at the intended desktop size. Category navigation uses a left sidebar with a heading and aligned field/search controls in the right panel. The global keyword input was removed as requested; per-field search remains, and any restored keyword rule stays visible as a removable chip. Narrow or short viewports use body scrolling as a fallback.
2. Bind `baseVehicles` to Main before user filters. Keep `Tag = Test` here during testing only. Do not bind the old final filtered population as the base.
3. Bind writable variables to `matchingVehicles` (Main Object Set), `matchingAssociations` (By Project Object Set), `filterState` (JSON string, initially empty) and `panelOpen` (Boolean).
4. Bind the modal's variable-backed open state to `panelOpen`. A native page button opens the modal by setting it true or using Workshop Open overlay. Header/backdrop closure must update that same Boolean, so cancel/reopen discards drafts even when the widget stays mounted.
5. Enable `filtersApplied` updates for explicit Apply (JSON, both result sets, `panelOpen=false`); `closeFilters` closes the modal. New `populationsUpdated` updates only the result sets in the background: never attach Close overlay to it. Set Display optimization to **Eagerly mount + Never unmount** so JSON changes from other widgets are processed even before the modal first opens. Bind the overlay Boolean to `panelOpen` to discard cancelled drafts and pause choice/count requests while closed.
6. Remove the old bar instance, `displayMode`/`panelField` bindings and `openFilters` event configuration. Refresh the published widget config to remove these obsolete entries. Existing base/result/state/open variable names remain valid.
7. Bind a duplicate native Grid/Table to `matchingVehicles`; initialize that variable to the base until first publication. Do not combine old fixed/dynamic filter outputs with the result. Project/status summary arrays in native vehicle cells remain full properties; showing only matching associations needs separate display configuration.
8. Enable state saving for `filterState` with a stable external ID. The mounted central instance rebuilds results when applied JSON or the base population changes, even while closed. Draft edits never publish; Apply publishes both sets and closes, Cancel discards. Background publication does not write JSON or modal visibility. Keep only one resolver instance; other widgets may patch the same JSON and consume the result sets. An unmounted widget cannot recompute, so eager mounting is required.

## Implemented / pending

- Identity and documented scalar attributes; literal case-sensitive Contremarque prefix; keyword term-prefix search; current real Status and Project matched on the **same association**, with normalized legacy status variants.
- Project choices are unique values from Main's `projectConcerned` array across all snapshot pages of the other-filtered vehicle population. Only that property is fetched. Selected zero-result values remain visible. No separate Project catalogue.
- OR values / AND fields, self-excluding facets, explicit null/missing sentinel in JSON, chips, Clear all, draft counts before pagination. Null/missing differs from the empty string.
- Scalar facets use server aggregates capped at 1,000 buckets with server-side search. Alias counts are omitted if summing would double-count distinct vehicles.
- Vehicle usage supports **Current** (current instant) and **At a date** (00:00 UTC on that date). Usage Type and Fleet Name / Customer must match one history record where `usageFrom <= instant` and `usageTo > instant` or the end is missing. Named details match either Fleet or Customer; No value means both missing on an effective record. Vehicles without an effective record do not match an active usage criterion. Existing overlaps remain eligible; no data repairs or latest-record override are applied.
- Usage facets respect the other criteria and selected date. They page only matching vehicle keys, restrict history via its supplied `vehicleTitle` FK in chunks, and aggregate values/counts on the server. No reverse SDK link name is assumed. Duplicate Fleet/Customer labels are merged; ambiguous combined counts are omitted rather than summed.
- Usage mode/date persist in the existing JSON state, active usage chips show the assessment mode/date, and old state remains compatible. Merely choosing a mode/date without a usage criterion does not restrict the population.
- Detected configuration supports **Latest known** (latest `fromDate <= now`, even if ended) and **At a date** (record covering 00:00 UTC, start inclusive/end exclusive, missing end open). Its assessment mode/date persist separately from usage. The event is selected before matching its `confDetected`, so superseded configurations cannot qualify. For overlapping eligible events, latest start wins; equal starts break by PK ascending.
- Detection matching uses exact **VIN + project**, on the association already constrained by Project and Status. Titles can be missing; `vinProj` is not parsed. Use the stored `confDetected`, including **Partial or not detected**, without substituting `mostMatchingConf`. **No detection record** (`__no_detection__`) means no applicable event for that association; an existing event with a null configuration remains **No value** (`__missing__`). Missing association VIN/project cannot match an event and therefore yields No detection record.
- Configuration queries page only association identifiers and selected detection fields. VIN queries are batched, ordered newest first, and stop when all requested pairs are resolved or pages end. Facets exclude their own selection, retain zero-result choices, and count distinct vehicle keys. Matching association IDs are returned as a constrained Object Set; Grid/Table still receive distinct vehicles. No mock data or ontology writes.
- Host temporary-set errors may not surface to the emitter. If acknowledgement stalls, inspect bindings and Network. Do not automatically retry uncertain publication.

## Validation

Twenty logic tests plus a closed-modal synchronization regression: `node --test filters.test.mjs synchronization.test.mjs` with TypeScript available, or `TYPESCRIPT_PATH` pointing to its compiler. Syntax checked locally; generated SDK typecheck/lint remains external. User confirmed home, usage and configuration operation. Two-way JSON synchronization still needs live validation. Configuration coverage includes chronology, exact boundaries, cross-project mismatch, partial/no record, independent dates, facets and pagination.

Verify both association predicates, No value plus named values, clear/broaden, search and zero results, chip removal, Apply/Cancel, backdrop/header close then reopen, counts against native pagination, and saved-view restoration. The modal performs no native form submission and requires no extra iframe permissions.

Official references: [widget parameters](https://www.palantir.com/docs/foundry/custom-widgets/parameters-and-events), [OSDK links](https://palantir.github.io/osdk-ts/sdk/links), [filtering](https://palantir.github.io/osdk-ts/sdk/filtering), [Workshop overlay state](https://www.palantir.com/docs/foundry/workshop/variable-backed-layouts).

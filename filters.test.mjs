import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const ts = require(process.env.TYPESCRIPT_PATH || "typescript");
const code = ts.transpileModule(fs.readFileSync(process.env.FILTERS_SOURCE || new URL("./filters.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const module = { exports: {} };
const stateModule = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL("./filter-state.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText,
  { module: stateModule, exports: stateModule.exports, structuredClone });
let usageRoot, detectionRoot;
const testClient = type => type.apiName === "detection" ? detectionRoot : usageRoot;
vm.runInNewContext(code, { module, exports: module.exports, structuredClone, window: { location: { origin: "https://test.invalid" } }, require: name => name === "./filter-state" ? stateModule.exports : name === "../client.js" ? { client: testClient } : name === "@osdk/client" ? { createClient: () => testClient } : name === "@osdk/widget.client" ? { createFoundryWidgetTokenProvider: () => ({}) } : { $ontologyRid: "test", VmswAndHwConfiguration: { apiName: "usage" }, ConfigurationManagementConfDetectionTimeline: { apiName: "detection" } } });
const f = module.exports;
const plain = value => JSON.parse(JSON.stringify(value));
test("missing values serialize explicitly and remain distinct from no selection", () => {
  const state = f.toggle(f.emptyState(), "energy", f.MISSING, true);
  assert.deepEqual(plain(f.parseState(f.serialize(state))), plain(state));
  assert.deepEqual(plain(f.ruleClause("energy", state.rules.energy)), { $or: [{ energy: { $isNull: true } }] });
  assert.deepEqual(plain(f.toggle(state, "energy", f.MISSING, false).rules), {});
});
test("multiple values including No value form OR", () => {
  assert.deepEqual(plain(f.ruleClause("energy", { values: ["Electric", f.MISSING] })), { $or: [{ energy: { $eq: "Electric" } }, { energy: { $isNull: true } }] });
});
test("literal prefix uses lexical bounds rather than term-prefix semantics", () => {
  assert.deepEqual(plain(f.ruleClause("contremarque", { values: [], prefix: "02Q" })), { $or: [{ $and: [{ contremarque: { $gte: "02Q" } }, { contremarque: { $lt: "02R" } }] }] });
});
test("malformed saved state fails explicitly", () => {
  assert.throws(() => f.parseState('{"version":2}'));
  assert.throws(() => f.parseState('{"version":1,"query":"","rules":{"status":{"values":[null]}}}'));
});
test("status aliases preserve legacy matching", async () => {
  const source = { aggregate: async () => [{ $group: { status: "Shipment" }, $count: 1 }, { $group: { status: "In Transit / Shipment" }, $count: 1 }] };
  assert.deepEqual(plain(await f.statusVariants(source, ["In transit / Shipment"])), ["In transit / Shipment", "Shipment", "In Transit / Shipment"]);
});
test("project and status filter one association set before reverse pivot", async () => {
  const calls = [];
  const associations = { where: clause => { calls.push(["associationWhere", plain(clause)]); return associations; }, aggregate: async () => [{ $group: { status: "Blocking point" }, $count: 1 }], pivotTo: link => { calls.push(["back", link]); return matched; } };
  const matched = {};
  const base = { where: clause => { calls.push(["vehicleWhere", plain(clause)]); return base; }, pivotTo: link => { calls.push(["forward", link]); return associations; }, intersect: result => { assert.equal(result, matched); return matched; } };
  const state = { version: 1, query: "", rules: { project: { values: ["CIA-2026"] }, status: { values: ["Blocking Point"] }, energy: { values: ["Electric"] } } };
  const result = await f.resolveScope(base, state, f.LINKS);
  assert.equal(result.vehicles, matched);
  const predicate = calls.find(call => call[0] === "associationWhere")[1];
  assert.equal(predicate.$and.length, 2);
  assert.equal(predicate.$and[0].$or[0].projectConecned.$eq, "CIA-2026");
  assert.equal(predicate.$and[1].$or[1].status.$eq, "Blocking point");
  assert.ok(calls.some(call => call[1] === "vmVehicleManagementMain"));
});
test("Clear all returns the base vehicles including vehicles without projects", async () => {
  const base = { pivotTo: () => ({}) };
  const result = await f.resolveScope(base, f.emptyState(), f.LINKS);
  assert.equal(result.vehicles, base);
});
test("a selected zero-result facet value remains removable", async () => {
  const base = { aggregate: async () => [{ $group: { energy: "Electric" }, $count: 2 }] };
  const result = await f.options(base, { version: 1, query: "", rules: { energy: { values: ["Diesel"] } } }, { toAssociations: "", toVehicles: "" }, "energy", "");
  assert.equal(result.items.find(item => item.value === "Diesel").count, 0);
});
test("project choices come from Main arrays across pages, excluding their own selection", async () => {
  const requests = [];
  const base = { fetchPage: async request => {
    requests.push(plain(request));
    return request.$nextPageToken ? { data: [{ projectConcerned: ["A", "C"] }, { projectConcerned: null }], nextPageToken: undefined } : { data: [{ projectConcerned: ["A", "B", "A"] }], nextPageToken: "page2" };
  } };
  const state = { version: 1, query: "", rules: { project: { values: ["Selected without matches"] } } };
  const result = await f.options(base, state, { toAssociations: "", toVehicles: "" }, "project", "");
  assert.deepEqual(plain(result.items), [{ value: "A", label: "A", count: 2 }, { value: "B", label: "B", count: 1 }, { value: "C", label: "C", count: 1 }, { value: "Selected without matches", label: "Selected without matches", count: 0 }]);
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0].$select, ["projectConcerned"]);
});
test("project choices use vehicles constrained by other filters, with selected values retained during search", async () => {
  let queried = false;
  const filtered = { fetchPage: async () => ({ data: [{ projectConcerned: ["Energy project"] }] }) };
  const base = { where: clause => { assert.equal(clause.$and[0].$or[0].energy.$eq, "Electric"); queried = true; return filtered; } };
  const result = await f.options(base, { version: 1, query: "", rules: { energy: { values: ["Electric"] }, project: { values: ["Zero"] } } }, { toAssociations: "", toVehicles: "" }, "project", "Energy");
  assert.ok(queried);
  assert.deepEqual(plain(result.items.map(item => item.value)), ["Energy project", "Zero"]);
});

// Small in-memory query evaluator exercises the composed usage queries against
// records, including boundaries and cross-record false positives.
function matches(row, clause) {
  return Object.entries(clause).every(([field, op]) => {
    if (field === "$and") return op.every(child => matches(row, child));
    if (field === "$or") return op.some(child => matches(row, child));
    const value = row[field];
    return Object.entries(op).every(([operator, expected]) => {
      if (operator === "$isNull") return value == null;
      if (operator === "$eq") return value === expected;
      if (operator === "$in") return expected.includes(value);
      if (operator === "$lte") return value != null && value <= expected;
      if (operator === "$gt") return value != null && value > expected;
      if (operator === "$startsWith") return value?.toLowerCase().startsWith(expected.toLowerCase());
      throw new Error(`Unsupported test operator: ${operator}`);
    });
  });
}
function vehicleSet(ids, associations) {
  return {
    ids,
    intersect: other => vehicleSet(ids.filter(id => other.ids.includes(id)), associations),
    pivotTo: () => associations ? associationSet(associations.filter(row => ids.includes(row.pkLink))) : ({}),
    fetchPage: async () => ({ data: ids.map(title => ({ title, $primaryKey: title })) }),
  };
}
function usageSet(rows) {
  return {
    rows,
    where: clause => usageSet(rows.filter(row => matches(row, clause))),
    union: (...others) => usageSet([...new Set([...rows, ...others.flatMap(other => other.rows)])]),
    pivotTo: link => { assert.equal(link, "vmVehicleManagementMain"); return vehicleSet([...new Set(rows.map(row => row.vehicleTitle))]); },
    aggregate: async query => {
      if (!query.$groupBy) return { vehicleTitle: { exactDistinct: new Set(rows.map(row => row.vehicleTitle)).size } };
      const property = Object.keys(query.$groupBy)[0];
      const values = [...new Set(rows.map(row => row[property] ?? null))];
      return values.map(value => {
        const subset = rows.filter(row => (row[property] ?? null) === value);
        return { $group: { [property]: value }, $count: subset.length, vehicleTitle: { exactDistinct: new Set(subset.map(row => row.vehicleTitle)).size } };
      });
    },
  };
}
test("usage switches at the exact boundary; type/detail cannot match separate records", async () => {
  usageRoot = usageSet([
    { vehicleTitle: "A", usageType: "PSCV", fleetName: "Old fleet", usageFrom: "2026-08-01T00:00:00.000Z", usageTo: "2026-08-08T00:00:00.000Z" },
    { vehicleTitle: "A", usageType: "Pro fleet", customer: "New customer", usageFrom: "2026-08-08T00:00:00.000Z" },
    { vehicleTitle: "B", usageType: "PSCV", customer: "New customer", usageFrom: "2027-01-01T00:00:00.000Z" },
  ]);
  const base = vehicleSet(["A", "B", "No history"]);
  const state = { ...f.emptyState(), usage: { mode: "date", date: "2026-08-08" }, rules: { usageType: { values: ["PSCV"] } } };
  assert.deepEqual((await f.resolveScope(base, state, f.LINKS)).vehicles.ids, []);
  state.usage.date = "2026-08-07";
  assert.deepEqual((await f.resolveScope(base, state, f.LINKS)).vehicles.ids, ["A"]);
  state.rules.usageDetail = { values: ["New customer"] };
  assert.deepEqual((await f.resolveScope(base, state, f.LINKS)).vehicles.ids, []);
  state.usage.date = "2026-08-08";
  state.rules.usageType.values = ["Pro fleet"];
  assert.deepEqual((await f.resolveScope(base, state, f.LINKS)).vehicles.ids, ["A"]);
});
test("overlaps stay eligible; missing detail means both fields missing and ORs with named values", async () => {
  usageRoot = usageSet([
    { vehicleTitle: "A", usageType: "PSCV", usageFrom: "2026-08-01T00:00:00.000Z" },
    { vehicleTitle: "A", usageType: "Pro fleet", customer: "Customer", usageFrom: "2026-08-08T00:00:00.000Z" },
    { vehicleTitle: "B", usageType: "PSCV", fleetName: "Fleet", usageFrom: "2026-08-01T00:00:00.000Z" },
    { vehicleTitle: "C", usageType: "PSCV", customer: "Customer", usageFrom: "2026-08-01T00:00:00.000Z" },
  ]);
  const state = { ...f.emptyState(), rules: { usageType: { values: ["PSCV"] }, usageDetail: { values: [f.MISSING, "Fleet"] } } };
  const result = await f.resolveScope(vehicleSet(["A", "B", "C", "No history"]), state, f.LINKS, "2026-09-01T00:00:00.000Z");
  assert.deepEqual(result.vehicles.ids, ["A", "B"]);
});
test("usage choices exclude their own criterion, constrain the other one, and respect base vehicles", async () => {
  usageRoot = usageSet([
    { vehicleTitle: "A", usageType: "PSCV", customer: "Customer", usageFrom: "2026-01-01T00:00:00.000Z" },
    { vehicleTitle: "A", usageType: "Pro fleet", usageFrom: "2026-01-01T00:00:00.000Z" },
    { vehicleTitle: "B", usageType: "Outside base", fleetName: "Outside", usageFrom: "2026-01-01T00:00:00.000Z" },
  ]);
  const state = { ...f.emptyState(), usage: { mode: "date", date: "2026-08-08" }, rules: { usageType: { values: ["PSCV"] }, usageDetail: { values: ["Zero selection"] } } };
  const result = await f.options(vehicleSet(["A"]), state, f.LINKS, "usageDetail", "");
  assert.deepEqual(plain(result.items), [{ value: "Customer", label: "Customer", count: 1 }, { value: "Zero selection", label: "Zero selection", count: 0 }]);
  delete state.rules.usageType;
  const broader = await f.options(vehicleSet(["A"]), state, f.LINKS, "usageDetail", "");
  assert.equal(broader.items.find(item => item.value === f.MISSING).count, 1);
});
test("usage state is backward compatible, preserves dates and rejects invalid calendar days", () => {
  assert.deepEqual(plain(f.parseState(f.serialize(f.emptyState()))), plain(f.emptyState()));
  const state = { ...f.emptyState(), usage: { mode: "date", date: "2026-08-08" } };
  assert.deepEqual(plain(f.parseState(f.serialize(state))), plain(state));
  assert.equal(f.usageInstant(state), "2026-08-08T00:00:00.000Z");
  assert.equal(f.usageInstant(f.emptyState(), new Date("2026-08-08T12:50:00Z")), "2026-08-08T12:50:00.000Z");
  assert.throws(() => f.parseState(f.serialize({ ...state, usage: { mode: "date", date: "2026-02-30" } })));
});

function associationSet(rows) {
  return {
    rows,
    where: clause => associationSet(rows.filter(row => matches(row, clause))),
    subtract: other => associationSet(rows.filter(row => !other.rows.some(item => item.pk === row.pk))),
    pivotTo: link => { assert.equal(link, "vmVehicleManagementMain"); return vehicleSet([...new Set(rows.map(row => row.pkLink))]); },
    aggregate: async () => [...new Set(rows.map(row => row.status))].map(status => ({ $group: { status }, $count: 1 })),
    fetchPage: async request => {
      const start = Number(request.$nextPageToken ?? 0);
      return { data: rows.slice(start, start + request.$pageSize).map(row => ({ ...row, $primaryKey: row.pk })), nextPageToken: start + request.$pageSize < rows.length ? String(start + request.$pageSize) : undefined };
    },
  };
}
function detectionSet(rows, requests = []) {
  return {
    where: clause => detectionSet(rows.filter(row => matches(row, clause)), requests),
    fetchPage: async request => {
      requests.push(plain(request));
      const sorted = [...rows].sort((a, b) => b.fromDate.localeCompare(a.fromDate) || a.pk.localeCompare(b.pk));
      const start = Number(request.$nextPageToken ?? 0);
      return { data: sorted.slice(start, start + request.$pageSize), nextPageToken: start + request.$pageSize < sorted.length ? String(start + request.$pageSize) : undefined };
    },
  };
}
const configAssociation = (pk, vin, project, pkLink = "Vehicle", status = "Customer Usage") => ({ pk, vin, projectConecned: project, pkLink, status });
const detection = (pk, vin, project, conf, from, to) => ({ pk, vin, projectConcerned: project, confDetected: conf, fromDate: `${from}T00:00:00.000Z`, toDate: to ? `${to}T00:00:00.000Z` : undefined });

test("Latest known selects before matching values, ignores future events, and retains ended latest records", async () => {
  const associations = associationSet([configAssociation("A", "VIN", "Project")]);
  detectionRoot = detectionSet([
    detection("old", "VIN", "Project", "20.00", "2026-01-01", "2026-02-01"),
    detection("latest", "VIN", "Project", "22.25", "2026-02-01", "2026-03-01"),
    detection("future", "VIN", "Project", "99.00", "2027-01-01"),
  ]);
  const rows = await f.configurationRows(associations, f.emptyState(), "2026-12-20T00:00:00.000Z");
  assert.equal(rows[0].value, "22.25");
  // Use dated mode for deterministic full-scope filtering: old configuration
  // must not return simply because it exists somewhere in history.
  const state = { ...f.emptyState(), configuration: { mode: "date", date: "2026-02-15" }, rules: { configuration: { values: ["20.00"] } } };
  const result = await f.resolveScope(vehicleSet(["Vehicle"], associations.rows), state, f.LINKS);
  assert.deepEqual(result.vehicles.ids, []);
});
test("dated configuration switches at the boundary and distinguishes partial, missing field and no record", async () => {
  const associations = associationSet([configAssociation("A", "VIN", "Project"), configAssociation("B", "VIN", "Other"), configAssociation("C", "OTHER", "Project")]);
  detectionRoot = detectionSet([
    detection("old", "VIN", "Project", "22.25", "2026-01-01", "2026-02-01"),
    detection("partial", "VIN", "Project", "Partial or not detected", "2026-02-01", "2026-03-01"),
    detection("missing", "OTHER", "Project", undefined, "2026-01-01"),
  ]);
  const state = { ...f.emptyState(), configuration: { mode: "date", date: "2026-02-01" } };
  const rows = await f.configurationRows(associations, state);
  assert.deepEqual(plain(rows.map(row => row.value)), ["Partial or not detected", f.NO_DETECTION, f.MISSING]);
  state.configuration.date = "2026-03-01";
  assert.equal((await f.configurationRows(associations, state))[0].value, f.NO_DETECTION);
});
test("Project, Status and Configuration must match one association even with the same VIN", async () => {
  const associations = [configAssociation("A", "VIN", "SmartCar W2"), configAssociation("B", "VIN", "CIA-2026", "Vehicle", "Blocking Point")];
  detectionRoot = detectionSet([detection("smart", "VIN", "SmartCar W2", "22.40", "2026-01-01"), detection("cia", "VIN", "CIA-2026", "CIA_26.18", "2026-01-01")]);
  const state = { ...f.emptyState(), configuration: { mode: "date", date: "2026-02-01" }, rules: { status: { values: ["Customer Usage"] }, configuration: { values: ["CIA_26.18"] } } };
  const base = vehicleSet(["Vehicle"], associations);
  assert.deepEqual((await f.resolveScope(base, state, f.LINKS)).vehicles.ids, []);
  state.rules.configuration.values = ["22.40"];
  const matched = await f.resolveScope(base, state, f.LINKS);
  assert.deepEqual(matched.vehicles.ids, ["Vehicle"]);
  assert.deepEqual(matched.associations.rows.map(row => row.pk), ["A"]);
});
test("configuration facets self-exclude, retain zero selections, and count distinct scoped vehicles", async () => {
  const associations = [configAssociation("A", "VIN", "Project"), configAssociation("B", "VIN", "Other")];
  detectionRoot = detectionSet([detection("full", "VIN", "Project", "22.25", "2026-01-01")]);
  const state = { ...f.emptyState(), configuration: { mode: "date", date: "2026-02-01" }, rules: { configuration: { values: ["Zero choice"] } } };
  const result = await f.options(vehicleSet(["Vehicle"], associations), state, f.LINKS, "configuration", "");
  assert.deepEqual(plain(result.items), [{ value: "22.25", label: "22.25", count: 1 }, { value: f.NO_DETECTION, label: "No detection record", count: 1 }, { value: "Zero choice", label: "Zero choice", count: 0 }]);
  state.rules.configuration.values = [f.NO_DETECTION, "22.25"];
  assert.equal((await f.resolveScope(vehicleSet(["Vehicle"], associations), state, f.LINKS)).associations.rows.length, 2);
});
test("usage and configuration dates remain independent through querying and saved-state roundtrip", async () => {
  const associations = [configAssociation("A", "VIN", "Project")];
  usageRoot = usageSet([{ vehicleTitle: "Vehicle", usageType: "PSCV", usageFrom: "2026-01-01T00:00:00.000Z", usageTo: "2026-02-01T00:00:00.000Z" }]);
  detectionRoot = detectionSet([detection("config", "VIN", "Project", "22.25", "2026-03-01", "2026-04-01")]);
  const state = { ...f.emptyState(), usage: { mode: "date", date: "2026-01-15" }, configuration: { mode: "date", date: "2026-03-15" }, rules: { usageType: { values: ["PSCV"] }, configuration: { values: ["22.25"] } } };
  assert.deepEqual((await f.resolveScope(vehicleSet(["Vehicle"], associations), state, f.LINKS)).vehicles.ids, ["Vehicle"]);
  assert.deepEqual(plain(f.parseState(f.serialize(state))), plain(state));
  state.configuration.date = "2026-02-30";
  assert.throws(() => f.parseState(f.serialize(state)));
});
test("configuration resolution follows every association and detection page", async () => {
  const associations = Array.from({ length: 501 }, (_, index) => configAssociation(String(index), "VIN", `Project ${index}`));
  const requests = [];
  detectionRoot = detectionSet(associations.map((row, index) => detection(String(index), row.vin, row.projectConecned, "22.25", "2026-01-01")), requests);
  const state = { ...f.emptyState(), configuration: { mode: "date", date: "2026-03-15" } };
  const rows = await f.configurationRows(associationSet(associations), state);
  assert.equal(rows.length, 501);
  assert.ok(rows.every(row => row.value === "22.25"));
  assert.equal(requests.length, 2);
  assert.equal(requests[1].$nextPageToken, "500");
  assert.ok(requests.every(request => request.$snapshot && request.$select.includes("fromDate")));
});

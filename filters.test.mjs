import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const ts = require(process.env.TYPESCRIPT_PATH || "typescript");
const code = ts.transpileModule(fs.readFileSync(new URL("./filters.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const module = { exports: {} };
let usageRoot;
vm.runInNewContext(code, { module, exports: module.exports, structuredClone, window: { location: { origin: "https://test.invalid" } }, require: name => name === "@osdk/client" ? { createClient: () => () => usageRoot } : name === "@osdk/widget.client" ? { createFoundryWidgetTokenProvider: () => ({}) } : { $ontologyRid: "test", VmswAndHwConfiguration: {} } });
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
function vehicleSet(ids) {
  return {
    ids,
    intersect: other => vehicleSet(ids.filter(id => other.ids.includes(id))),
    pivotTo: () => ({}),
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

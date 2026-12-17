import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const ts = require(process.env.TYPESCRIPT_PATH || "typescript");
const code = ts.transpileModule(fs.readFileSync(new URL("./filters.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const module = { exports: {} };
vm.runInNewContext(code, { module, exports: module.exports, structuredClone, window: { location: { origin: "https://test.invalid" } }, require: name => name === "@osdk/client" ? { createClient: () => ({}) } : name === "@osdk/widget.client" ? { createFoundryWidgetTokenProvider: () => ({}) } : { $ontologyRid: "test" } });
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

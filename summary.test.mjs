import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const ts = require(process.env.TYPESCRIPT_PATH || "typescript");
const modules = new Map();
function load(name) {
  if (modules.has(name)) return modules.get(name);
  const module = { exports: {} };
  const source = fs.readFileSync(new URL(`${name}.ts`, import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext(code, { module, exports: module.exports, structuredClone, require: load });
  modules.set(name, module.exports);
  return module.exports;
}
const f = load("./filter-state"), s = load("./applied-filters");
const plain = value => JSON.parse(JSON.stringify(value));
const sample = () => ({ version: 1, query: "test", rules: { project: { values: ["€7", "ADAS"] }, status: { values: ["Shipment"] }, drivetrain: { values: [f.MISSING, ""] }, contremarque: { values: ["AB"], prefix: "XY" } }, usage: { mode: "date", date: "2026-12-01" }, configuration: { mode: "date", date: "2026-12-20" } });

test("summary exposes every applied criterion, dates, prefix and distinct missing values", () => {
  const chips = plain(s.appliedChips(sample()));
  assert.equal(chips.length, 7);
  assert.deepEqual(chips.find(x => x.id === "drivetrain").values, ["No value", "Empty string"]);
  assert.deepEqual(chips.find(x => x.id === "status").values, ["In transit / Shipment"]);
  assert.deepEqual(chips.find(x => x.id === "contremarque").values, ["AB", "Starts with “XY”"]);
  assert.equal(chips.find(x => x.id === "usageDate").values[0], "2026-12-01");
  assert.equal(chips.find(x => x.id === "configurationDate").values[0], "2026-12-20");
  assert.equal(s.appliedChips(f.emptyState()).length, 0);
});

test("removing one group preserves all other criteria and independent dates", () => {
  const state = sample(), next = s.removeChip(state, "project");
  assert.equal(next.rules.project, undefined);
  assert.deepEqual(plain(next.rules.contremarque), state.rules.contremarque);
  assert.deepEqual(plain(next.usage), state.usage);
  assert.deepEqual(plain(next.configuration), state.configuration);
  assert.equal(next.query, "test");
  assert.ok(state.rules.project);
  const withoutDate = s.removeChip(next, "configurationDate");
  assert.equal(withoutDate.configuration, undefined);
  assert.deepEqual(plain(withoutDate.usage), state.usage);
});

test("rapid removals survive intermediate host echoes; external JSON wins afterwards", () => {
  const bridge = s.createBridge();
  s.receiveState(bridge, JSON.stringify(sample()));
  const first = s.publishState(bridge, s.removeChip(bridge.state, "project"));
  const second = s.publishState(bridge, s.removeChip(bridge.state, "status"));
  assert.equal(s.receiveState(bridge, first).rules.status, undefined);
  assert.equal(s.receiveState(bridge, second).rules.project, undefined);
  assert.equal(bridge.pending.length, 0);
  s.receiveState(bridge, JSON.stringify({ ...sample(), query: "restored" }));
  assert.equal(bridge.state.query, "restored");
  assert.ok(bridge.state.rules.project);
  s.publishState(bridge, f.emptyState());
  s.receiveState(bridge, f.serialize(f.emptyState()));
  assert.deepEqual(plain(bridge.state), plain(f.emptyState()));
});

test("invalid shared JSON does not mutate a valid bridge", () => {
  const bridge = s.createBridge();
  s.receiveState(bridge, JSON.stringify(sample()));
  const before = JSON.stringify(bridge);
  assert.throws(() => s.receiveState(bridge, '{"version":2}'));
  assert.equal(JSON.stringify(bridge), before);
});

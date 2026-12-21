import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const ts = require(process.env.TYPESCRIPT_PATH || "typescript");
const code = ts.transpileModule(fs.readFileSync(new URL("./main.tsx", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
}).outputText;

// Exercise the real publication effect with a closed overlay and controlled async queries.
function harness() {
  const hooks = [], effects = [], queries = [], events = [];
  let cursor = 0;
  const context = { parameters: { state: "loaded", values: { baseVehicles: { objectSet: {} }, panelOpen: false, filterState: '{"version":1,"query":"","rules":{}}' } },
    emitEvent: (id, payload) => events.push({ id, updates: payload.parameterUpdates }) };
  const react = {
    useRef: value => { const i = cursor++; return hooks[i] ??= { current: value }; },
    useState: initial => { const i = cursor++; if (!(i in hooks)) hooks[i] = initial; return [hooks[i], value => { hooks[i] = typeof value === "function" ? value(hooks[i]) : value; }]; },
    useMemo: factory => { cursor++; return factory(); },
    useEffect: (run, deps) => {
      const i = cursor++, old = hooks[i];
      if (old && deps.every((value, index) => Object.is(value, old.deps[index]))) return;
      old?.cleanup?.(); hooks[i] = { deps }; effects.push(() => { hooks[i].cleanup = run(); });
    },
  };
  const module = { exports: {} };
  const filters = {
    emptyState: () => ({ version: 1, query: "", rules: {} }),
    parseState: raw => JSON.parse(raw), serialize: JSON.stringify, FIELDS: {}, LINKS: {},
    resolveScope: (base, state) => new Promise(resolve => queries.push({ base, state, resolve })),
    counts: async () => ({}),
  };
  vm.runInNewContext(code, { module, exports: module.exports, document: { getElementById: () => ({}) },
    window: { setTimeout: run => { run(); return 1; } }, clearTimeout() {},
    require: name => name === "react" ? react : name === "react-dom/client" ? { createRoot: () => ({ render() {} }) }
      : name === "@osdk/widget.client-react" ? { useFoundryWidgetContext: { withTypes: () => () => context } }
      : name === "./filters" ? filters : name === "react/jsx-runtime" ? { jsx: () => null, jsxs: () => null } : {},
  });
  const render = () => { cursor = 0; module.exports.Widget(); effects.splice(0).forEach(run => run()); };
  return { context, queries, events, render };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test("closed modal publishes only newest JSON results without writing state or closing events", async () => {
  const h = harness(); h.render();
  assert.equal(h.queries.length, 1);
  h.context.parameters.values.filterState = '{"version":1,"query":"","rules":{"energy":{"values":["__missing__"]}}}';
  h.render(); assert.equal(h.queries.length, 2);
  h.queries[1].resolve({ vehicles: "new vehicles", associations: "new associations" }); await settle();
  h.queries[0].resolve({ vehicles: "stale", associations: "stale" }); await settle();
  assert.deepEqual(JSON.parse(JSON.stringify(h.events)), [{ id: "populationsUpdated", updates: { matchingVehicles: "new vehicles", matchingAssociations: "new associations", selectedProjects: [], selectedStatuses: [], selectedPlatforms: [], selectedSilhs: [], selectedSteps: [], selectedAees: [] } }]);
  h.render(); assert.equal(h.queries.length, 2);
  h.context.parameters.values.baseVehicles = { objectSet: {} };
  h.render(); assert.equal(h.queries.length, 3, "same JSON must recompute for a changed base");
  h.queries[2].resolve({ vehicles: "new base", associations: "new base associations" }); await settle();
  assert.equal(h.events.length, 2);
});

test("closed modal exports all six selections, preserves missing markers, and clears stale arrays", async () => {
  const h = harness();
  const rules = {
    project: { values: ["J4U", "ADAS_Test"] }, status: { values: ["Customer Usage", "Blocking Point"] },
    plateform: { values: ["Platform A"] }, silh: { values: ["__missing__", ""] },
    step: { values: ["X0"] }, aee: { values: ["Architecture A"] },
  };
  h.context.parameters.values.filterState = JSON.stringify({ version: 1, query: "", rules });
  h.render();
  h.queries[0].resolve({ vehicles: "vehicles", associations: "associations" }); await settle();
  const updates = JSON.parse(JSON.stringify(h.events[0].updates));
  for (const [output, field] of Object.entries({ selectedProjects: "project", selectedStatuses: "status", selectedPlatforms: "plateform", selectedSilhs: "silh", selectedSteps: "step", selectedAees: "aee" })) {
    assert.deepEqual(updates[output], rules[field].values);
  }
  h.context.parameters.values.filterState = JSON.stringify({ version: 1, query: "", rules: {} });
  h.render(); h.queries[1].resolve({ vehicles: "all", associations: "all" }); await settle();
  for (const output of Object.keys(updates).filter(key => key.startsWith("selected"))) {
    assert.deepEqual(JSON.parse(JSON.stringify(h.events[1].updates[output])), []);
  }
});

const jsonEvents = h => h.events.filter(event => event.id === "filterStateChanged");
const readJson = event => JSON.parse(event.updates.filterState);

test("initial empty, undefined and late bindings do not erase saved JSON", async () => {
  const h = harness(), p = h.context.parameters.values;
  p.filterState = JSON.stringify({ version: 1, query: "saved", rules: { project: { values: ["J4U"] } } });
  p.selectedProjects = [];
  h.render(); assert.equal(jsonEvents(h).length, 0);
  p.selectedStatuses = []; h.render(); assert.equal(jsonEvents(h).length, 0);
  h.queries.at(-1).resolve({ vehicles: "v", associations: "a" }); await settle();
  Object.assign(p, h.events.at(-1).updates); h.render();
  assert.equal(jsonEvents(h).length, 0, "own exports must not loop back to JSON");
  p.selectedProjects = undefined; h.render();
  assert.equal(jsonEvents(h).length, 0, "undefined is never a clear request");
});

test("native changes merge all six fields, preserve other criteria/dates, and clear explicitly", () => {
  const h = harness(), p = h.context.parameters.values;
  const original = { version: 1, query: "VIN", rules: { configuration: { values: ["22.25"] }, usageDetail: { values: ["Fleet A"] } }, configuration: { mode: "date", date: "2026-12-01" }, usage: { mode: "date", date: "2026-11-01" } };
  p.filterState = JSON.stringify(original);
  const mapping = { selectedProjects: "project", selectedStatuses: "status", selectedPlatforms: "plateform", selectedSilhs: "silh", selectedSteps: "step", selectedAees: "aee" };
  for (const id of Object.keys(mapping)) p[id] = [];
  h.render();
  for (const [id, field] of Object.entries(mapping)) {
    p[id] = [field]; h.render();
  }
  let state = readJson(jsonEvents(h).at(-1));
  for (const field of Object.values(mapping)) assert.deepEqual(state.rules[field].values, [field]);
  assert.equal(state.query, original.query);
  assert.deepEqual(state.configuration, original.configuration); assert.deepEqual(state.usage, original.usage);
  assert.deepEqual(state.rules.configuration, original.rules.configuration); assert.deepEqual(state.rules.usageDetail, original.rules.usageDetail);
  p.filterState = JSON.stringify(state); h.render();
  p.selectedProjects = []; h.render();
  state = readJson(jsonEvents(h).at(-1));
  assert.equal(state.rules.project, undefined); assert.deepEqual(state.rules.status.values, ["status"]);
  const count = jsonEvents(h).length;
  p.selectedStatuses = ["status", "status"]; h.render();
  assert.equal(jsonEvents(h).length, count, "duplicates and ordering are not changes");
});

test("delayed export echoes do not overwrite native edits; intermediate JSON acknowledgements preserve newer edits", async () => {
  const h = harness(), p = h.context.parameters.values;
  p.selectedProjects = []; p.selectedStatuses = []; h.render();
  p.filterState = JSON.stringify({ version: 1, query: "", rules: { project: { values: ["A"] } } });
  h.render(); h.queries.at(-1).resolve({ vehicles: "v", associations: "a" }); await settle();
  p.selectedProjects = ["B"]; h.render();
  const first = jsonEvents(h).at(-1);
  p.selectedStatuses = ["Blocking Point"]; h.render();
  const second = jsonEvents(h).at(-1);
  assert.deepEqual(readJson(second).rules.project.values, ["B"]);
  p.selectedProjects = ["A"]; h.render(); // delayed echo from central publication
  assert.equal(jsonEvents(h).length, 2);
  p.filterState = first.updates.filterState; h.render();
  p.selectedSteps = []; h.render(); // newly initialized binding is not a clear
  p.selectedStatuses = ["Customer Usage"]; h.render();
  const latest = readJson(jsonEvents(h).at(-1));
  assert.deepEqual(latest.rules.project.values, ["B"]);
  assert.deepEqual(latest.rules.status.values, ["Customer Usage"]);
  p.filterState = second.updates.filterState; h.render();
  assert.equal(jsonEvents(h).length, 3);
});

test("restored JSON wins over simultaneous array defaults and exported empty echoes do not clear it", async () => {
  const h = harness(), p = h.context.parameters.values;
  p.selectedProjects = []; h.render();
  h.queries[0].resolve({ vehicles: "v", associations: "a" }); await settle();
  p.filterState = JSON.stringify({ version: 1, query: "", rules: { project: { values: ["restored"] } } });
  p.selectedProjects = ["stale native value"]; h.render();
  p.selectedProjects = []; h.render(); // empty echo from original publication
  assert.equal(jsonEvents(h).length, 0);
});

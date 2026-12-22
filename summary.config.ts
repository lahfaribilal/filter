import { defineConfig } from "@osdk/widget.client";

export default defineConfig({
  id: "sharedFilterSummary",
  name: "Vehicle filters — applied summary",
  description: "Applied-filter chips sharing the central filter JSON. Place above the Home Grid/Table.",
  type: "workshop",
  parameters: {
    filterState: { type: "string", displayName: "Shared filter state (JSON)" },
  },
  events: {
    filterStateChanged: { displayName: "Applied filters changed", parameterUpdateIds: ["filterState"] },
    openFilters: { displayName: "Open existing filter overlay", parameterUpdateIds: [] },
  },
});

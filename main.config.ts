import { VmVehicleManagementMain, VehicleManagementByProjectTable1 } from "@custom-widget/sdk";
import { defineConfig } from "@osdk/widget.client";

export default defineConfig({
  id: "sharedFilterCenter",
  name: "Vehicle Management filters",
  description: "Shared vehicle scope. Use bar mode on the page and panel mode inside a Workshop modal.",
  type: "workshop",
  parameters: {
    displayMode: { type: "string", displayName: "Display mode: bar or panel" },
    baseVehicles: { type: "objectSet", allowedType: VmVehicleManagementMain, displayName: "Base vehicles (before user filters)" },
    matchingVehicles: { type: "objectSet", allowedType: VmVehicleManagementMain, displayName: "Matching vehicles" },
    matchingAssociations: { type: "objectSet", allowedType: VehicleManagementByProjectTable1, displayName: "Matching vehicle-project associations" },
    filterState: { type: "string", displayName: "Shared filter state (JSON)" },
    panelOpen: { type: "boolean", displayName: "Filters modal open" },
    panelField: { type: "string", displayName: "Field to open in filter panel" },
  },
  events: {
    openFilters: { displayName: "Open filters modal", parameterUpdateIds: ["panelField", "panelOpen"] },
    filtersApplied: { displayName: "Filters applied", parameterUpdateIds: ["filterState", "matchingVehicles", "matchingAssociations", "panelOpen"] },
    closeFilters: { displayName: "Close filters modal", parameterUpdateIds: ["panelOpen"] },
  },
});

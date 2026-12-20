import { VmVehicleManagementMain, VehicleManagementByProjectTable1 } from "@custom-widget/sdk";
import { defineConfig } from "@osdk/widget.client";

export default defineConfig({
  id: "sharedFilterCenter",
  name: "Vehicle Management filters",
  description: "Unified vehicle filters. Place one instance inside a native Workshop modal.",
  type: "workshop",
  parameters: {
    baseVehicles: { type: "objectSet", allowedType: VmVehicleManagementMain, displayName: "Base vehicles (before user filters)" },
    matchingVehicles: { type: "objectSet", allowedType: VmVehicleManagementMain, displayName: "Matching vehicles" },
    matchingAssociations: { type: "objectSet", allowedType: VehicleManagementByProjectTable1, displayName: "Matching vehicle-project associations" },
    filterState: { type: "string", displayName: "Shared filter state (JSON)" },
    panelOpen: { type: "boolean", displayName: "Filters modal open" },
  },
  events: {
    populationsUpdated: { displayName: "Filtered populations updated", parameterUpdateIds: ["matchingVehicles", "matchingAssociations"] },
    filtersApplied: { displayName: "Filters applied", parameterUpdateIds: ["filterState", "matchingVehicles", "matchingAssociations", "panelOpen"] },
    closeFilters: { displayName: "Close filters modal", parameterUpdateIds: ["panelOpen"] },
  },
});

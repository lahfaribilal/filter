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
    selectedProjects: { type: "array", subType: "string", displayName: "Selected projects" },
    selectedStatuses: { type: "array", subType: "string", displayName: "Selected statuses" },
    selectedPlatforms: { type: "array", subType: "string", displayName: "Selected platforms" },
    selectedSilhs: { type: "array", subType: "string", displayName: "Selected silhouettes" },
    selectedSteps: { type: "array", subType: "string", displayName: "Selected steps" },
    selectedAees: { type: "array", subType: "string", displayName: "Selected E/E architectures" },
  },
  events: {
    filterStateChanged: { displayName: "Shared filter variables changed", parameterUpdateIds: ["filterState"] },
    populationsUpdated: { displayName: "Filtered populations updated", parameterUpdateIds: ["matchingVehicles", "matchingAssociations", "selectedProjects", "selectedStatuses", "selectedPlatforms", "selectedSilhs", "selectedSteps", "selectedAees"] },
    filtersApplied: { displayName: "Filters applied", parameterUpdateIds: ["filterState", "matchingVehicles", "matchingAssociations", "panelOpen", "selectedProjects", "selectedStatuses", "selectedPlatforms", "selectedSilhs", "selectedSteps", "selectedAees"] },
    closeFilters: { displayName: "Close filters modal", parameterUpdateIds: ["panelOpen"] },
  },
});

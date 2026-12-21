/**
 * Shared RPC contract between the `custom-provider` OpenCode server plugin
 * and its Psychoscript GUI plugin (`gui/init.js`).
 *
 * Plain JSON Schema objects keep this package zero-dependency and directly
 * compatible with `@opencode/plugin` v2.6+ (`Rpc.define` returns the same shape).
 */

const NullableString = {
  anyOf: [{ type: "string" }, { type: "null" }],
};

const NullableNumber = {
  anyOf: [{ type: "number" }, { type: "null" }],
};

const StringArray = {
  type: "array",
  items: { type: "string" },
};

const EmptyObject = {
  type: "object",
  properties: {},
  additionalProperties: false,
};

const ActionResultSchema = {
  type: "object",
  properties: {
    ok: { type: "boolean" },
    message: { type: "string" },
    importedCount: { type: "number" },
  },
  required: ["ok", "message", "importedCount"],
  additionalProperties: false,
};

const ModelEntrySchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    name: { type: "string" },
    modelID: NullableString,
    contextLimit: NullableNumber,
    outputLimit: NullableNumber,
    protocol: NullableString,
    pkg: NullableString,
    effortLevels: StringArray,
    ultraTarget: NullableString,
  },
  required: ["id", "name", "modelID", "contextLimit", "outputLimit", "effortLevels"],
  additionalProperties: false,
};

const DiscoveredModelSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    name: { type: "string" },
    contextLimit: NullableNumber,
    outputLimit: NullableNumber,
  },
  required: ["id", "name", "contextLimit", "outputLimit"],
  additionalProperties: false,
};

const SyncStatusSchema = {
  type: "object",
  properties: {
    checkedAt: { type: "number" },
    ok: { type: "boolean" },
    status: { type: "number" },
    latencyMs: { type: "number" },
    error: NullableString,
    addedCount: { type: "number" },
    removedCount: { type: "number" },
    changedLimitsCount: { type: "number" },
    liveCount: { type: "number" },
  },
  required: [
    "checkedAt",
    "ok",
    "status",
    "latencyMs",
    "error",
    "addedCount",
    "removedCount",
    "changedLimitsCount",
    "liveCount",
  ],
  additionalProperties: false,
};

const NullableSyncStatus = {
  anyOf: [SyncStatusSchema, { type: "null" }],
};

const ModelLimitDiffSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    name: { type: "string" },
    oldContextLimit: NullableNumber,
    newContextLimit: NullableNumber,
    oldOutputLimit: NullableNumber,
    newOutputLimit: NullableNumber,
  },
  required: [
    "id",
    "name",
    "oldContextLimit",
    "newContextLimit",
    "oldOutputLimit",
    "newOutputLimit",
  ],
  additionalProperties: false,
};

const ProviderSyncReportSchema = {
  type: "object",
  properties: {
    providerId: { type: "string" },
    providerName: { type: "string" },
    ok: { type: "boolean" },
    url: { type: "string" },
    status: { type: "number" },
    latencyMs: { type: "number" },
    checkedAt: { type: "number" },
    error: NullableString,
    liveCount: { type: "number" },
    configuredCount: { type: "number" },
    added: {
      type: "array",
      items: DiscoveredModelSchema,
    },
    removed: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          modelID: NullableString,
        },
        required: ["id", "name", "modelID"],
        additionalProperties: false,
      },
    },
    changedLimits: {
      type: "array",
      items: ModelLimitDiffSchema,
    },
  },
  required: [
    "providerId",
    "providerName",
    "ok",
    "url",
    "status",
    "latencyMs",
    "checkedAt",
    "error",
    "liveCount",
    "configuredCount",
    "added",
    "removed",
    "changedLimits",
  ],
  additionalProperties: false,
};

const ProviderEntrySchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    name: { type: "string" },
    protocol: { type: "string" },
    pkg: { type: "string" },
    baseURL: { type: "string" },
    authMode: { type: "string" },
    hasKey: { type: "boolean" },
    apiKeyMask: { type: "string" },
    envVar: { type: "string" },
    envPresent: { type: "boolean" },
    connected: { type: "boolean" },
    headersJson: { type: "string" },
    discoveryFormat: { type: "string" },
    discoveryPath: { type: "string" },
    lastSync: NullableSyncStatus,
    models: {
      type: "array",
      items: ModelEntrySchema,
    },
  },
  required: [
    "id",
    "name",
    "protocol",
    "pkg",
    "baseURL",
    "authMode",
    "hasKey",
    "apiKeyMask",
    "envVar",
    "envPresent",
    "connected",
    "headersJson",
    "discoveryFormat",
    "discoveryPath",
    "lastSync",
    "models",
  ],
  additionalProperties: false,
};

const DesktopCandidateSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    name: { type: "string" },
    protocol: { type: "string" },
    baseURL: { type: "string" },
    modelCount: { type: "number" },
    alreadyExists: { type: "boolean" },
  },
  required: ["id", "name", "protocol", "baseURL", "modelCount", "alreadyExists"],
  additionalProperties: false,
};

const ModelOverrideViewSchema = {
  type: "object",
  properties: {
    providerID: { type: "string" },
    modelID: { type: "string" },
    contextLimit: NullableNumber,
    outputLimit: NullableNumber,
    effortLevels: StringArray,
    ultraTarget: NullableString,
  },
  required: ["providerID", "modelID", "contextLimit", "outputLimit", "effortLevels", "ultraTarget"],
  additionalProperties: false,
};

const StateSchema = {
  type: "object",
  properties: {
    configPath: { type: "string" },
    configExists: { type: "boolean" },
    desktopPath: NullableString,
    desktopCandidates: {
      type: "array",
      items: DesktopCandidateSchema,
    },
    providers: {
      type: "array",
      items: ProviderEntrySchema,
    },
    modelOverrides: {
      type: "array",
      items: ModelOverrideViewSchema,
    },
    lastError: NullableString,
  },
  required: [
    "configPath",
    "configExists",
    "desktopPath",
    "desktopCandidates",
    "providers",
    "modelOverrides",
    "lastError",
  ],
  additionalProperties: false,
};

const CatalogModelSchema = {
  type: "object",
  properties: {
    providerID: { type: "string" },
    providerName: { type: "string" },
    id: { type: "string" },
    name: { type: "string" },
    protocol: { type: "string" },
    isCustomProvider: { type: "boolean" },
    contextLimit: NullableNumber,
    outputLimit: NullableNumber,
    effortLevels: StringArray,
    hasOverride: { type: "boolean" },
    overrideContextLimit: NullableNumber,
    overrideOutputLimit: NullableNumber,
    overrideEffortLevels: StringArray,
    overrideUltraTarget: NullableString,
  },
  required: [
    "providerID",
    "providerName",
    "id",
    "name",
    "protocol",
    "isCustomProvider",
    "contextLimit",
    "outputLimit",
    "effortLevels",
    "hasOverride",
    "overrideContextLimit",
    "overrideOutputLimit",
    "overrideEffortLevels",
    "overrideUltraTarget",
  ],
  additionalProperties: false,
};

export const CustomProviderRpc = {
  id: "custom-provider",
  methods: {
    getState: {
      input: EmptyObject,
      output: StateSchema,
    },
    saveProvider: {
      input: {
        type: "object",
        properties: {
          originalId: NullableString,
          id: { type: "string" },
          name: { type: "string" },
          protocol: { type: "string" },
          customPkg: { type: "string" },
          baseURL: { type: "string" },
          authMode: { type: "string" },
          apiKeyInput: { type: "string" },
          keepExistingKey: { type: "boolean" },
          envVar: { type: "string" },
          headersJson: { type: "string" },
          discoveryFormat: { type: "string" },
          discoveryPath: { type: "string" },
          setAsDefaultModel: { type: "boolean" },
          models: {
            type: "array",
            items: ModelEntrySchema,
          },
        },
        required: [
          "originalId",
          "id",
          "name",
          "protocol",
          "customPkg",
          "baseURL",
          "authMode",
          "apiKeyInput",
          "keepExistingKey",
          "envVar",
          "headersJson",
          "discoveryFormat",
          "discoveryPath",
          "setAsDefaultModel",
          "models",
        ],
        additionalProperties: false,
      },
      output: ActionResultSchema,
    },
    deleteProvider: {
      input: {
        type: "object",
        properties: {
          id: { type: "string" },
        },
        required: ["id"],
        additionalProperties: false,
      },
      output: ActionResultSchema,
    },
    importDesktop: {
      input: {
        type: "object",
        properties: {
          onlyMissing: { type: "boolean" },
        },
        required: ["onlyMissing"],
        additionalProperties: false,
      },
      output: ActionResultSchema,
    },
    importJson: {
      input: {
        type: "object",
        properties: {
          text: { type: "string" },
          overwrite: { type: "boolean" },
        },
        required: ["text", "overwrite"],
        additionalProperties: false,
      },
      output: ActionResultSchema,
    },
    listCatalogModels: {
      input: EmptyObject,
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          error: NullableString,
          models: {
            type: "array",
            items: CatalogModelSchema,
          },
        },
        required: ["ok", "error", "models"],
        additionalProperties: false,
      },
    },
    saveModelOverride: {
      input: {
        type: "object",
        properties: {
          providerID: { type: "string" },
          modelID: { type: "string" },
          protocol: { type: "string" },
          contextLimit: NullableNumber,
          outputLimit: NullableNumber,
          effortLevels: StringArray,
          ultraTarget: NullableString,
        },
        required: [
          "providerID",
          "modelID",
          "protocol",
          "contextLimit",
          "outputLimit",
          "effortLevels",
          "ultraTarget",
        ],
        additionalProperties: false,
      },
      output: ActionResultSchema,
    },
    batchBoostModels: {
      input: {
        type: "object",
        properties: {
          providerID: { type: "string" },
          models: {
            type: "array",
            items: {
              type: "object",
              properties: {
                modelID: { type: "string" },
                protocol: { type: "string" },
              },
              required: ["modelID", "protocol"],
              additionalProperties: false,
            },
          },
          effortLevels: StringArray,
          ultraTarget: NullableString,
          contextLimit: NullableNumber,
          outputLimit: NullableNumber,
        },
        required: ["providerID", "models", "effortLevels", "ultraTarget", "contextLimit", "outputLimit"],
        additionalProperties: false,
      },
      output: ActionResultSchema,
    },
    resetModelOverride: {
      input: {
        type: "object",
        properties: {
          providerID: { type: "string" },
          modelID: { type: "string" },
        },
        required: ["providerID", "modelID"],
        additionalProperties: false,
      },
      output: ActionResultSchema,
    },
    fetchModels: {
      input: {
        type: "object",
        properties: {
          existingId: NullableString,
          baseURL: { type: "string" },
          protocol: { type: "string" },
          authMode: { type: "string" },
          apiKeyInput: { type: "string" },
          envVar: { type: "string" },
          headersJson: { type: "string" },
        },
        required: [
          "existingId",
          "baseURL",
          "protocol",
          "authMode",
          "apiKeyInput",
          "envVar",
          "headersJson",
        ],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          url: { type: "string" },
          suggestedBaseURL: NullableString,
          status: { type: "number" },
          latencyMs: { type: "number" },
          error: NullableString,
          models: {
            type: "array",
            items: DiscoveredModelSchema,
          },
        },
        required: ["ok", "url", "suggestedBaseURL", "status", "latencyMs", "error", "models"],
        additionalProperties: false,
      },
    },
    reloadServer: {
      input: EmptyObject,
      output: ActionResultSchema,
    },
    syncProviderModels: {
      input: {
        type: "object",
        properties: {
          providerId: NullableString,
        },
        required: ["providerId"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          checkedAt: { type: "number" },
          totalNew: { type: "number" },
          totalRemoved: { type: "number" },
          totalChangedLimits: { type: "number" },
          reports: {
            type: "array",
            items: ProviderSyncReportSchema,
          },
        },
        required: ["checkedAt", "totalNew", "totalRemoved", "totalChangedLimits", "reports"],
        additionalProperties: false,
      },
    },
    applyModelSync: {
      input: {
        type: "object",
        properties: {
          providerId: { type: "string" },
          addModels: {
            type: "array",
            items: DiscoveredModelSchema,
          },
          removeIds: StringArray,
          updateLimits: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                contextLimit: NullableNumber,
                outputLimit: NullableNumber,
              },
              required: ["id", "contextLimit", "outputLimit"],
              additionalProperties: false,
            },
          },
          defaultEffortLevels: StringArray,
          defaultUltraTarget: NullableString,
          defaultContextLimit: NullableNumber,
          defaultOutputLimit: NullableNumber,
        },
        required: [
          "providerId",
          "addModels",
          "removeIds",
          "updateLimits",
          "defaultEffortLevels",
          "defaultUltraTarget",
          "defaultContextLimit",
          "defaultOutputLimit",
        ],
        additionalProperties: false,
      },
      output: ActionResultSchema,
    },
  },
  events: {},
};

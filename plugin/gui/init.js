"use strict";

/**
 * OpenCode v2.6+ Psychoscript GUI Plugin: Custom Providers (`custom-provider`).
 *
 * Runs inside OpenCode Desktop (Rune), Web, and remote servers on contract 1.22.
 * All file persistence (`~/.config/opencode/opencode.jsonc`), environment lookup,
 * and `/models` HTTP probing run on the companion server plugin via `Server.RpcAsync`.
 */

const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");

// ---------------------------------------------------------------------------
// Constants & Shared Helpers
// ---------------------------------------------------------------------------

const PROTOCOL_PRESETS = [
  {
    id: "openai-compatible",
    label: "OpenAI Compatible (Chat Completions)",
    pkg: "@opencode/ai/providers/openai-compatible",
    placeholderUrl: "https://api.example.com/v1",
  },
  {
    id: "openai-compatible-responses",
    label: "OpenAI Compatible (Responses API)",
    pkg: "@opencode/ai/providers/openai-compatible/responses",
    placeholderUrl: "https://api.example.com/v1",
  },
  {
    id: "anthropic-compatible",
    label: "Anthropic Compatible (Messages API)",
    pkg: "@opencode/ai/providers/anthropic-compatible",
    placeholderUrl: "https://api.example.com/v1",
  },
  {
    id: "anthropic",
    label: "Anthropic Official Format",
    pkg: "@opencode/ai/providers/anthropic",
    placeholderUrl: "https://api.anthropic.com/v1",
  },
  {
    id: "openai",
    label: "OpenAI Official Format",
    pkg: "@opencode/ai/providers/openai",
    placeholderUrl: "https://api.openai.com/v1",
  },
  {
    id: "openai-chat",
    label: "OpenAI Chat Completions",
    pkg: "@opencode/ai/providers/openai/chat",
    placeholderUrl: "https://api.openai.com/v1",
  },
  {
    id: "openai-responses",
    label: "OpenAI Responses API",
    pkg: "@opencode/ai/providers/openai/responses",
    placeholderUrl: "https://api.openai.com/v1",
  },
  {
    id: "google",
    label: "Google Gemini Compatible",
    pkg: "@opencode/ai/providers/google",
    placeholderUrl: "https://generativelanguage.googleapis.com/v1beta",
  },
  {
    id: "custom",
    label: "Custom Package...",
    pkg: "",
    placeholderUrl: "https://api.example.com/v1",
  },
];

const DISCOVERY_OPTIONS = [
  { value: "none", label: "Off (manual / Fetch Models)" },
  { value: "openai", label: "OpenAI (/models list)" },
  { value: "openrouter", label: "OpenRouter / Bifrost (with limits)" },
  { value: "litellm", label: "LiteLLM (/v1/model/info)" },
];

const AUTH_OPTIONS = [
  { value: "key", label: "API Key (saved or {env:VAR})" },
  { value: "env", label: "Environment Variable" },
  { value: "none", label: "No Auth (Local Server)" },
];

const ALL_EFFORT_OPTIONS = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"];
const ULTRA_TARGET_OPTIONS = ["max", "xhigh", "ultra"];

const CTX_PRESETS = [
  { label: "128K", val: "128000" },
  { label: "200K", val: "200000" },
  { label: "400K", val: "400000" },
  { label: "1M", val: "1000000" },
];

const OUT_PRESETS = [
  { label: "16K", val: "16000" },
  { label: "32K", val: "32000" },
  { label: "64K", val: "64000" },
  { label: "128K", val: "128000" },
];

const CARD_STYLE = Object.freeze({
  direction: "col",
  w: "full",
  pad: 14,
  gap: 10,
  fill: "surface-1",
  border: "border-weak",
  borderWidth: 1,
  radius: 8,
});

const SUBCARD_STYLE = Object.freeze({
  direction: "col",
  w: "full",
  pad: 12,
  gap: 8,
  fill: "surface-2",
  border: "border-weak",
  borderWidth: 1,
  radius: 6,
});

const LABEL_STYLE = Object.freeze({
  size: 12,
  weight: "medium",
  color: "text-weak",
});

const HINT_STYLE = Object.freeze({
  size: 11,
  color: "text-weaker",
});

const TITLE_STYLE = Object.freeze({
  size: 13,
  weight: "semibold",
  color: "text-strong",
});

function slugifyId(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function parseTokenLimit(raw) {
  if (typeof raw === "number" && isFinite(raw) && raw > 0) return Math.trunc(raw);
  const s = String(raw || "").trim().replace(/,/g, "").toLowerCase();
  if (!s) return null;
  const match = s.match(/^(\d+(?:\.\d+)?)\s*([km])?$/);
  if (!match) return null;
  const base = Number(match[1]);
  if (!isFinite(base) || base <= 0) return null;
  const unit = match[2];
  const mult = unit === "m" ? 1000000 : unit === "k" ? 1000 : 1;
  return Math.trunc(base * mult);
}

function formatTokenCount(value) {
  if (typeof value !== "number" || !isFinite(value) || value <= 0) return "";
  if (value >= 1000000 && value % 1000000 === 0) return `${value / 1000000}M`;
  if (value >= 1000 && value % 1000 === 0) return `${value / 1000}K`;
  return String(value);
}

function orderEffortLevels(levels) {
  const rank = {};
  for (let i = 0; i < ALL_EFFORT_OPTIONS.length; i++) {
    rank[ALL_EFFORT_OPTIONS[i]] = i;
  }
  const seen = {};
  const clean = [];
  const src = Array.isArray(levels) ? levels : [];
  for (let i = 0; i < src.length; i++) {
    const val = String(src[i] || "").trim().toLowerCase();
    if (!val || seen[val]) continue;
    seen[val] = true;
    clean.push(val);
  }
  clean.sort((a, b) => {
    const ra = rank[a] !== undefined ? rank[a] : 999;
    const rb = rank[b] !== undefined ? rank[b] : 999;
    if (ra !== rb) return ra - rb;
    return a < b ? -1 : a > b ? 1 : 0;
  });
  return clean;
}

function toggleEffortInList(list, lvl) {
  const current = orderEffortLevels(list);
  const idx = current.indexOf(lvl);
  if (idx >= 0) {
    return current.filter((x) => x !== lvl);
  }
  return orderEffortLevels(current.concat([lvl]));
}

function formatEffortSummary(levels) {
  const ordered = orderEffortLevels(levels);
  if (ordered.length === 0) return "auto";
  if (ordered.length === 1) return ordered[0];
  if (ordered.length <= 2) return ordered.join("/");
  return `${ordered[0]}..${ordered[ordered.length - 1]}`;
}

function defaultUltraTargetForProtocol(protocol) {
  return protocol === "anthropic" || protocol === "anthropic-compatible" || protocol === "google"
    ? "max"
    : "xhigh";
}

function protocolLabel(protocolId) {
  for (let i = 0; i < PROTOCOL_PRESETS.length; i++) {
    if (PROTOCOL_PRESETS[i].id === protocolId) return PROTOCOL_PRESETS[i].label;
  }
  return protocolId || "openai-compatible";
}

function protocolPlaceholder(protocolId) {
  for (let i = 0; i < PROTOCOL_PRESETS.length; i++) {
    if (PROTOCOL_PRESETS[i].id === protocolId) return PROTOCOL_PRESETS[i].placeholderUrl;
  }
  return "https://api.example.com/v1";
}

function compact(items) {
  const out = [];
  for (let i = 0; i < items.length; i++) {
    if (items[i] !== null && items[i] !== undefined && items[i] !== false) {
      out.push(items[i]);
    }
  }
  return out;
}

function protocolShortBadge(protocolId) {
  if (protocolId === "openai-compatible") return "OpenAI Chat";
  if (protocolId === "openai-compatible-responses") return "Responses";
  if (protocolId === "anthropic-compatible") return "Anthropic Compat";
  if (protocolId === "anthropic") return "Anthropic";
  if (protocolId === "openai") return "OpenAI";
  if (protocolId === "openai-chat") return "OpenAI Chat";
  if (protocolId === "openai-responses") return "OpenAI Resp";
  if (protocolId === "google") return "Gemini";
  if (protocolId === "custom") return "Custom Pkg";
  return protocolId || "Custom";
}

function cloneModel(m) {
  return {
    id: String(m.id || ""),
    name: String(m.name || m.id || ""),
    modelID: m.modelID ? String(m.modelID) : null,
    contextLimit: typeof m.contextLimit === "number" ? m.contextLimit : null,
    outputLimit: typeof m.outputLimit === "number" ? m.outputLimit : null,
    protocol: m.protocol ? String(m.protocol) : "inherit",
    pkg: m.pkg ? String(m.pkg) : null,
    effortLevels: orderEffortLevels(m.effortLevels || []),
    ultraTarget: m.ultraTarget ? String(m.ultraTarget) : null,
  };
}

function formatRpcError(res, fallback) {
  if (!res) return fallback || "Server RPC failed.";
  if (res.status === 404) {
    return "Server plugin RPC not found (HTTP 404). Make sure custom-provider is installed in ~/.config/opencode/plugins/custom-provider (both index.js and gui/) and restart OpenCode.";
  }
  if (res.json && typeof res.json.message === "string" && res.json.message) {
    return res.json.message;
  }
  if (res.json && typeof res.json.error === "string" && res.json.error) {
    return res.json.error;
  }
  if (typeof res.error === "string" && res.error) return res.error;
  if (typeof res.text === "string" && res.text.trim()) return res.text.trim().slice(0, 220);
  return fallback || `Request failed (HTTP ${res.status || 0})`;
}

// ---------------------------------------------------------------------------
// Plugin Setup
// ---------------------------------------------------------------------------

module.exports = plugin.defineWindow((ctx) => {
  const Server = ctx.GetService("Server");
  const Models = ctx.GetService("Models");
  const Layout = ctx.GetService("Layout");
  const Dialog = ctx.GetService("Dialog");
  const Toast = ctx.GetService("Toast");
  const System = ctx.GetService("System");

  const changed = ctx.CreateSignal();

  // Persistent editors (created once during setup so hot reload preserves input)
  const edProvName = ctx.CreateEditor("");
  const edProvId = ctx.CreateEditor("");
  const edBaseUrl = ctx.CreateEditor("");
  const edCustomPkg = ctx.CreateEditor("");
  const edApiKey = ctx.CreateEditor("");
  const edEnvVar = ctx.CreateEditor("");
  const edHeaders = ctx.CreateEditor("");
  const edDiscoveryPath = ctx.CreateEditor("");
  const edManualModel = ctx.CreateEditor("");
  const edModelFilter = ctx.CreateEditor("");
  const edDiscFilter = ctx.CreateEditor("");
  const edBatchCtx = ctx.CreateEditor("");
  const edBatchOut = ctx.CreateEditor("");
  const edEditName = ctx.CreateEditor("");
  const edEditModelId = ctx.CreateEditor("");
  const edEditPkg = ctx.CreateEditor("");
  const edEditCtx = ctx.CreateEditor("");
  const edEditOut = ctx.CreateEditor("");

  const edBoostSearch = ctx.CreateEditor("");
  const edBoostProvId = ctx.CreateEditor("");
  const edBoostModelId = ctx.CreateEditor("");
  const edBoostCtx = ctx.CreateEditor("");
  const edBoostOut = ctx.CreateEditor("");

  const edImportJson = ctx.CreateEditor("");

  const edSyncFilter = ctx.CreateEditor("");
  const edSyncCtx = ctx.CreateEditor("");
  const edSyncOut = ctx.CreateEditor("");

  // Main settings state
  let appState = {
    loading: false,
    loaded: false,
    attempt: 0,
    configPath: "~/.config/opencode/opencode.jsonc",
    configExists: false,
    desktopPath: null,
    desktopCandidates: [],
    providers: [],
    modelOverrides: [],
    error: null,
    busyAction: "",
  };

  // Provider Editor dialog state
  let editor = {
    isEdit: false,
    originalId: null,
    idEditedManually: false,
    tab: "connection",
    protocol: "openai-compatible",
    authMode: "key",
    showKey: false,
    hasExistingKey: false,
    existingKeyMask: "",
    discoveryFormat: "none",
    setAsDefault: false,
    models: [],
    editingModelId: null,
    editProtocol: "inherit",
    editEfforts: [],
    editUltraTarget: "xhigh",
    batchEfforts: ["low", "medium", "high", "xhigh"],
    batchUltraTarget: "xhigh",
    discovered: [],
    fetchBusy: false,
    fetchOk: null,
    fetchMsg: "",
    saving: false,
    error: "",
  };

  // Model Booster dialog state
  let booster = {
    loading: false,
    attempt: 0,
    error: "",
    notice: "",
    providerFilter: "__all__",
    models: [],
    selectedKey: null,
    overrideCtxInit: "",
    overrideOutInit: "",
    efforts: [],
    ultraTarget: "xhigh",
    saving: false,
  };

  // JSON Import dialog state
  let importer = {
    overwrite: true,
    busy: false,
    error: "",
  };

  // Gateway Model Sync & Diff dialog state
  let syncState = {
    loading: false,
    applying: false,
    attempt: 0,
    targetProviderId: null,
    activeProviderId: null,
    checkedAt: 0,
    reports: [],
    error: "",
    notice: "",
    selectedAdd: {},
    selectedRemove: {},
    selectedUpdate: {},
    defaultEfforts: ["low", "medium", "high", "xhigh"],
    defaultUltraTarget: "xhigh",
  };

  let syncingProvName = false;
  edProvName.Changed.Connect((text) => {
    if (syncingProvName) return;
    if (!editor.isEdit && !editor.idEditedManually) {
      const slug = slugifyId(text);
      if (slug && edProvId.Text() !== slug) {
        edProvId.SetText(slug);
      }
    }
    changed.Fire();
  });
  edProvId.FocusChanged.Connect((focused) => {
    if (focused && !editor.isEdit) editor.idEditedManually = true;
  });

  const dlgProviderEditors = [
    edProvName,
    edProvId,
    edBaseUrl,
    edCustomPkg,
    edApiKey,
    edEnvVar,
    edHeaders,
    edDiscoveryPath,
    edManualModel,
    edModelFilter,
    edDiscFilter,
    edBatchCtx,
    edBatchOut,
    edEditName,
    edEditModelId,
    edEditPkg,
    edEditCtx,
    edEditOut,
  ];
  const dlgBoosterEditors = [edBoostSearch, edBoostProvId, edBoostModelId, edBoostCtx, edBoostOut];
  const dlgSyncEditors = [edSyncFilter, edSyncCtx, edSyncOut];

  function editorsVersion(list) {
    return list.map((ed) => ed.Version()).join(":");
  }

  // Ensure every editor invalidates its memoized dialog immediately on typing
  // or paste instead of waiting for another control to call changed.Fire().
  [...dlgProviderEditors.slice(1), ...dlgBoosterEditors, edImportJson, ...dlgSyncEditors].forEach((ed) => {
    ed.Changed.Connect(() => {
      if (!syncingProvName) changed.Fire();
    });
  });

  // ---------------------------------------------------------------------------
  // Server RPC Helpers
  // ---------------------------------------------------------------------------

  async function rpcCall(method, input) {
    const res = await Server.RpcAsync("custom-provider", method, input || {});
    if (
      res &&
      res.ok &&
      res.json &&
      typeof res.json === "object" &&
      Object.prototype.hasOwnProperty.call(res.json, "output")
    ) {
      return {
        ok: res.ok,
        status: res.status,
        json: res.json.output,
        text: res.text,
        error: res.error,
      };
    }
    return res;
  }

  async function refreshState(silent) {
    const attempt = appState.attempt + 1;
    appState.attempt = attempt;
    if (!silent) {
      appState.loading = true;
      changed.Fire();
    }
    if (!Server.IsLive()) {
      appState.loading = false;
      appState.error = "OpenCode server is offline.";
      changed.Fire();
      return;
    }
    const res = await rpcCall("getState", {});
    if (appState.attempt !== attempt) return;
    appState.loading = false;
    appState.loaded = true;
    if (res.ok && res.json && typeof res.json === "object") {
      const d = res.json;
      appState.configPath = d.configPath || appState.configPath;
      appState.configExists = Boolean(d.configExists);
      appState.desktopPath = d.desktopPath || null;
      appState.desktopCandidates = Array.isArray(d.desktopCandidates) ? d.desktopCandidates : [];
      appState.providers = Array.isArray(d.providers) ? d.providers : [];
      appState.modelOverrides = Array.isArray(d.modelOverrides) ? d.modelOverrides : [];
      appState.error = d.lastError || null;
    } else {
      appState.error = formatRpcError(res, "Failed to load custom providers.");
    }
    changed.Fire();
  }

  // Auto-hydrate and react to server/model changes
  Server.Connected.Connect((up) => {
    if (up) {
      task.spawn(() => refreshState(true));
    }
  });
  Models.Changed.Connect(() => {
    if (appState.loaded) {
      task.spawn(() => refreshState(true));
    }
  });
  task.spawn(() => refreshState(false));

  // ---------------------------------------------------------------------------
  // Reusable UI Builders
  // ---------------------------------------------------------------------------

  function banner(tone, text, keyPrefix) {
    const bg =
      tone === "danger"
        ? "status-danger-bg"
        : tone === "success"
          ? "status-success-bg"
          : tone === "warning"
            ? "status-warning-bg"
            : "status-info-bg";
    const ink =
      tone === "danger"
        ? "status-danger-strong"
        : tone === "success"
          ? "status-success"
          : tone === "warning"
            ? "status-warning"
            : "status-info";
    return ui.frame(
      {
        key: keyPrefix,
        direction: "row",
        w: "full",
        px: 12,
        py: 8,
        gap: 8,
        align: "center",
        fill: bg,
        border: ink,
        borderWidth: 1,
        radius: 6,
      },
      [ui.text(text, { size: 12, color: ink, wrap: true, grow: 1, selectable: true })]
    );
  }

  function renderEffortPicker(view, keyPrefix, efforts, ultraTarget, autoLabel, onEfforts, onUltra) {
    const ordered = orderEffortLevels(efforts);
    const chips = ALL_EFFORT_OPTIONS.map((lvl) => {
      const active = ordered.indexOf(lvl) >= 0;
      return ui.button({
        key: `${keyPrefix}-eff-${lvl}`,
        text: lvl,
        size: "small",
        variant: active ? "primary" : "outline",
        onPress: view.Handler(() => {
          onEfforts(toggleEffortInList(ordered, lvl));
        }),
      });
    });

    const rows = [
      ui.row({ w: "full", gap: 6, align: "center", wrap: true }, [
        ui.button({
          key: `${keyPrefix}-eff-auto`,
          text: autoLabel || "Auto",
          size: "small",
          variant: ordered.length === 0 ? "contrast" : "ghost",
          onPress: view.Handler(() => onEfforts([])),
        }),
        ...chips,
      ]),
    ];

    if (ordered.indexOf("ultra") >= 0) {
      rows.push(
        ui.row({ w: "full", gap: 6, align: "center", wrap: true }, [
          ui.text("ultra maps to:", { size: 11, color: "text-weak" }),
          ...ULTRA_TARGET_OPTIONS.map((tgt) =>
            ui.button({
              key: `${keyPrefix}-ultra-${tgt}`,
              text: tgt,
              size: "small",
              variant: ultraTarget === tgt ? "primary" : "outline",
              onPress: view.Handler(() => onUltra(tgt)),
            })
          ),
        ])
      );
    }

    return ui.col({ w: "full", gap: 6 }, rows);
  }

  function renderLimitPresets(view, keyPrefix, presets, clearLabel, targetEditor, onPick) {
    return ui.row({ w: "full", gap: 4, align: "center", wrap: true }, [
      ...presets.map((p) =>
        ui.button({
          key: `${keyPrefix}-${p.label}`,
          text: p.label,
          size: "small",
          variant: "ghost",
          onPress: view.Handler(() => {
            targetEditor.SetText(p.val);
            if (onPick) onPick(p.val);
            changed.Fire();
          }),
        })
      ),
      ui.button({
        key: `${keyPrefix}-clear`,
        text: clearLabel || "Auto",
        size: "small",
        variant: "ghost-muted",
        onPress: view.Handler(() => {
          targetEditor.SetText("");
          if (onPick) onPick("");
          changed.Fire();
        }),
      }),
    ]);
  }

  // ---------------------------------------------------------------------------
  // Provider Editor Logic & Dialog
  // ---------------------------------------------------------------------------

  function syncEditingModelFromEditors() {
    if (!editor.editingModelId) return;
    const idx = editor.models.findIndex((m) => m.id === editor.editingModelId);
    if (idx < 0) return;
    const next = cloneModel(editor.models[idx]);
    next.name = edEditName.Text().trim() || next.id;
    const alias = edEditModelId.Text().trim();
    next.modelID = alias && alias !== next.id ? alias : null;
    next.protocol = editor.editProtocol || "inherit";
    next.pkg = next.protocol === "custom" ? edEditPkg.Text().trim() || null : null;
    next.contextLimit = parseTokenLimit(edEditCtx.Text());
    next.outputLimit = parseTokenLimit(edEditOut.Text());
    next.effortLevels = orderEffortLevels(editor.editEfforts);
    next.ultraTarget = next.effortLevels.indexOf("ultra") >= 0 ? editor.editUltraTarget : null;
    editor.models[idx] = next;
  }

  function loadModelIntoEditor(model) {
    if (!model) {
      editor.editingModelId = null;
      return;
    }
    editor.editingModelId = model.id;
    editor.editProtocol = model.protocol || "inherit";
    editor.editEfforts = orderEffortLevels(model.effortLevels || []);
    editor.editUltraTarget = model.ultraTarget || defaultUltraTargetForProtocol(editor.protocol);
    edEditName.SetText(model.name || model.id);
    edEditModelId.SetText(model.modelID || "");
    edEditPkg.SetText(model.pkg || "");
    edEditCtx.SetText(model.contextLimit ? String(model.contextLimit) : "");
    edEditOut.SetText(model.outputLimit ? String(model.outputLimit) : "");
  }

  function openProviderEditor(existing) {
    const isEdit = Boolean(existing);
    syncingProvName = true;
    try {
      editor = {
        isEdit,
        originalId: isEdit ? existing.id : null,
        idEditedManually: isEdit,
        tab: isEdit && existing.models && existing.models.length > 0 ? "models" : "connection",
        protocol: isEdit ? existing.protocol || "openai-compatible" : "openai-compatible",
        authMode: isEdit ? existing.authMode || "key" : "key",
        showKey: false,
        hasExistingKey: isEdit ? Boolean(existing.hasKey) : false,
        existingKeyMask: isEdit ? existing.apiKeyMask || "" : "",
        discoveryFormat: isEdit ? existing.discoveryFormat || "none" : "none",
        setAsDefault: false,
        models: isEdit && Array.isArray(existing.models) ? existing.models.map(cloneModel) : [],
        editingModelId: null,
        editProtocol: "inherit",
        editEfforts: [],
        editUltraTarget: defaultUltraTargetForProtocol(isEdit ? existing.protocol : "openai-compatible"),
        batchEfforts: ["low", "medium", "high", "xhigh"],
        batchUltraTarget: defaultUltraTargetForProtocol(isEdit ? existing.protocol : "openai-compatible"),
        discovered: [],
        fetchBusy: false,
        fetchOk: null,
        fetchMsg: "",
        saving: false,
        error: "",
      };
      edProvName.SetText(isEdit ? existing.name || existing.id : "");
      edProvId.SetText(isEdit ? existing.id : "");
      edBaseUrl.SetText(isEdit ? existing.baseURL || "" : "");
      edCustomPkg.SetText(isEdit && existing.protocol === "custom" ? existing.pkg || "" : "");
      edApiKey.SetText("");
      edEnvVar.SetText(isEdit ? existing.envVar || "" : "");
      edHeaders.SetText(isEdit ? existing.headersJson || "" : "");
      edDiscoveryPath.SetText(isEdit ? existing.discoveryPath || "" : "");
      edManualModel.SetText("");
      edModelFilter.SetText("");
      edDiscFilter.SetText("");
      edBatchCtx.SetText("");
      edBatchOut.SetText("");
      edEditName.SetText("");
      edEditModelId.SetText("");
      edEditPkg.SetText("");
      edEditCtx.SetText("");
      edEditOut.SetText("");
    } finally {
      syncingProvName = false;
    }
    changed.Fire();
    Dialog.Open("add-edit-provider");
  }

  function addManualModels() {
    const raw = edManualModel.Text().trim();
    if (!raw) return;
    const ctxLim = parseTokenLimit(edBatchCtx.Text());
    const outLim = parseTokenLimit(edBatchOut.Text());
    const effs = orderEffortLevels(editor.batchEfforts);
    const parts = raw.split(",");
    let added = 0;
    for (let i = 0; i < parts.length; i++) {
      const mid = parts[i].trim();
      if (!mid) continue;
      if (editor.models.some((m) => m.id === mid)) continue;
      editor.models.push({
        id: mid,
        name: mid,
        modelID: null,
        contextLimit: ctxLim,
        outputLimit: outLim,
        protocol: "inherit",
        pkg: null,
        effortLevels: effs.slice(),
        ultraTarget: effs.indexOf("ultra") >= 0 ? editor.batchUltraTarget : null,
      });
      added++;
    }
    edManualModel.SetText("");
    if (added > 0) {
      Toast.Success("Models Added", `Added ${added} model(s).`);
    }
    changed.Fire();
  }

  function applyBatchToAllModels(useEditFields) {
    if (editor.models.length === 0) return;
    if (useEditFields) syncEditingModelFromEditors();
    const ctxLim = parseTokenLimit(useEditFields ? edEditCtx.Text() : edBatchCtx.Text());
    const outLim = parseTokenLimit(useEditFields ? edEditOut.Text() : edBatchOut.Text());
    const effs = orderEffortLevels(useEditFields ? editor.editEfforts : editor.batchEfforts);
    const uTgt = useEditFields ? editor.editUltraTarget : editor.batchUltraTarget;
    for (let i = 0; i < editor.models.length; i++) {
      editor.models[i].contextLimit = ctxLim;
      editor.models[i].outputLimit = outLim;
      editor.models[i].effortLevels = effs.slice();
      editor.models[i].ultraTarget = effs.indexOf("ultra") >= 0 ? uTgt : null;
    }
    Toast.Success("Applied to All", `Updated ${editor.models.length} model(s).`);
    changed.Fire();
  }

  function toggleDiscoveredModel(dm) {
    const idx = editor.models.findIndex((m) => m.id === dm.id);
    if (idx >= 0) {
      if (editor.editingModelId === dm.id) editor.editingModelId = null;
      editor.models.splice(idx, 1);
    } else {
      const defCtx = parseTokenLimit(edBatchCtx.Text());
      const defOut = parseTokenLimit(edBatchOut.Text());
      const effs = orderEffortLevels(editor.batchEfforts);
      editor.models.push({
        id: dm.id,
        name: dm.name || dm.id,
        modelID: null,
        contextLimit: typeof dm.contextLimit === "number" ? dm.contextLimit : defCtx,
        outputLimit: typeof dm.outputLimit === "number" ? dm.outputLimit : defOut,
        protocol: "inherit",
        pkg: null,
        effortLevels: effs.slice(),
        ultraTarget: effs.indexOf("ultra") >= 0 ? editor.batchUltraTarget : null,
      });
    }
    changed.Fire();
  }

  function addAllDiscovered() {
    const defCtx = parseTokenLimit(edBatchCtx.Text());
    const defOut = parseTokenLimit(edBatchOut.Text());
    const effs = orderEffortLevels(editor.batchEfforts);
    let added = 0;
    for (let i = 0; i < editor.discovered.length; i++) {
      const dm = editor.discovered[i];
      if (editor.models.some((m) => m.id === dm.id)) continue;
      editor.models.push({
        id: dm.id,
        name: dm.name || dm.id,
        modelID: null,
        contextLimit: typeof dm.contextLimit === "number" ? dm.contextLimit : defCtx,
        outputLimit: typeof dm.outputLimit === "number" ? dm.outputLimit : defOut,
        protocol: "inherit",
        pkg: null,
        effortLevels: effs.slice(),
        ultraTarget: effs.indexOf("ultra") >= 0 ? editor.batchUltraTarget : null,
      });
      added++;
    }
    Toast.Success("Models Added", added > 0 ? `Added ${added} discovered model(s).` : "All discovered models are already added.");
    changed.Fire();
  }

  async function handleFetchModels() {
    const baseURL = edBaseUrl.Text().trim();
    if (!baseURL) {
      editor.fetchOk = false;
      editor.fetchMsg = "Enter a Base URL first (e.g. https://api.example.com/v1).";
      changed.Fire();
      return;
    }
    editor.fetchBusy = true;
    editor.fetchOk = null;
    editor.fetchMsg = "Probing /models endpoint...";
    changed.Fire();

    const res = await rpcCall("fetchModels", {
      existingId: editor.isEdit ? editor.originalId : null,
      baseURL,
      protocol: editor.protocol,
      authMode: editor.authMode,
      apiKeyInput: edApiKey.Text().trim(),
      envVar: edEnvVar.Text().trim(),
      headersJson: edHeaders.Text().trim(),
    });
    editor.fetchBusy = false;

    if (res.ok && res.json) {
      const d = res.json;
      if (d.ok) {
        editor.discovered = Array.isArray(d.models) ? d.models : [];
        editor.fetchOk = true;
        editor.fetchMsg = `Connected (${d.status}, ${d.latencyMs}ms) — found ${editor.discovered.length} model(s) at ${d.url}`;
        if (d.suggestedBaseURL && d.suggestedBaseURL !== baseURL.replace(/\/+$/, "")) {
          edBaseUrl.SetText(d.suggestedBaseURL);
        }
        editor.tab = "models";
      } else {
        editor.fetchOk = false;
        editor.fetchMsg = `Failed (${d.status || 0}): ${d.error || "Unknown error"}`;
      }
    } else {
      editor.fetchOk = false;
      editor.fetchMsg = formatRpcError(res, "Failed to probe models endpoint.");
    }
    changed.Fire();
  }

  async function handleSaveProvider() {
    syncEditingModelFromEditors();
    const id = slugifyId(edProvId.Text() || edProvName.Text());
    const baseURL = edBaseUrl.Text().trim();
    if (!id) {
      editor.error = "Provider ID must contain letters or numbers.";
      editor.tab = "connection";
      changed.Fire();
      return;
    }
    if (!/^https?:\/\//i.test(baseURL)) {
      editor.error = "Base URL must start with http:// or https://.";
      editor.tab = "connection";
      changed.Fire();
      return;
    }
    if (editor.authMode === "env" && !edEnvVar.Text().trim()) {
      editor.error = "Environment Variable Name is required in Env mode.";
      editor.tab = "connection";
      changed.Fire();
      return;
    }
    if (editor.protocol === "custom" && !edCustomPkg.Text().trim()) {
      editor.error = "Custom Provider Package is required for Custom protocol.";
      editor.tab = "connection";
      changed.Fire();
      return;
    }
    if (editor.models.length === 0 && editor.discoveryFormat === "none") {
      editor.error = "Add/Fetch at least one model, or enable Gateway Model Discovery on Connection tab.";
      editor.tab = "models";
      changed.Fire();
      return;
    }

    editor.saving = true;
    editor.error = "";
    changed.Fire();

    const payload = {
      originalId: editor.isEdit ? editor.originalId : null,
      id,
      name: edProvName.Text().trim() || id,
      protocol: editor.protocol,
      customPkg: edCustomPkg.Text().trim(),
      baseURL,
      authMode: editor.authMode,
      apiKeyInput: edApiKey.Text().trim(),
      keepExistingKey: editor.hasExistingKey,
      envVar: edEnvVar.Text().trim(),
      headersJson: edHeaders.Text().trim(),
      discoveryFormat: editor.discoveryFormat || "none",
      discoveryPath: edDiscoveryPath.Text().trim(),
      setAsDefaultModel: Boolean(editor.setAsDefault),
      models: editor.models.map((m) => ({
        id: m.id,
        name: m.name || m.id,
        modelID: m.modelID || null,
        contextLimit: typeof m.contextLimit === "number" ? m.contextLimit : null,
        outputLimit: typeof m.outputLimit === "number" ? m.outputLimit : null,
        protocol: m.protocol || "inherit",
        pkg: m.pkg || null,
        effortLevels: orderEffortLevels(m.effortLevels || []),
        ultraTarget: m.ultraTarget || null,
      })),
    };

    const res = await rpcCall("saveProvider", payload);
    editor.saving = false;
    if (res.ok && res.json && res.json.ok) {
      Toast.Success("Provider Saved", res.json.message || `Saved ${payload.name}`);
      Dialog.Close();
      await refreshState(true);
    } else {
      editor.error = formatRpcError(res, res.json?.message || "Failed to save provider.");
      changed.Fire();
    }
  }

  ctx.AddDialog({
    id: "add-edit-provider",
    title: "Custom Provider",
    size: "x-large",
    onDismiss: () => {
      editor.error = "";
    },
    render: (view) => {
      const ver = `${changed.Version()}:${editorsVersion(dlgProviderEditors)}`;
      return view.Memo("dlg-provider", ver, () => {
        const protoOptions = PROTOCOL_PRESETS.map((p) => ({ value: p.id, label: p.label }));
        const modelProtoOptions = [
          { value: "inherit", label: "Inherit Provider Default" },
          ...protoOptions,
        ];

        const connectionTab = ui.col({ w: "full", gap: 12 }, compact([
          ui.row({ w: "full", gap: 10 }, [
            ui.col({ grow: 1, minW: 0, gap: 4 }, [
              ui.text("Display Name", LABEL_STYLE),
              ui.field({
                key: "prov-name",
                editor: edProvName,
                placeholder: "e.g. JustWoker, Ollama, LiteLLM",
                w: "full",
              }),
            ]),
            ui.col({ grow: 1, minW: 0, gap: 4 }, [
              ui.text("Provider ID", LABEL_STYLE),
              ui.field({
                key: "prov-id",
                editor: edProvId,
                placeholder: "e.g. my-proxy",
                dir: "ltr",
                mono: true,
                w: "full",
              }),
            ]),
          ]),

          ui.col({ w: "full", gap: 4 }, [
            ui.text("API Compatibility", LABEL_STYLE),
            ui.select({
              key: "prov-proto",
              value: editor.protocol,
              options: protoOptions,
              w: "full",
              onChange: view.Handler((ev) => {
                editor.protocol = ev.value || "openai-compatible";
                editor.batchUltraTarget = defaultUltraTargetForProtocol(editor.protocol);
                changed.Fire();
              }),
            }),
          ]),

          editor.protocol === "custom"
            ? ui.col({ w: "full", gap: 4 }, [
                ui.text("Custom Provider Package", LABEL_STYLE),
                ui.field({
                  key: "prov-custom-pkg",
                  editor: edCustomPkg,
                  placeholder: "@opencode/ai/providers/openai-compatible",
                  dir: "ltr",
                  mono: true,
                  w: "full",
                }),
              ])
            : null,

          ui.col({ w: "full", gap: 4 }, [
            ui.text("Base URL", LABEL_STYLE),
            ui.row({ w: "full", gap: 8, align: "center" }, [
              ui.field({
                key: "prov-url",
                editor: edBaseUrl,
                placeholder: protocolPlaceholder(editor.protocol),
                dir: "ltr",
                mono: true,
                grow: 1,
                minW: 0,
              }),
              ui.button({
                key: "prov-fetch-conn",
                text: editor.fetchBusy ? "Fetching..." : "Test & Fetch Models",
                size: "normal",
                variant: "outline",
                loading: editor.fetchBusy,
                disabled: editor.fetchBusy,
                onPress: view.Handler(handleFetchModels),
              }),
            ]),
          ]),

          editor.fetchMsg
            ? banner(editor.fetchOk === false ? "danger" : editor.fetchOk === true ? "success" : "info", editor.fetchMsg, "conn-fetch-banner")
            : null,

          ui.frame(SUBCARD_STYLE, [
            ui.text("Gateway Model Discovery (OpenCode v2.6+)", TITLE_STYLE),
            ui.row({ w: "full", gap: 10 }, compact([
              ui.col({ grow: 1, minW: 0, gap: 4 }, [
                ui.text("Discovery Format", LABEL_STYLE),
                ui.select({
                  key: "prov-disc-fmt",
                  value: editor.discoveryFormat || "none",
                  options: DISCOVERY_OPTIONS,
                  w: "full",
                  onChange: view.Handler((ev) => {
                    editor.discoveryFormat = ev.value || "none";
                    changed.Fire();
                  }),
                }),
              ]),
              editor.discoveryFormat && editor.discoveryFormat !== "none"
                ? ui.col({ grow: 1, minW: 0, gap: 4 }, [
                    ui.text("Optional Path Override", LABEL_STYLE),
                    ui.field({
                      key: "prov-disc-path",
                      editor: edDiscoveryPath,
                      placeholder: "e.g. /v1/models (leave blank for default)",
                      dir: "ltr",
                      mono: true,
                      w: "full",
                    }),
                  ])
                : null,
            ])),
            ui.text("When enabled, OpenCode refreshes models automatically from the gateway every 10 minutes. Explicit models below take precedence.", HINT_STYLE),
          ]),

          ui.col({ w: "full", gap: 4 }, [
            ui.text("Authentication", LABEL_STYLE),
            ui.select({
              key: "prov-auth",
              value: editor.authMode,
              options: AUTH_OPTIONS,
              w: "full",
              onChange: view.Handler((ev) => {
                editor.authMode = ev.value || "key";
                changed.Fire();
              }),
            }),
          ]),

          editor.authMode === "key"
            ? ui.col({ w: "full", gap: 4 }, [
                ui.text(
                  editor.hasExistingKey
                    ? `API Key (leave blank to keep saved ${editor.existingKeyMask || "key"})`
                    : "API Key",
                  LABEL_STYLE
                ),
                ui.row({ w: "full", gap: 8, align: "center" }, [
                  ui.field({
                    key: "prov-apikey",
                    editor: edApiKey,
                    placeholder: editor.hasExistingKey ? "Keep existing saved key" : "sk-... or {env:MY_API_KEY}",
                    secure: !editor.showKey,
                    dir: "ltr",
                    mono: true,
                    grow: 1,
                    minW: 0,
                  }),
                  ui.button({
                    key: "prov-key-vis",
                    text: editor.showKey ? "Hide" : "Show",
                    size: "small",
                    variant: "outline",
                    onPress: view.Handler(() => {
                      editor.showKey = !editor.showKey;
                      changed.Fire();
                    }),
                  }),
                ]),
              ])
            : editor.authMode === "env"
              ? ui.col({ w: "full", gap: 4 }, [
                  ui.text("Environment Variable Name", LABEL_STYLE),
                  ui.field({
                    key: "prov-env",
                    editor: edEnvVar,
                    placeholder: "e.g. MY_PROVIDER_API_KEY",
                    dir: "ltr",
                    mono: true,
                    w: "full",
                  }),
                ])
              : ui.text("Requests will be sent without an Authorization header (ideal for local Ollama / LM Studio).", HINT_STYLE),

          ui.col({ w: "full", gap: 4 }, [
            ui.text("Custom Headers (optional JSON object)", LABEL_STYLE),
            ui.field({
              key: "prov-headers",
              editor: edHeaders,
              placeholder: '{\n  "X-Custom-Header": "value"\n}',
              multiline: true,
              mono: true,
              dir: "ltr",
              w: "full",
              minH: 64,
            }),
          ]),

          ui.checkbox({
            key: "prov-default",
            text: "Set first model as default OpenCode model",
            checked: editor.setAsDefault,
            onChange: view.Handler((ev) => {
              editor.setAsDefault = Boolean(ev.checked);
              changed.Fire();
            }),
          }),
        ]));

        // Models Tab
        const modelFilter = edModelFilter.Text().trim().toLowerCase();
        const filteredModels = modelFilter
          ? editor.models.filter(
              (m) =>
                m.id.toLowerCase().indexOf(modelFilter) >= 0 ||
                (m.name && m.name.toLowerCase().indexOf(modelFilter) >= 0)
            )
          : editor.models;

        const discFilter = edDiscFilter.Text().trim().toLowerCase();
        const filteredDisc = discFilter
          ? editor.discovered.filter((d) => d.id.toLowerCase().indexOf(discFilter) >= 0)
          : editor.discovered;

        const editingModel = editor.editingModelId
          ? editor.models.find((m) => m.id === editor.editingModelId) || null
          : null;

        const modelRows = filteredModels.map((m) => {
          const isSelected = editor.editingModelId === m.id;
          const badges = [];
          if (m.protocol && m.protocol !== "inherit") {
            badges.push(ui.badge({ text: protocolShortBadge(m.protocol), variant: "subtle" }));
          }
          if (m.contextLimit) {
            badges.push(ui.badge({ text: `ctx ${formatTokenCount(m.contextLimit)}`, variant: "neutral", mono: true }));
          }
          if (m.outputLimit) {
            badges.push(ui.badge({ text: `out ${formatTokenCount(m.outputLimit)}`, variant: "neutral", mono: true }));
          }
          if (m.effortLevels && m.effortLevels.length > 0) {
            badges.push(ui.badge({ text: formatEffortSummary(m.effortLevels), variant: "accent", mono: true }));
          }

          return ui.frame(
            {
              key: `mrow-${m.id}`,
              direction: "row",
              w: "full",
              px: 10,
              py: 8,
              gap: 8,
              align: "center",
              fill: isSelected ? "surface-selected" : "surface-1",
              border: isSelected ? "accent" : "border-weak",
              borderWidth: 1,
              radius: 6,
            },
            [
              ui.col({ grow: 1, minW: 0, gap: 3 }, compact([
                ui.row({ gap: 6, align: "center", wrap: true }, compact([
                  ui.text(m.id, { size: 12, weight: "semibold", color: "text-strong", mono: true, dir: "ltr" }),
                  m.name && m.name !== m.id
                    ? ui.text(m.name, { size: 11, color: "text-weak", truncate: true })
                    : null,
                ])),
                badges.length > 0 ? ui.row({ gap: 4, align: "center", wrap: true }, badges) : null,
              ])),
              ui.button({
                key: `mrow-edit-${m.id}`,
                text: isSelected ? "Editing" : "Edit",
                size: "small",
                variant: isSelected ? "primary" : "outline",
                onPress: view.Handler(() => {
                  if (isSelected) {
                    syncEditingModelFromEditors();
                    editor.editingModelId = null;
                  } else {
                    if (editor.editingModelId) syncEditingModelFromEditors();
                    loadModelIntoEditor(m);
                  }
                  changed.Fire();
                }),
              }),
              ui.button({
                key: `mrow-del-${m.id}`,
                text: "Remove",
                size: "small",
                variant: "ghost-muted",
                onPress: view.Handler(() => {
                  editor.models = editor.models.filter((x) => x.id !== m.id);
                  if (editor.editingModelId === m.id) editor.editingModelId = null;
                  changed.Fire();
                }),
              }),
            ]
          );
        });

        const modelInspector = editingModel
          ? ui.frame(SUBCARD_STYLE, compact([
              ui.row({ w: "full", align: "center", justify: "between" }, [
                ui.text(`Editing: ${editingModel.id}`, {
                  size: 13,
                  weight: "semibold",
                  color: "text-strong",
                  mono: true,
                  dir: "ltr",
                }),
                ui.button({
                  key: "edit-model-done",
                  text: "Done",
                  size: "small",
                  variant: "ghost",
                  onPress: view.Handler(() => {
                    syncEditingModelFromEditors();
                    editor.editingModelId = null;
                    changed.Fire();
                  }),
                }),
              ]),
              ui.row({ w: "full", gap: 10 }, [
                ui.col({ grow: 1, minW: 0, gap: 4 }, [
                  ui.text("Display Name", LABEL_STYLE),
                  ui.field({ key: "edit-m-name", editor: edEditName, placeholder: "Model display name", w: "full" }),
                ]),
                ui.col({ grow: 1, minW: 0, gap: 4 }, [
                  ui.text("Upstream modelID (optional alias)", LABEL_STYLE),
                  ui.field({
                    key: "edit-m-alias",
                    editor: edEditModelId,
                    placeholder: "Leave blank to use same ID",
                    dir: "ltr",
                    mono: true,
                    w: "full",
                  }),
                ]),
              ]),
              ui.col({ w: "full", gap: 4 }, [
                ui.text("Model API Compatibility", LABEL_STYLE),
                ui.select({
                  key: "edit-m-proto",
                  value: editor.editProtocol || "inherit",
                  options: modelProtoOptions,
                  w: "full",
                  onChange: view.Handler((ev) => {
                    editor.editProtocol = ev.value || "inherit";
                    changed.Fire();
                  }),
                }),
              ]),
              editor.editProtocol === "custom"
                ? ui.col({ w: "full", gap: 4 }, [
                    ui.text("Custom Model Package", LABEL_STYLE),
                    ui.field({
                      key: "edit-m-pkg",
                      editor: edEditPkg,
                      placeholder: "@opencode/ai/providers/anthropic",
                      dir: "ltr",
                      mono: true,
                      w: "full",
                    }),
                  ])
                : null,
              ui.row({ w: "full", gap: 10 }, [
                ui.col({ grow: 1, minW: 0, gap: 4 }, [
                  ui.text("Context Limit", LABEL_STYLE),
                  ui.field({
                    key: "edit-m-ctx",
                    editor: edEditCtx,
                    placeholder: "Auto (e.g. 200000 or 1M)",
                    dir: "ltr",
                    mono: true,
                    w: "full",
                  }),
                  renderLimitPresets(view, "emctx", CTX_PRESETS, "Auto", edEditCtx),
                ]),
                ui.col({ grow: 1, minW: 0, gap: 4 }, [
                  ui.text("Output Limit", LABEL_STYLE),
                  ui.field({
                    key: "edit-m-out",
                    editor: edEditOut,
                    placeholder: "Auto (e.g. 32000 or 64K)",
                    dir: "ltr",
                    mono: true,
                    w: "full",
                  }),
                  renderLimitPresets(view, "emout", OUT_PRESETS, "Auto", edEditOut),
                ]),
              ]),
              ui.col({ w: "full", gap: 4 }, [
                ui.text("Reasoning Effort Levels", LABEL_STYLE),
                renderEffortPicker(
                  view,
                  "edit-m",
                  editor.editEfforts,
                  editor.editUltraTarget,
                  "Auto Default",
                  (next) => {
                    editor.editEfforts = next;
                    changed.Fire();
                  },
                  (tgt) => {
                    editor.editUltraTarget = tgt;
                    changed.Fire();
                  }
                ),
              ]),
              ui.row({ w: "full", gap: 8, wrap: true }, [
                ui.button({
                  key: "edit-m-apply",
                  text: "Apply to This Model",
                  size: "small",
                  variant: "primary",
                  onPress: view.Handler(() => {
                    syncEditingModelFromEditors();
                    Toast.Success("Model Updated", `Updated ${editingModel.id}`);
                    changed.Fire();
                  }),
                }),
                ui.button({
                  key: "edit-m-apply-all",
                  text: "Apply Limits & Efforts to All Models",
                  size: "small",
                  variant: "outline",
                  onPress: view.Handler(() => applyBatchToAllModels(true)),
                }),
              ]),
            ]))
          : null;

        const modelsTab = ui.col({ w: "full", gap: 12 }, compact([
          ui.row({ w: "full", gap: 8, align: "center", wrap: true }, [
            ui.field({
              key: "manual-model-id",
              editor: edManualModel,
              placeholder: "Add model ID(s), comma-separated (e.g. gpt-6.1-sol, claude-sonnet-5.5)",
              dir: "ltr",
              mono: true,
              grow: 1,
              minW: 220,
            }),
            ui.button({
              key: "btn-add-manual",
              text: "Add",
              size: "normal",
              variant: "outline",
              onPress: view.Handler(addManualModels),
            }),
            ui.button({
              key: "btn-fetch-models-tab",
              text: editor.fetchBusy ? "Fetching..." : "Test & Fetch Models",
              size: "normal",
              variant: "primary",
              loading: editor.fetchBusy,
              disabled: editor.fetchBusy,
              onPress: view.Handler(handleFetchModels),
            }),
          ]),

          editor.fetchMsg
            ? banner(editor.fetchOk === false ? "danger" : editor.fetchOk === true ? "success" : "info", editor.fetchMsg, "models-fetch-banner")
            : null,

          ui.frame(SUBCARD_STYLE, [
            ui.text("Default / Batch Limits & Reasoning Efforts", TITLE_STYLE),
            ui.row({ w: "full", gap: 10 }, [
              ui.col({ grow: 1, minW: 0, gap: 4 }, [
                ui.text("Context Limit", LABEL_STYLE),
                ui.field({
                  key: "batch-ctx",
                  editor: edBatchCtx,
                  placeholder: "Auto (or 200K / 1M)",
                  dir: "ltr",
                  mono: true,
                  w: "full",
                }),
                renderLimitPresets(view, "bctx", CTX_PRESETS, "Auto", edBatchCtx),
              ]),
              ui.col({ grow: 1, minW: 0, gap: 4 }, [
                ui.text("Output Limit", LABEL_STYLE),
                ui.field({
                  key: "batch-out",
                  editor: edBatchOut,
                  placeholder: "Auto (or 32K / 64K)",
                  dir: "ltr",
                  mono: true,
                  w: "full",
                }),
                renderLimitPresets(view, "bout", OUT_PRESETS, "Auto", edBatchOut),
              ]),
            ]),
            renderEffortPicker(
              view,
              "batch",
              editor.batchEfforts,
              editor.batchUltraTarget,
              "Auto",
              (next) => {
                editor.batchEfforts = next;
                changed.Fire();
              },
              (tgt) => {
                editor.batchUltraTarget = tgt;
                changed.Fire();
              }
            ),
            ui.row({ w: "full", gap: 8, align: "center" }, [
              ui.button({
                key: "btn-apply-batch-all",
                text: `Apply Limits & Efforts to All Models (${editor.models.length})`,
                size: "small",
                variant: "outline",
                disabled: editor.models.length === 0,
                onPress: view.Handler(() => applyBatchToAllModels(false)),
              }),
            ]),
          ]),

          editor.discovered.length > 0
            ? ui.frame(SUBCARD_STYLE, compact([
                ui.row({ w: "full", gap: 8, align: "center", justify: "between" }, [
                  ui.text(`Discovered Models (${editor.discovered.length})`, TITLE_STYLE),
                  ui.button({
                    key: "btn-add-all-disc",
                    text: "Add All Discovered",
                    size: "small",
                    variant: "outline",
                    onPress: view.Handler(addAllDiscovered),
                  }),
                ]),
                ui.field({
                  key: "disc-filter",
                  editor: edDiscFilter,
                  placeholder: "Filter discovered models...",
                  clearable: edDiscFilter.Text().length > 0,
                  w: "full",
                }),
                ui.row({ w: "full", gap: 6, wrap: true }, [
                  ...filteredDisc.slice(0, 60).map((dm) => {
                    const added = editor.models.some((m) => m.id === dm.id);
                    const limTag = dm.contextLimit ? ` (${formatTokenCount(dm.contextLimit)})` : "";
                    return ui.button({
                      key: `disc-${dm.id}`,
                      text: `${added ? "✓ " : "+ "}${dm.id}${limTag}`,
                      size: "small",
                      variant: added ? "primary" : "outline",
                      onPress: view.Handler(() => toggleDiscoveredModel(dm)),
                    });
                  }),
                ]),
                filteredDisc.length > 60
                  ? ui.text(`Showing first 60 of ${filteredDisc.length} discovered models. Use filter or "Add All Discovered".`, HINT_STYLE)
                  : null,
              ]))
            : null,

          modelInspector,

          ui.col({ w: "full", gap: 8 }, [
            ui.row({ w: "full", gap: 8, align: "center", justify: "between" }, [
              ui.text(`Configured Models (${editor.models.length})`, TITLE_STYLE),
              ui.field({
                key: "model-filter",
                editor: edModelFilter,
                placeholder: "Filter models...",
                clearable: edModelFilter.Text().length > 0,
                w: 220,
              }),
            ]),
            filteredModels.length === 0
              ? ui.frame(SUBCARD_STYLE, [
                  ui.text(
                    editor.models.length === 0
                      ? "No models added yet. Click \"Test & Fetch Models\" or add model IDs above."
                      : "No models match the current filter.",
                    HINT_STYLE
                  ),
                ])
              : ui.col({ w: "full", gap: 6 }, modelRows),
          ]),
        ]));

        return ui.col({ w: "full", h: "full", gap: 0, fill: "bg-base" }, [
          ui.dialogHeader({
            title: editor.isEdit ? `Edit Provider: ${editor.originalId}` : "Add Custom Provider",
            description: "Writes canonical OpenCode v2.6+ config to opencode.jsonc",
            wrapTitle: false,
          }),
          ui.col({ w: "full", px: 16, pb: 8, gap: 8 }, compact([
            ui.tabs({
              key: "prov-tabs",
              value: editor.tab,
              variant: "underline",
              items: [
                { id: "connection", label: "1. Connection" },
                { id: "models", label: "2. Models", badge: String(editor.models.length) },
              ],
              onChange: view.Handler((ev) => {
                if (editor.editingModelId) syncEditingModelFromEditors();
                editor.tab = ev.value || "connection";
                changed.Fire();
              }),
            }),
            editor.error ? banner("danger", editor.error, "prov-error-banner") : null,
          ])),
          ui.col({ w: "full", grow: 1, minH: 0, shrink: true, scrollY: true, px: 16, py: 8, gap: 12 }, [
            editor.tab === "connection" ? connectionTab : modelsTab,
          ]),
          ui.frame(
            {
              direction: "row",
              w: "full",
              px: 16,
              py: 12,
              gap: 8,
              align: "center",
              justify: "end",
              fill: "surface-1",
              border: "border-weak",
              borderSides: [1, 0, 0, 0],
            },
            [
              ui.button({
                key: "prov-cancel",
                text: "Cancel",
                variant: "outline",
                disabled: editor.saving,
                onPress: view.Handler(() => Dialog.Close()),
              }),
              ui.button({
                key: "prov-save",
                text: editor.saving ? "Saving..." : editor.isEdit ? "Save Changes" : "Add Provider",
                variant: "primary",
                loading: editor.saving,
                disabled: editor.saving,
                onPress: view.Handler(handleSaveProvider),
              }),
            ]
          ),
        ]);
      });
    },
  });

  // ---------------------------------------------------------------------------
  // Model Booster Dialog (Any Built-in or Connected Model)
  // ---------------------------------------------------------------------------

  function loadBoosterTarget(m) {
    if (!m) return;
    booster.selectedKey = `${m.providerID}/${m.id}`;
    const ctxVal = m.overrideContextLimit || m.contextLimit || "";
    const outVal = m.overrideOutputLimit || m.outputLimit || "";
    edBoostCtx.SetText(ctxVal ? String(ctxVal) : "");
    edBoostOut.SetText(outVal ? String(outVal) : "");
    booster.efforts = orderEffortLevels(
      m.overrideEffortLevels && m.overrideEffortLevels.length > 0 ? m.overrideEffortLevels : m.effortLevels || []
    );
    booster.ultraTarget = m.overrideUltraTarget || defaultUltraTargetForProtocol(m.protocol);
  }

  async function loadBoosterCatalog(preferKey) {
    const attempt = booster.attempt + 1;
    booster.attempt = attempt;
    booster.loading = true;
    booster.error = "";
    changed.Fire();

    const res = await rpcCall("listCatalogModels", {});
    if (booster.attempt !== attempt) return;
    booster.loading = false;

    if (res.ok && res.json) {
      booster.models = Array.isArray(res.json.models) ? res.json.models : [];
      if (res.json.error) booster.error = res.json.error;
      const targetKey = preferKey || booster.selectedKey;
      if (targetKey) {
        const found = booster.models.find((m) => `${m.providerID}/${m.id}` === targetKey);
        if (found) loadBoosterTarget(found);
      }
      if (!booster.selectedKey && booster.models.length > 0) {
        loadBoosterTarget(booster.models[0]);
      }
    } else {
      booster.error = formatRpcError(res, "Failed to load model catalog.");
    }
    changed.Fire();
  }

  function openModelBooster(initialTarget) {
    booster.error = "";
    booster.notice = "";
    booster.selectedKey = initialTarget ? `${initialTarget.providerID}/${initialTarget.modelID}` : null;
    booster.providerFilter = initialTarget ? initialTarget.providerID : "__all__";
    edBoostSearch.SetText("");
    edBoostProvId.SetText(initialTarget ? initialTarget.providerID : "");
    edBoostModelId.SetText(initialTarget ? initialTarget.modelID : "");
    edBoostCtx.SetText(initialTarget && initialTarget.contextLimit ? String(initialTarget.contextLimit) : "");
    edBoostOut.SetText(initialTarget && initialTarget.outputLimit ? String(initialTarget.outputLimit) : "");
    booster.efforts = initialTarget ? orderEffortLevels(initialTarget.effortLevels || []) : [];
    booster.ultraTarget = initialTarget && initialTarget.ultraTarget ? initialTarget.ultraTarget : "xhigh";
    Dialog.Open("model-booster");
    task.spawn(() => loadBoosterCatalog(booster.selectedKey));
  }

  function getSelectedBoosterModel() {
    if (!booster.selectedKey) return null;
    return booster.models.find((m) => `${m.providerID}/${m.id}` === booster.selectedKey) || null;
  }

  async function handleSaveBoostOverride() {
    const sel = getSelectedBoosterModel();
    const pid = sel ? sel.providerID : edBoostProvId.Text().trim();
    const mid = sel ? sel.id : edBoostModelId.Text().trim();
    const proto = sel ? sel.protocol || "openai-compatible" : "openai-compatible";
    if (!pid || !mid) {
      booster.error = "Select a model or enter Provider ID and Model ID.";
      changed.Fire();
      return;
    }
    booster.saving = true;
    booster.error = "";
    changed.Fire();

    const res = await rpcCall("saveModelOverride", {
      providerID: pid,
      modelID: mid,
      protocol: proto,
      contextLimit: parseTokenLimit(edBoostCtx.Text()),
      outputLimit: parseTokenLimit(edBoostOut.Text()),
      effortLevels: orderEffortLevels(booster.efforts),
      ultraTarget: booster.efforts.indexOf("ultra") >= 0 ? booster.ultraTarget : null,
    });
    booster.saving = false;
    if (res.ok && res.json && res.json.ok) {
      booster.notice = res.json.message || `Saved override for ${pid}/${mid}.`;
      Toast.Success("Model Boost Saved", booster.notice);
      await loadBoosterCatalog(`${pid}/${mid}`);
      await refreshState(true);
    } else {
      booster.error = formatRpcError(res, res.json?.message || "Failed to save override.");
    }
    changed.Fire();
  }

  async function handleResetBoostSingle() {
    const sel = getSelectedBoosterModel();
    if (!sel) return;
    booster.saving = true;
    changed.Fire();
    const res = await rpcCall("resetModelOverride", {
      providerID: sel.providerID,
      modelID: sel.id,
    });
    booster.saving = false;
    if (res.ok && res.json && res.json.ok) {
      Toast.Success("Reset Complete", res.json.message);
      await loadBoosterCatalog(`${sel.providerID}/${sel.id}`);
      await refreshState(true);
    } else {
      booster.error = formatRpcError(res, res.json?.message || "Reset failed.");
    }
    changed.Fire();
  }

  async function handleBatchBoostVisible(levels) {
    if (booster.providerFilter === "__all__") {
      booster.error = "Choose a specific provider in Provider Filter first to batch-boost.";
      changed.Fire();
      return;
    }
    const q = edBoostSearch.Text().trim().toLowerCase();
    const visible = booster.models.filter((m) => {
      if (m.providerID !== booster.providerFilter) return false;
      if (!q) return true;
      return m.id.toLowerCase().indexOf(q) >= 0 || m.name.toLowerCase().indexOf(q) >= 0;
    });
    if (visible.length === 0) return;

    const ok = await Dialog.ConfirmAsync({
      title: `Boost ${visible.length} model(s)?`,
      body: `Apply effort levels [${levels.join(", ")}] to all ${visible.length} visible models in "${booster.providerFilter}"?`,
      confirmLabel: "Apply Boost",
      cancelLabel: "Cancel",
    });
    if (!ok) return;

    booster.saving = true;
    changed.Fire();
    const res = await rpcCall("batchBoostModels", {
      providerID: booster.providerFilter,
      models: visible.map((m) => ({ modelID: m.id, protocol: m.protocol || "openai-compatible" })),
      effortLevels: levels,
      ultraTarget: levels.indexOf("ultra") >= 0 ? booster.ultraTarget : null,
      contextLimit: parseTokenLimit(edBoostCtx.Text()),
      outputLimit: parseTokenLimit(edBoostOut.Text()),
    });
    booster.saving = false;
    if (res.ok && res.json && res.json.ok) {
      booster.notice = res.json.message;
      Toast.Success("Batch Boost Complete", booster.notice);
      await loadBoosterCatalog(booster.selectedKey);
      await refreshState(true);
    } else {
      booster.error = formatRpcError(res, res.json?.message || "Batch boost failed.");
    }
    changed.Fire();
  }

  ctx.AddDialog({
    id: "model-booster",
    title: "Boost Any OpenCode Model",
    size: "x-large",
    render: (view) => {
      const ver = `${changed.Version()}:${editorsVersion(dlgBoosterEditors)}`;
      return view.Memo("dlg-booster", ver, () => {
        const provMap = {};
        for (let i = 0; i < booster.models.length; i++) {
          const m = booster.models[i];
          if (!provMap[m.providerID]) provMap[m.providerID] = m.providerName || m.providerID;
        }
        const provIds = Object.keys(provMap).sort();
        const provOptions = [
          { value: "__all__", label: `All Providers (${provIds.length})` },
          ...provIds.map((pid) => ({
            value: pid,
            label: provMap[pid] === pid ? pid : `${provMap[pid]} (${pid})`,
          })),
        ];

        const q = edBoostSearch.Text().trim().toLowerCase();
        const visible = booster.models.filter((m) => {
          if (booster.providerFilter !== "__all__" && m.providerID !== booster.providerFilter) return false;
          if (!q) return true;
          return (
            m.id.toLowerCase().indexOf(q) >= 0 ||
            (m.name && m.name.toLowerCase().indexOf(q) >= 0) ||
            m.providerID.toLowerCase().indexOf(q) >= 0
          );
        });

        const selected = getSelectedBoosterModel();

        return ui.col({ w: "full", h: "full", gap: 0, fill: "bg-base" }, [
          ui.dialogHeader({
            title: "Boost Any OpenCode Model",
            description: "Unlock xhigh / max / ultra reasoning efforts and override context/output limits on built-in or custom models.",
            wrapTitle: false,
          }),
          ui.col({ w: "full", px: 16, pb: 8, gap: 8 }, compact([
            ui.row({ w: "full", gap: 8, align: "center", wrap: true }, [
              ui.field({
                key: "boost-search",
                editor: edBoostSearch,
                placeholder: "Search model (e.g. gpt, claude, gemini)...",
                clearable: edBoostSearch.Text().length > 0,
                grow: 1,
                minW: 200,
              }),
              ui.select({
                key: "boost-prov-filter",
                value: booster.providerFilter,
                options: provOptions,
                w: 240,
                onChange: view.Handler((ev) => {
                  booster.providerFilter = ev.value || "__all__";
                  changed.Fire();
                }),
              }),
              ui.button({
                key: "boost-reload",
                text: "Refresh",
                size: "normal",
                variant: "outline",
                loading: booster.loading,
                onPress: view.Handler(() => loadBoosterCatalog(booster.selectedKey)),
              }),
            ]),
            booster.providerFilter !== "__all__"
              ? ui.row({ w: "full", gap: 6, align: "center", wrap: true }, [
                  ui.text(`Quick batch boost (${visible.length} shown):`, HINT_STYLE),
                  ui.button({
                    key: "bb-xhigh",
                    text: "low..xhigh",
                    size: "small",
                    variant: "outline",
                    onPress: view.Handler(() => handleBatchBoostVisible(["low", "medium", "high", "xhigh"])),
                  }),
                  ui.button({
                    key: "bb-max",
                    text: "low..max",
                    size: "small",
                    variant: "outline",
                    onPress: view.Handler(() => handleBatchBoostVisible(["low", "medium", "high", "xhigh", "max"])),
                  }),
                  ui.button({
                    key: "bb-ultra",
                    text: "low..ultra",
                    size: "small",
                    variant: "primary",
                    onPress: view.Handler(() => handleBatchBoostVisible(["low", "medium", "high", "xhigh", "max", "ultra"])),
                  }),
                ])
              : null,
            booster.error ? banner("danger", booster.error, "boost-err") : null,
            booster.notice ? banner("success", booster.notice, "boost-ok") : null,
          ])),

          ui.row({ w: "full", grow: 1, minH: 0, shrink: true, px: 16, pb: 12, gap: 12 }, [
            ui.col({ grow: 1, minW: 260, h: "full", minH: 0, scrollY: true, gap: 6 }, [
              booster.loading && visible.length === 0
                ? ui.row({ gap: 8, align: "center", pad: 12 }, [ui.loader({ size: 14 }), ui.text("Loading model catalog...", HINT_STYLE)])
                : visible.length === 0
                  ? ui.frame(SUBCARD_STYLE, [ui.text("No matching models found. You can enter a Provider ID & Model ID manually on the right.", HINT_STYLE)])
                  : ui.col(
                      { w: "full", gap: 4 },
                      visible.slice(0, 120).map((m) => {
                        const key = `${m.providerID}/${m.id}`;
                        const active = booster.selectedKey === key;
                        return ui.frame(
                          {
                            key: `bm-${key}`,
                            direction: "col",
                            w: "full",
                            px: 10,
                            py: 7,
                            gap: 2,
                            fill: active ? "surface-selected" : "surface-1",
                            border: active ? "accent" : "border-weak",
                            borderWidth: 1,
                            radius: 6,
                            onPress: view.Handler(() => {
                              loadBoosterTarget(m);
                              changed.Fire();
                            }),
                          },
                          [
                            ui.row({ w: "full", align: "center", gap: 6, justify: "between" }, compact([
                              ui.text(m.id, { size: 12, weight: "medium", color: "text-strong", mono: true, truncate: true, dir: "ltr", grow: 1 }),
                              m.hasOverride ? ui.badge({ text: "boosted", variant: "accent" }) : null,
                            ])),
                            ui.row({ gap: 6, align: "center", wrap: true }, compact([
                              ui.text(m.providerID, { size: 11, color: "text-weaker", mono: true }),
                              m.contextLimit ? ui.text(`ctx ${formatTokenCount(m.contextLimit)}`, { size: 11, color: "text-weak", mono: true }) : null,
                              m.effortLevels && m.effortLevels.length > 0
                                ? ui.text(`[${formatEffortSummary(m.effortLevels)}]`, { size: 11, color: "text-interactive", mono: true })
                                : null,
                            ])),
                          ]
                        );
                      })
                    ),
            ]),

            ui.frame(
              {
                direction: "col",
                w: 360,
                h: "full",
                minH: 0,
                pad: 14,
                gap: 10,
                fill: "surface-1",
                border: "border-weak",
                borderWidth: 1,
                radius: 8,
                scrollY: true,
              },
              [
                selected
                  ? ui.col({ w: "full", gap: 2 }, [
                      ui.text(selected.name || selected.id, TITLE_STYLE),
                      ui.text(`${selected.providerID}/${selected.id}`, { size: 11, color: "text-weak", mono: true, dir: "ltr" }),
                    ])
                  : ui.col({ w: "full", gap: 6 }, [
                      ui.text("Manual Target", TITLE_STYLE),
                      ui.field({ key: "bm-pid", editor: edBoostProvId, placeholder: "Provider ID (e.g. anthropic)", dir: "ltr", mono: true, w: "full" }),
                      ui.field({ key: "bm-mid", editor: edBoostModelId, placeholder: "Model ID (e.g. claude-sonnet-5.5)", dir: "ltr", mono: true, w: "full" }),
                    ]),

                ui.divider(),

                ui.col({ w: "full", gap: 4 }, [
                  ui.text("Context Limit Override", LABEL_STYLE),
                  ui.field({ key: "bm-ctx", editor: edBoostCtx, placeholder: "Keep OpenCode default", dir: "ltr", mono: true, w: "full" }),
                  renderLimitPresets(view, "bmctx", CTX_PRESETS.slice(1), "Default", edBoostCtx),
                ]),
                ui.col({ w: "full", gap: 4 }, [
                  ui.text("Output Limit Override", LABEL_STYLE),
                  ui.field({ key: "bm-out", editor: edBoostOut, placeholder: "Keep OpenCode default", dir: "ltr", mono: true, w: "full" }),
                  renderLimitPresets(view, "bmout", OUT_PRESETS.slice(1), "Default", edBoostOut),
                ]),
                ui.col({ w: "full", gap: 4 }, [
                  ui.text("Reasoning Effort Levels", LABEL_STYLE),
                  renderEffortPicker(
                    view,
                    "boost",
                    booster.efforts,
                    booster.ultraTarget,
                    "Keep Default",
                    (next) => {
                      booster.efforts = next;
                      changed.Fire();
                    },
                    (tgt) => {
                      booster.ultraTarget = tgt;
                      changed.Fire();
                    }
                  ),
                ]),
                ui.spacer({ grow: 1 }),
                ui.row({ w: "full", gap: 8, wrap: true }, compact([
                  ui.button({
                    key: "bm-save",
                    text: booster.saving ? "Saving..." : "Save Override",
                    variant: "primary",
                    loading: booster.saving,
                    disabled: booster.saving,
                    onPress: view.Handler(handleSaveBoostOverride),
                  }),
                  selected && selected.hasOverride
                    ? ui.button({
                        key: "bm-reset",
                        text: "Reset",
                        variant: "outline",
                        disabled: booster.saving,
                        onPress: view.Handler(handleResetBoostSingle),
                      })
                    : null,
                ])),
              ]
            ),
          ]),
        ]);
      });
    },
  });

  // ---------------------------------------------------------------------------
  // Import JSON / JSONC Dialog
  // ---------------------------------------------------------------------------

  ctx.AddDialog({
    id: "import-json",
    title: "Import Provider Config (JSON / JSONC)",
    size: "large",
    onDismiss: () => {
      importer.error = "";
    },
    render: (view) => {
      return view.Memo("dlg-import", `${changed.Version()}:${edImportJson.Version()}:${importer.overwrite}:${importer.busy}:${importer.error}`, () =>
        ui.col({ w: "full", h: "full", gap: 0, fill: "bg-base" }, [
          ui.dialogHeader({
            title: "Import Provider Config (JSON / JSONC)",
            description: 'Supports V2 ("providers"), legacy V1 ("provider"), or a direct map of provider objects.',
            wrapTitle: false,
          }),
          ui.col({ w: "full", grow: 1, minH: 0, shrink: true, px: 16, py: 8, gap: 10 }, compact([
            ui.field({
              key: "imp-json",
              editor: edImportJson,
              placeholder: '{\n  "providers": {\n    "my-proxy": {\n      "name": "My Proxy",\n      "package": "@opencode/ai/providers/openai-compatible",\n      "settings": { "baseURL": "https://api.example.com/v1" },\n      "models": { "gpt-6.1-sol": { "name": "GPT-6.1 Sol" } }\n    }\n  }\n}',
              multiline: true,
              mono: true,
              lineNumbers: true,
              dir: "ltr",
              w: "full",
              grow: 1,
              minH: 260,
            }),
            ui.checkbox({
              key: "imp-overwrite",
              text: "Overwrite existing providers with same ID",
              checked: importer.overwrite,
              onChange: view.Handler((ev) => {
                importer.overwrite = Boolean(ev.checked);
                changed.Fire();
              }),
            }),
            importer.error ? banner("danger", importer.error, "imp-err") : null,
          ])),
          ui.frame(
            {
              direction: "row",
              w: "full",
              px: 16,
              py: 12,
              gap: 8,
              justify: "end",
              fill: "surface-1",
              border: "border-weak",
              borderSides: [1, 0, 0, 0],
            },
            [
              ui.button({
                key: "imp-cancel",
                text: "Cancel",
                variant: "outline",
                disabled: importer.busy,
                onPress: view.Handler(() => Dialog.Close()),
              }),
              ui.button({
                key: "imp-submit",
                text: importer.busy ? "Importing..." : "Import Providers",
                variant: "primary",
                loading: importer.busy,
                disabled: importer.busy,
                onPress: view.Handler(async () => {
                  importer.busy = true;
                  importer.error = "";
                  changed.Fire();
                  const res = await rpcCall("importJson", {
                    text: edImportJson.Text(),
                    overwrite: importer.overwrite,
                  });
                  importer.busy = false;
                  if (res.ok && res.json && res.json.ok) {
                    Toast.Success("Import Complete", res.json.message);
                    edImportJson.SetText("");
                    Dialog.Close();
                    await refreshState(true);
                  } else {
                    importer.error = formatRpcError(res, res.json?.message || "Import failed.");
                    changed.Fire();
                  }
                }),
              }),
            ]
          ),
        ])
      );
    },
  });

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

  async function handleDeleteProvider(provider) {
    const confirmed = await Dialog.ConfirmAsync({
      title: `Remove "${provider.name}"?`,
      body: `This deletes "${provider.id}" and its ${provider.models.length} configured model(s) from opencode.jsonc.`,
      confirmLabel: "Delete",
      cancelLabel: "Cancel",
      destructive: true,
    });
    if (!confirmed) return;

    const res = await rpcCall("deleteProvider", { id: provider.id });
    if (res.ok && res.json && res.json.ok) {
      Toast.Success("Provider Removed", res.json.message);
      await refreshState(true);
    } else {
      await Dialog.AlertAsync({
        title: "Delete Failed",
        body: formatRpcError(res, res.json?.message || "Failed to delete provider."),
      });
    }
  }

  async function handleImportDesktop() {
    const res = await rpcCall("importDesktop", { onlyMissing: true });
    if (res.ok && res.json && res.json.ok) {
      Toast.Success("Imported Desktop Config", res.json.message);
      await refreshState(true);
    } else {
      await Dialog.AlertAsync({
        title: "Import Failed",
        body: formatRpcError(res, res.json?.message || "Failed to import Desktop config."),
      });
    }
  }

  async function handleResetOverride(ovr) {
    const res = await rpcCall("resetModelOverride", {
      providerID: ovr.providerID,
      modelID: ovr.modelID,
    });
    if (res.ok && res.json && res.json.ok) {
      Toast.Success("Override Removed", res.json.message);
      await refreshState(true);
    } else {
      await Dialog.AlertAsync({
        title: "Reset Failed",
        body: formatRpcError(res, res.json?.message || "Failed to reset model override."),
      });
    }
  }

  async function handleReloadCatalog() {
    appState.busyAction = "reload";
    changed.Fire();
    const res = await rpcCall("reloadServer", {});
    if (!res.ok) {
      // Fallback to native OpenCode location reload endpoint
      await Server.RequestAsync("POST", "/api/location/reload");
    }
    appState.busyAction = "";
    Toast.Success("Catalog Reloaded", "OpenCode refreshed providers and models.");
    await refreshState(true);
  }

  // ---------------------------------------------------------------------------
  // Gateway Model Diff & Sync Dialog
  // ---------------------------------------------------------------------------

  function initSyncSelectionsForReports(reports) {
    const addMap = {};
    const remMap = {};
    const updMap = {};
    for (let i = 0; i < reports.length; i++) {
      const rep = reports[i];
      const pid = rep.providerId;
      addMap[pid] = {};
      remMap[pid] = {};
      updMap[pid] = {};
      // Pre-check newly added models for fast sync; keep removals & limit overwrites opt-in
      for (let j = 0; j < (rep.added || []).length; j++) {
        addMap[pid][rep.added[j].id] = true;
      }
    }
    syncState.selectedAdd = addMap;
    syncState.selectedRemove = remMap;
    syncState.selectedUpdate = updMap;
  }

  function getActiveSyncReport() {
    if (!syncState.reports || syncState.reports.length === 0) return null;
    const found = syncState.reports.find((r) => r.providerId === syncState.activeProviderId);
    return found || syncState.reports[0];
  }

  function getSyncCountsForProvider(rep) {
    if (!rep) return { add: 0, remove: 0, update: 0 };
    const pid = rep.providerId;
    const am = syncState.selectedAdd[pid] || {};
    const rm = syncState.selectedRemove[pid] || {};
    const um = syncState.selectedUpdate[pid] || {};
    let add = 0;
    let remove = 0;
    let update = 0;
    for (let i = 0; i < (rep.added || []).length; i++) if (am[rep.added[i].id]) add++;
    for (let i = 0; i < (rep.removed || []).length; i++) if (rm[rep.removed[i].id]) remove++;
    for (let i = 0; i < (rep.changedLimits || []).length; i++) if (um[rep.changedLimits[i].id]) update++;
    return { add, remove, update };
  }

  async function runSyncScan(providerId) {
    const attempt = syncState.attempt + 1;
    syncState.attempt = attempt;
    syncState.loading = true;
    syncState.error = "";
    syncState.notice = "";
    syncState.targetProviderId = providerId || null;
    changed.Fire();

    const res = await rpcCall("syncProviderModels", {
      providerId: providerId || null,
    });
    if (syncState.attempt !== attempt) return;
    syncState.loading = false;

    if (res.ok && res.json && Array.isArray(res.json.reports)) {
      syncState.reports = res.json.reports;
      syncState.checkedAt = res.json.checkedAt || 0;
      initSyncSelectionsForReports(syncState.reports);
      if (providerId && syncState.reports.some((r) => r.providerId === providerId)) {
        syncState.activeProviderId = providerId;
      } else {
        const firstWithDiff = syncState.reports.find(
          (r) => r.ok && (r.added.length > 0 || r.removed.length > 0 || r.changedLimits.length > 0)
        );
        syncState.activeProviderId = firstWithDiff
          ? firstWithDiff.providerId
          : syncState.reports[0]
            ? syncState.reports[0].providerId
            : null;
      }
      const totalChanges = (res.json.totalNew || 0) + (res.json.totalRemoved || 0) + (res.json.totalChangedLimits || 0);
      if (totalChanges === 0) {
        syncState.notice = "All checked gateways are in sync — no new, removed, or changed models detected.";
      }
      await refreshState(true);
    } else {
      syncState.error = formatRpcError(res, "Failed to scan gateway models.");
    }
    changed.Fire();
  }

  function openModelSyncDialog(providerId) {
    syncState.error = "";
    syncState.notice = "";
    syncState.targetProviderId = providerId || null;
    syncState.activeProviderId = providerId || syncState.activeProviderId;
    edSyncFilter.SetText("");
    Dialog.Open("model-sync");
    task.spawn(() => runSyncScan(providerId || null));
  }

  async function handleQuickCheckAll() {
    appState.busyAction = "sync";
    changed.Fire();
    const res = await rpcCall("syncProviderModels", { providerId: null });
    appState.busyAction = "";
    if (res.ok && res.json && Array.isArray(res.json.reports)) {
      syncState.reports = res.json.reports;
      syncState.checkedAt = res.json.checkedAt || 0;
      initSyncSelectionsForReports(syncState.reports);
      const tNew = res.json.totalNew || 0;
      const tRem = res.json.totalRemoved || 0;
      const tChg = res.json.totalChangedLimits || 0;
      if (tNew + tRem + tChg > 0) {
        Toast.Info("Gateway Updates Found", `+${tNew} new, -${tRem} missing, ~${tChg} changed limits.`);
      } else {
        Toast.Success("All In Sync", `Scanned ${res.json.reports.length} provider(s) — up to date.`);
      }
      await refreshState(true);
    } else {
      Toast.Error("Sync Check Failed", formatRpcError(res, "Could not scan gateways."));
    }
    changed.Fire();
  }

  async function handleApplySync(rep) {
    if (!rep) return;
    const pid = rep.providerId;
    const am = syncState.selectedAdd[pid] || {};
    const rm = syncState.selectedRemove[pid] || {};
    const um = syncState.selectedUpdate[pid] || {};

    const addModels = (rep.added || []).filter((m) => Boolean(am[m.id]));
    const removeIds = (rep.removed || []).filter((m) => Boolean(rm[m.id])).map((m) => m.id);
    const updateLimits = (rep.changedLimits || [])
      .filter((m) => Boolean(um[m.id]))
      .map((m) => ({
        id: m.id,
        contextLimit: m.newContextLimit,
        outputLimit: m.newOutputLimit,
      }));

    if (addModels.length === 0 && removeIds.length === 0 && updateLimits.length === 0) {
      syncState.error = "Select at least one change to apply.";
      changed.Fire();
      return;
    }

    if (removeIds.length > 0) {
      const okDel = await Dialog.ConfirmAsync({
        title: `Remove ${removeIds.length} missing model(s)?`,
        body: `This removes [${removeIds.slice(0, 6).join(", ")}${removeIds.length > 6 ? ", ..." : ""}] from "${rep.providerName}".`,
        confirmLabel: "Apply Sync",
        cancelLabel: "Cancel",
        destructive: true,
      });
      if (!okDel) return;
    }

    syncState.applying = true;
    syncState.error = "";
    changed.Fire();

    const res = await rpcCall("applyModelSync", {
      providerId: pid,
      addModels,
      removeIds,
      updateLimits,
      defaultEffortLevels: orderEffortLevels(syncState.defaultEfforts),
      defaultUltraTarget:
        syncState.defaultEfforts.indexOf("ultra") >= 0 ? syncState.defaultUltraTarget : null,
      defaultContextLimit: parseTokenLimit(edSyncCtx.Text()),
      defaultOutputLimit: parseTokenLimit(edSyncOut.Text()),
    });
    syncState.applying = false;

    if (res.ok && res.json && res.json.ok) {
      Toast.Success("Models Synced", res.json.message);
      syncState.notice = res.json.message;
      await runSyncScan(syncState.targetProviderId);
    } else {
      syncState.error = formatRpcError(res, res.json?.message || "Failed to apply sync changes.");
      changed.Fire();
    }
  }

  ctx.AddDialog({
    id: "model-sync",
    title: "Gateway Model Sync & Diff",
    size: "x-large",
    onDismiss: () => {
      syncState.error = "";
      syncState.notice = "";
    },
    render: (view) => {
      const ver = `${changed.Version()}:${editorsVersion(dlgSyncEditors)}`;
      return view.Memo("dlg-model-sync", ver, () => {
        const rep = getActiveSyncReport();
        const counts = getSyncCountsForProvider(rep);
        const totalSelected = counts.add + counts.remove + counts.update;
        const q = edSyncFilter.Text().trim().toLowerCase();

        const providerSelectorRow =
          syncState.reports.length > 1
            ? ui.row({ w: "full", gap: 6, align: "center", wrap: true }, syncState.reports.map((r) => {
                const active = rep && rep.providerId === r.providerId;
                const delta = r.ok ? r.added.length + r.removed.length + r.changedLimits.length : -1;
                const label = !r.ok
                  ? `${r.providerName} (!)`
                  : delta > 0
                    ? `${r.providerName} (+${r.added.length}/-${r.removed.length}/~${r.changedLimits.length})`
                    : `${r.providerName} (✓)`;
                return ui.button({
                  key: `sync-prov-${r.providerId}`,
                  text: label,
                  size: "small",
                  variant: active ? "primary" : "outline",
                  onPress: view.Handler(() => {
                    syncState.activeProviderId = r.providerId;
                    syncState.error = "";
                    changed.Fire();
                  }),
                });
              }))
            : null;

        let diffBody = null;
        if (syncState.loading && !rep) {
          diffBody = ui.row({ gap: 8, align: "center", pad: 16 }, [
            ui.loader({ size: 14 }),
            ui.text("Scanning gateway /models endpoints...", HINT_STYLE),
          ]);
        } else if (!rep) {
          diffBody = ui.frame(SUBCARD_STYLE, [
            ui.text("No custom providers found to scan. Add a custom provider first.", HINT_STYLE),
          ]);
        } else if (!rep.ok) {
          diffBody = banner("danger", `${rep.providerName}: ${rep.error || "Check failed"} (${rep.url})`, "sync-rep-err");
        } else {
          const pid = rep.providerId;
          const addMap = syncState.selectedAdd[pid] || {};
          const remMap = syncState.selectedRemove[pid] || {};
          const updMap = syncState.selectedUpdate[pid] || {};

          const filteredAdded = q
            ? rep.added.filter((m) => m.id.toLowerCase().indexOf(q) >= 0 || (m.name || "").toLowerCase().indexOf(q) >= 0)
            : rep.added;
          const filteredRemoved = q
            ? rep.removed.filter((m) => m.id.toLowerCase().indexOf(q) >= 0)
            : rep.removed;
          const filteredChanged = q
            ? rep.changedLimits.filter((m) => m.id.toLowerCase().indexOf(q) >= 0)
            : rep.changedLimits;

          const statsRow = ui.row({ w: "full", gap: 8, align: "center", wrap: true }, [
            ui.badge({ text: `+${rep.added.length} new`, variant: rep.added.length > 0 ? "accent" : "neutral", mono: true }),
            ui.badge({ text: `-${rep.removed.length} missing`, variant: rep.removed.length > 0 ? "warning" : "neutral", mono: true }),
            ui.badge({ text: `~${rep.changedLimits.length} limits`, variant: rep.changedLimits.length > 0 ? "subtle" : "neutral", mono: true }),
            ui.badge({ text: `${rep.liveCount} live / ${rep.configuredCount} saved`, variant: "neutral", mono: true }),
            ui.badge({ text: `${rep.latencyMs}ms`, variant: "success", mono: true }),
          ]);

          const defaultsCard =
            rep.added.length > 0
              ? ui.frame(SUBCARD_STYLE, [
                  ui.text("Defaults for Newly Added Models", TITLE_STYLE),
                  ui.row({ w: "full", gap: 10 }, [
                    ui.col({ grow: 1, minW: 0, gap: 4 }, [
                      ui.text("Fallback Context Limit", LABEL_STYLE),
                      ui.field({ key: "sync-def-ctx", editor: edSyncCtx, placeholder: "Use gateway value or Auto", dir: "ltr", mono: true, w: "full" }),
                      renderLimitPresets(view, "sctx", CTX_PRESETS, "Auto", edSyncCtx),
                    ]),
                    ui.col({ grow: 1, minW: 0, gap: 4 }, [
                      ui.text("Fallback Output Limit", LABEL_STYLE),
                      ui.field({ key: "sync-def-out", editor: edSyncOut, placeholder: "Use gateway value or Auto", dir: "ltr", mono: true, w: "full" }),
                      renderLimitPresets(view, "sout", OUT_PRESETS, "Auto", edSyncOut),
                    ]),
                  ]),
                  renderEffortPicker(
                    view,
                    "sync-eff",
                    syncState.defaultEfforts,
                    syncState.defaultUltraTarget,
                    "Auto",
                    (next) => {
                      syncState.defaultEfforts = next;
                      changed.Fire();
                    },
                    (tgt) => {
                      syncState.defaultUltraTarget = tgt;
                      changed.Fire();
                    }
                  ),
                ])
              : null;

          const addedCard =
            filteredAdded.length > 0
              ? ui.frame(CARD_STYLE, [
                  ui.row({ w: "full", align: "center", justify: "between", wrap: true }, [
                    ui.text(`New on Gateway (+${filteredAdded.length})`, TITLE_STYLE),
                    ui.row({ gap: 6 }, [
                      ui.button({
                        key: "sync-add-all",
                        text: "Select All",
                        size: "small",
                        variant: "ghost",
                        onPress: view.Handler(() => {
                          const next = {};
                          for (let i = 0; i < rep.added.length; i++) next[rep.added[i].id] = true;
                          syncState.selectedAdd[pid] = next;
                          changed.Fire();
                        }),
                      }),
                      ui.button({
                        key: "sync-add-none",
                        text: "Clear",
                        size: "small",
                        variant: "ghost-muted",
                        onPress: view.Handler(() => {
                          syncState.selectedAdd[pid] = {};
                          changed.Fire();
                        }),
                      }),
                    ]),
                  ]),
                  ui.col({ w: "full", gap: 4 }, filteredAdded.slice(0, 120).map((m) => {
                    const descParts = [];
                    if (m.name && m.name !== m.id) descParts.push(m.name);
                    if (m.contextLimit) descParts.push(`ctx ${formatTokenCount(m.contextLimit)}`);
                    if (m.outputLimit) descParts.push(`out ${formatTokenCount(m.outputLimit)}`);
                    return ui.checkbox({
                      key: `sadd-${pid}-${m.id}`,
                      text: m.id,
                      description: descParts.length > 0 ? descParts.join(" · ") : undefined,
                      checked: Boolean(addMap[m.id]),
                      onChange: view.Handler((ev) => {
                        if (!syncState.selectedAdd[pid]) syncState.selectedAdd[pid] = {};
                        syncState.selectedAdd[pid][m.id] = Boolean(ev.checked);
                        changed.Fire();
                      }),
                    });
                  })),
                ])
              : null;

          const removedCard =
            filteredRemoved.length > 0
              ? ui.frame(CARD_STYLE, [
                  ui.row({ w: "full", align: "center", justify: "between", wrap: true }, [
                    ui.text(`Missing on Gateway (-${filteredRemoved.length})`, TITLE_STYLE),
                    ui.row({ gap: 6 }, [
                      ui.button({
                        key: "sync-rem-all",
                        text: "Select All",
                        size: "small",
                        variant: "ghost",
                        onPress: view.Handler(() => {
                          const next = {};
                          for (let i = 0; i < rep.removed.length; i++) next[rep.removed[i].id] = true;
                          syncState.selectedRemove[pid] = next;
                          changed.Fire();
                        }),
                      }),
                      ui.button({
                        key: "sync-rem-none",
                        text: "Clear",
                        size: "small",
                        variant: "ghost-muted",
                        onPress: view.Handler(() => {
                          syncState.selectedRemove[pid] = {};
                          changed.Fire();
                        }),
                      }),
                    ]),
                  ]),
                  ui.text("Unchecked by default so you never remove models accidentally.", HINT_STYLE),
                  ui.col({ w: "full", gap: 4 }, filteredRemoved.slice(0, 100).map((m) =>
                    ui.checkbox({
                      key: `srem-${pid}-${m.id}`,
                      text: m.id,
                      description: m.modelID ? `upstream: ${m.modelID}` : m.name !== m.id ? m.name : undefined,
                      checked: Boolean(remMap[m.id]),
                      onChange: view.Handler((ev) => {
                        if (!syncState.selectedRemove[pid]) syncState.selectedRemove[pid] = {};
                        syncState.selectedRemove[pid][m.id] = Boolean(ev.checked);
                        changed.Fire();
                      }),
                    })
                  )),
                ])
              : null;

          const changedCard =
            filteredChanged.length > 0
              ? ui.frame(CARD_STYLE, [
                  ui.row({ w: "full", align: "center", justify: "between", wrap: true }, [
                    ui.text(`Updated Limits on Gateway (~${filteredChanged.length})`, TITLE_STYLE),
                    ui.row({ gap: 6 }, [
                      ui.button({
                        key: "sync-upd-all",
                        text: "Select All",
                        size: "small",
                        variant: "ghost",
                        onPress: view.Handler(() => {
                          const next = {};
                          for (let i = 0; i < rep.changedLimits.length; i++) next[rep.changedLimits[i].id] = true;
                          syncState.selectedUpdate[pid] = next;
                          changed.Fire();
                        }),
                      }),
                      ui.button({
                        key: "sync-upd-none",
                        text: "Clear",
                        size: "small",
                        variant: "ghost-muted",
                        onPress: view.Handler(() => {
                          syncState.selectedUpdate[pid] = {};
                          changed.Fire();
                        }),
                      }),
                    ]),
                  ]),
                  ui.col({ w: "full", gap: 4 }, filteredChanged.slice(0, 100).map((m) => {
                    const parts = [];
                    if (m.oldContextLimit !== m.newContextLimit) {
                      parts.push(`ctx ${formatTokenCount(m.oldContextLimit) || "auto"} → ${formatTokenCount(m.newContextLimit) || "auto"}`);
                    }
                    if (m.oldOutputLimit !== m.newOutputLimit) {
                      parts.push(`out ${formatTokenCount(m.oldOutputLimit) || "auto"} → ${formatTokenCount(m.newOutputLimit) || "auto"}`);
                    }
                    return ui.checkbox({
                      key: `supd-${pid}-${m.id}`,
                      text: m.id,
                      description: parts.join("  |  "),
                      checked: Boolean(updMap[m.id]),
                      onChange: view.Handler((ev) => {
                        if (!syncState.selectedUpdate[pid]) syncState.selectedUpdate[pid] = {};
                        syncState.selectedUpdate[pid][m.id] = Boolean(ev.checked);
                        changed.Fire();
                      }),
                    });
                  })),
                ])
              : null;

          const nothingDiff = rep.added.length === 0 && rep.removed.length === 0 && rep.changedLimits.length === 0;
          diffBody = ui.col({ w: "full", gap: 12 }, compact([
            statsRow,
            nothingDiff
              ? banner("success", `"${rep.providerName}" is completely in sync with ${rep.url}.`, "sync-clean")
              : null,
            !nothingDiff
              ? ui.field({
                  key: "sync-filter",
                  editor: edSyncFilter,
                  placeholder: "Filter diff models...",
                  clearable: edSyncFilter.Text().length > 0,
                  w: "full",
                })
              : null,
            defaultsCard,
            addedCard,
            removedCard,
            changedCard,
          ]));
        }

        const applyLabelParts = [];
        if (counts.add > 0) applyLabelParts.push(`+${counts.add}`);
        if (counts.remove > 0) applyLabelParts.push(`-${counts.remove}`);
        if (counts.update > 0) applyLabelParts.push(`~${counts.update}`);
        const applyText = syncState.applying
          ? "Applying..."
          : applyLabelParts.length > 0
            ? `Apply Selected (${applyLabelParts.join(", ")})`
            : "Apply Selected";

        return ui.col({ w: "full", h: "full", gap: 0, fill: "bg-base" }, [
          ui.dialogHeader({
            title: rep ? `Sync Models: ${rep.providerName}` : "Gateway Model Sync & Diff",
            description: "Compare live /models responses against opencode.jsonc and apply changes selectively.",
            wrapTitle: false,
          }),
          ui.col({ w: "full", px: 16, pb: 8, gap: 8 }, compact([
            providerSelectorRow,
            syncState.error ? banner("danger", syncState.error, "sync-err") : null,
            syncState.notice ? banner("success", syncState.notice, "sync-ok") : null,
          ])),
          ui.col({ w: "full", grow: 1, minH: 0, shrink: true, scrollY: true, px: 16, py: 8, gap: 12 }, compact([
            diffBody,
          ])),
          ui.frame(
            {
              direction: "row",
              w: "full",
              px: 16,
              py: 12,
              gap: 8,
              align: "center",
              justify: "between",
              fill: "surface-1",
              border: "border-weak",
              borderSides: [1, 0, 0, 0],
            },
            [
              ui.button({
                key: "sync-rescan",
                text: syncState.loading ? "Scanning..." : "Re-scan Now",
                variant: "outline",
                loading: syncState.loading,
                disabled: syncState.loading || syncState.applying,
                onPress: view.Handler(() => runSyncScan(syncState.targetProviderId)),
              }),
              ui.row({ gap: 8 }, [
                ui.button({
                  key: "sync-close",
                  text: "Close",
                  variant: "outline",
                  disabled: syncState.applying,
                  onPress: view.Handler(() => Dialog.Close()),
                }),
                ui.button({
                  key: "sync-apply",
                  text: applyText,
                  variant: "primary",
                  loading: syncState.applying,
                  disabled: syncState.applying || syncState.loading || !rep || !rep.ok || totalSelected === 0,
                  onPress: view.Handler(() => handleApplySync(rep)),
                }),
              ]),
            ]
          ),
        ]);
      });
    },
  });

  // ---------------------------------------------------------------------------
  // Command & Settings Page Registration
  // ---------------------------------------------------------------------------

  ctx.AddCommand({
    id: "open",
    title: "Manage Custom Providers & Model Boost",
    description: "Open Settings > Custom Providers to add or edit custom AI providers and reasoning efforts.",
    keywords: "custom provider openai anthropic gemini model boost xhigh max ultra",
    slash: { name: "custom-provider" },
    run: () => Layout.OpenSettings("custom-providers"),
  });

  ctx.AddCommand({
    id: "sync",
    title: "Check & Sync Custom Provider Models",
    description: "Scan all configured custom provider gateways for new, removed, or changed models.",
    keywords: "sync diff new models refresh gateway custom provider",
    slash: { name: "custom-provider-sync" },
    run: () => openModelSyncDialog(null),
  });

  ctx.AddSettingsPage({
    id: "custom-providers",
    title: "Custom Providers",
    description: "Manage OpenAI-compatible, Responses API, Anthropic-compatible, and Gemini providers plus model limit/effort overrides.",
    icon: "providers",
    entries: [
      {
        id: "providers-list",
        title: "Configured Custom Providers",
        description: "Add, edit, test, sync, import, or remove custom providers.",
        keywords: "custom provider base url api key openai anthropic gemini discovery",
      },
      {
        id: "model-sync",
        title: "Gateway Model Sync & Diff",
        description: "Scan gateways to discover new, removed, or changed models.",
        keywords: "sync diff new models gateway refresh",
      },
      {
        id: "model-boost",
        title: "Built-in & Connected Model Boost",
        description: "Override context/output limits and xhigh/max/ultra efforts on any model.",
        keywords: "xhigh max ultra context output boost",
      },
      {
        id: "storage",
        title: "Configuration Storage",
        description: "Global opencode.jsonc path synchronized across Desktop, Web, CLI, and TUI.",
        keywords: "opencode.jsonc config path",
      },
    ],
    renderActions: (view) =>
      view.Memo("cp-header-actions", `${changed.Version()}:${appState.loading}:${appState.busyAction}`, () =>
        ui.row({ gap: 6, align: "center" }, [
          ui.button({
            key: "cp-act-refresh",
            text: "Refresh",
            size: "small",
            variant: "ghost",
            loading: appState.loading,
            onPress: view.Handler(() => refreshState(false)),
          }),
          ui.button({
            key: "cp-act-sync",
            text: appState.busyAction === "sync" ? "Checking..." : "Check Gateways",
            size: "small",
            variant: "outline",
            loading: appState.busyAction === "sync",
            disabled: appState.providers.length === 0,
            onPress: view.Handler(() => openModelSyncDialog(null)),
          }),
          ui.button({
            key: "cp-act-import",
            text: "Import JSON",
            size: "small",
            variant: "outline",
            onPress: view.Handler(() => {
              importer.error = "";
              Dialog.Open("import-json");
            }),
          }),
          ui.button({
            key: "cp-act-add",
            text: "Add Provider",
            size: "small",
            variant: "primary",
            onPress: view.Handler(() => openProviderEditor(null)),
          }),
        ])
      ),
    render: (view) => {
      const ver = `${changed.Version()}:${Server.IsLive()}:${appState.attempt}`;
      return view.Memo("cp-settings-page", ver, () => {
        const missingDesktop = appState.desktopCandidates.filter((c) => !c.alreadyExists);
        let pendingNewTotal = 0;
        let pendingRemTotal = 0;
        let pendingUpdTotal = 0;
        let pendingProviders = 0;
        for (let i = 0; i < appState.providers.length; i++) {
          const s = appState.providers[i].lastSync;
          if (s && s.ok && (s.addedCount > 0 || s.removedCount > 0 || s.changedLimitsCount > 0)) {
            pendingProviders++;
            pendingNewTotal += s.addedCount;
            pendingRemTotal += s.removedCount;
            pendingUpdTotal += s.changedLimitsCount;
          }
        }

        const providerCards = appState.providers.map((p) => {
          const statusVariant = p.connected
            ? "success"
            : p.authMode === "env" && !p.envPresent
              ? "warning"
              : "neutral";
          const statusLabel = p.connected
            ? "Connected"
            : p.authMode === "none"
              ? "No Auth"
              : p.authMode === "env"
                ? p.envPresent
                  ? "Env Set"
                  : `Missing ${p.envVar}`
                : "No Key";

          const previewModels = (p.models || []).slice(0, 6);
          const extraCount = Math.max(0, (p.models || []).length - previewModels.length);
          const ls = p.lastSync;
          let syncBadge = null;
          if (ls) {
            if (!ls.ok) {
              syncBadge = ui.badge({ text: "Sync Failed", variant: "danger" });
            } else if (ls.addedCount > 0) {
              syncBadge = ui.badge({ text: `+${ls.addedCount} new`, variant: "accent", mono: true });
            } else if (ls.removedCount > 0) {
              syncBadge = ui.badge({ text: `-${ls.removedCount} missing`, variant: "warning", mono: true });
            } else if (ls.changedLimitsCount > 0) {
              syncBadge = ui.badge({ text: `~${ls.changedLimitsCount} limits`, variant: "subtle", mono: true });
            } else {
              syncBadge = ui.badge({ text: `In sync · ${ls.latencyMs}ms`, variant: "success", mono: true });
            }
          }

          return ui.frame(CARD_STYLE, compact([
            ui.row({ w: "full", gap: 8, align: "center", justify: "between", wrap: true }, [
              ui.row({ gap: 6, align: "center", wrap: true }, compact([
                ui.text(p.name, TITLE_STYLE),
                ui.badge({ text: p.id, variant: "subtle", mono: true }),
                ui.badge({ text: protocolShortBadge(p.protocol), variant: "neutral" }),
                ui.badge({ text: statusLabel, variant: statusVariant }),
                p.discoveryFormat
                  ? ui.badge({ text: `discovery: ${p.discoveryFormat}`, variant: "accent" })
                  : null,
                syncBadge,
              ])),
              ui.row({ gap: 6, align: "center" }, [
                ui.button({
                  key: `psync-${p.id}`,
                  text: "Sync",
                  size: "small",
                  variant: ls && ls.ok && ls.addedCount > 0 ? "primary" : "outline",
                  onPress: view.Handler(() => openModelSyncDialog(p.id)),
                }),
                ui.button({
                  key: `pedit-${p.id}`,
                  text: "Edit",
                  size: "small",
                  variant: "outline",
                  onPress: view.Handler(() => openProviderEditor(p)),
                }),
                ui.button({
                  key: `pdel-${p.id}`,
                  text: "Delete",
                  size: "small",
                  variant: "danger",
                  onPress: view.Handler(() => handleDeleteProvider(p)),
                }),
              ]),
            ]),
            ui.row({ w: "full", gap: 12, align: "center", wrap: true }, compact([
              ui.text(p.baseURL || "(no baseURL)", { size: 12, color: "text-weak", mono: true, dir: "ltr" }),
              p.apiKeyMask
                ? ui.text(`key: ${p.apiKeyMask}`, { size: 11, color: "text-weaker", mono: true, dir: "ltr" })
                : null,
              ui.text(`${(p.models || []).length} model(s)`, { size: 11, color: "text-weaker" }),
            ])),
            previewModels.length > 0
              ? ui.row({ w: "full", gap: 6, wrap: true }, compact([
                  ...previewModels.map((m) => {
                    const extras = [];
                    if (m.contextLimit) extras.push(formatTokenCount(m.contextLimit));
                    if (m.effortLevels && m.effortLevels.length > 0) extras.push(formatEffortSummary(m.effortLevels));
                    const label = extras.length > 0 ? `${m.id} · ${extras.join(" · ")}` : m.id;
                    return ui.badge({ key: `pchip-${p.id}-${m.id}`, text: label, variant: "subtle", mono: true });
                  }),
                  extraCount > 0 ? ui.badge({ text: `+${extraCount} more`, variant: "neutral" }) : null,
                ]))
              : null,
          ]));
        });

        const overrideCards = appState.modelOverrides.map((ovr) => {
          const tags = [];
          if (ovr.contextLimit) tags.push(ui.badge({ text: `ctx ${formatTokenCount(ovr.contextLimit)}`, variant: "neutral", mono: true }));
          if (ovr.outputLimit) tags.push(ui.badge({ text: `out ${formatTokenCount(ovr.outputLimit)}`, variant: "neutral", mono: true }));
          if (ovr.effortLevels && ovr.effortLevels.length > 0) {
            tags.push(ui.badge({ text: formatEffortSummary(ovr.effortLevels), variant: "accent", mono: true }));
          }
          return ui.frame(SUBCARD_STYLE, [
            ui.row({ w: "full", gap: 8, align: "center", justify: "between", wrap: true }, [
              ui.row({ gap: 6, align: "center", wrap: true }, [
                ui.text(`${ovr.providerID}/${ovr.modelID}`, {
                  size: 12,
                  weight: "semibold",
                  color: "text-strong",
                  mono: true,
                  dir: "ltr",
                }),
                ...tags,
              ]),
              ui.row({ gap: 6, align: "center" }, [
                ui.button({
                  key: `oedit-${ovr.providerID}-${ovr.modelID}`,
                  text: "Edit",
                  size: "small",
                  variant: "outline",
                  onPress: view.Handler(() => openModelBooster(ovr)),
                }),
                ui.button({
                  key: `oreset-${ovr.providerID}-${ovr.modelID}`,
                  text: "Reset",
                  size: "small",
                  variant: "ghost-muted",
                  onPress: view.Handler(() => handleResetOverride(ovr)),
                }),
              ]),
            ]),
          ]);
        });

        return ui.col({ w: "full", gap: 18, pb: 24 }, compact([
          !Server.IsLive()
            ? banner("warning", "OpenCode server is offline. Connect to a server to manage custom providers.", "offline-banner")
            : null,

          appState.error ? banner("danger", appState.error, "state-err-banner") : null,

          missingDesktop.length > 0
            ? ui.frame(CARD_STYLE, [
                ui.row({ w: "full", gap: 8, align: "center", justify: "between", wrap: true }, [
                  ui.col({ grow: 1, minW: 0, gap: 2 }, [
                    ui.text(`Found ${missingDesktop.length} provider(s) on Desktop`, TITLE_STYLE),
                    ui.text(appState.desktopPath || "Desktop/opencode.jsonc", HINT_STYLE),
                  ]),
                  ui.button({
                    key: "btn-import-desktop",
                    text: "Import Missing",
                    size: "small",
                    variant: "primary",
                    onPress: view.Handler(handleImportDesktop),
                  }),
                ]),
              ])
            : null,

          pendingProviders > 0
            ? ui.frame(CARD_STYLE, [
                ui.row({ w: "full", gap: 8, align: "center", justify: "between", wrap: true }, [
                  ui.col({ grow: 1, minW: 0, gap: 2 }, [
                    ui.text(`Gateway updates detected on ${pendingProviders} provider(s)`, TITLE_STYLE),
                    ui.text(`+${pendingNewTotal} new · -${pendingRemTotal} missing · ~${pendingUpdTotal} changed limits`, HINT_STYLE),
                  ]),
                  ui.button({
                    key: "btn-review-sync",
                    text: "Review & Sync",
                    size: "small",
                    variant: "primary",
                    onPress: view.Handler(() => openModelSyncDialog(null)),
                  }),
                ]),
              ])
            : null,

          ui.settingsList({ title: "Configured Custom Providers" }, [
            ui.settingsRow(
              {
                id: "providers-list",
                title: "Custom Endpoints",
                description: "Add OpenAI-compatible, Responses API, Anthropic-compatible, or Gemini providers with auto-discovery and per-model limits.",
              },
              ui.row({ gap: 6, align: "center", wrap: true }, [
                ui.button({
                  key: "cp-btn-reload",
                  text: "Reload Catalog",
                  size: "small",
                  variant: "outline",
                  loading: appState.busyAction === "reload",
                  onPress: view.Handler(handleReloadCatalog),
                }),
                ui.button({
                  key: "cp-btn-add",
                  text: "Add Provider",
                  size: "small",
                  variant: "primary",
                  onPress: view.Handler(() => openProviderEditor(null)),
                }),
              ])
            ),
          ]),

          appState.loading && !appState.loaded
            ? ui.row({ gap: 8, align: "center", pad: 8 }, [ui.loader({ size: 14 }), ui.text("Loading providers...", HINT_STYLE)])
            : appState.providers.length === 0
              ? ui.frame(CARD_STYLE, [
                  ui.text("No custom providers configured yet.", TITLE_STYLE),
                  ui.text("Click \"Add Provider\" to connect an endpoint, or \"Import JSON\" to paste an existing OpenCode configuration.", HINT_STYLE),
                ])
              : ui.col({ w: "full", gap: 10 }, providerCards),

          ui.settingsList({ title: "Gateway Model Sync & Diff" }, [
            ui.settingsRow(
              {
                id: "model-sync",
                title: "Check Gateways for New or Changed Models",
                description: "Compare live /models responses with your saved config and selectively add, remove, or update model limits.",
              },
              ui.row({ gap: 6, align: "center", wrap: true }, [
                ui.button({
                  key: "cp-btn-quick-check",
                  text: appState.busyAction === "sync" ? "Checking..." : "Quick Check",
                  size: "small",
                  variant: "ghost",
                  loading: appState.busyAction === "sync",
                  disabled: appState.providers.length === 0,
                  onPress: view.Handler(handleQuickCheckAll),
                }),
                ui.button({
                  key: "cp-btn-open-sync",
                  text: "Review & Sync",
                  size: "small",
                  variant: "outline",
                  disabled: appState.providers.length === 0,
                  onPress: view.Handler(() => openModelSyncDialog(null)),
                }),
              ])
            ),
          ]),

          ui.settingsList({ title: "Built-in & Connected Model Boost" }, [
            ui.settingsRow(
              {
                id: "model-boost",
                title: "Unlock Xhigh / Max / Ultra on Other Models",
                description: "Override context limits, output limits, and reasoning efforts for any model in your OpenCode catalog.",
              },
              ui.button({
                key: "cp-btn-boost",
                text: "Boost Any Model",
                size: "small",
                variant: "outline",
                onPress: view.Handler(() => openModelBooster(null)),
              })
            ),
          ]),

          overrideCards.length > 0 ? ui.col({ w: "full", gap: 8 }, overrideCards) : null,

          ui.settingsList({ title: "Configuration Storage" }, [
            ui.settingsRow(
              {
                id: "storage",
                title: "Global OpenCode Config File (Plugin v2.1.0 · OpenCode v2.6+)",
                description: appState.configPath,
              },
              ui.button({
                key: "cp-copy-path",
                text: "Copy Path",
                size: "small",
                variant: "ghost",
                onPress: view.Handler(() => {
                  System.CopyText(appState.configPath);
                  Toast.Info("Path Copied", appState.configPath);
                }),
              })
            ),
          ]),
        ]));
      });
    },
  });
});

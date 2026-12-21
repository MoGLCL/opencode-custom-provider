/**
 * Server entrypoint for the `custom-provider` OpenCode v2.6+ plugin.
 *
 * Persists custom providers and model limit/effort overrides directly in the
 * global OpenCode config (`~/.config/opencode/opencode.jsonc`) in canonical V2
 * `providers` format, and exposes typed RPC handlers consumed by the
 * Psychoscript GUI plugin (`./gui/init.js`) across Desktop, Web, and remote
 * servers.
 */

import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { CustomProviderRpc } from "./rpc.js";

// ---------------------------------------------------------------------------
// Constants & Protocol Mappings (OpenCode v2.6.6)
// ---------------------------------------------------------------------------

export const PROTOCOL_PRESETS = [
  {
    id: "openai-compatible",
    label: "OpenAI Compatible (Chat Completions)",
    pkg: "@opencode/ai/providers/openai-compatible",
  },
  {
    id: "openai-compatible-responses",
    label: "OpenAI Compatible (Responses API)",
    pkg: "@opencode/ai/providers/openai-compatible/responses",
  },
  {
    id: "anthropic-compatible",
    label: "Anthropic Compatible (Messages API)",
    pkg: "@opencode/ai/providers/anthropic-compatible",
  },
  {
    id: "anthropic",
    label: "Anthropic Official Format",
    pkg: "@opencode/ai/providers/anthropic",
  },
  {
    id: "openai",
    label: "OpenAI Official Format",
    pkg: "@opencode/ai/providers/openai",
  },
  {
    id: "openai-chat",
    label: "OpenAI Chat Completions",
    pkg: "@opencode/ai/providers/openai/chat",
  },
  {
    id: "openai-responses",
    label: "OpenAI Responses API",
    pkg: "@opencode/ai/providers/openai/responses",
  },
  {
    id: "google",
    label: "Google Gemini Compatible",
    pkg: "@opencode/ai/providers/google",
  },
];

const PACKAGE_TO_PROTOCOL = {
  "@opencode/ai/providers/openai-compatible": "openai-compatible",
  "@ai-sdk/openai-compatible": "openai-compatible",
  "@opencode/ai/providers/openai-compatible/responses": "openai-compatible-responses",
  "@opencode/ai/providers/openai-compatible-responses": "openai-compatible-responses",
  "@opencode/ai/providers/anthropic-compatible": "anthropic-compatible",
  "@opencode/ai/providers/anthropic": "anthropic",
  "@ai-sdk/anthropic": "anthropic",
  "@opencode/ai/providers/openai": "openai",
  "@opencode/ai/providers/openai/chat": "openai-chat",
  "@opencode/ai/providers/openai/responses": "openai-responses",
  "@ai-sdk/openai": "openai",
  "@opencode/ai/providers/google": "google",
  "@ai-sdk/google": "google",
};

const LEGACY_NPM_TO_V2 = {
  "@ai-sdk/openai-compatible": "@opencode/ai/providers/openai-compatible",
  "@ai-sdk/anthropic": "@opencode/ai/providers/anthropic",
  "@ai-sdk/openai": "@opencode/ai/providers/openai",
  "@ai-sdk/google": "@opencode/ai/providers/google",
  "@ai-sdk/google-vertex": "@opencode/ai/providers/google-vertex",
  "@ai-sdk/google-vertex/anthropic": "@opencode/ai/providers/google-vertex/messages",
  "@ai-sdk/openrouter": "@opencode/ai/providers/openrouter",
  "@openrouter/ai-sdk-provider": "@opencode/ai/providers/openrouter",
  "@ai-sdk/groq": "@opencode/ai/providers/groq",
  "@ai-sdk/mistral": "@opencode/ai/providers/mistral",
  "@ai-sdk/xai": "@opencode/ai/providers/xai",
  "@ai-sdk/cerebras": "@opencode/ai/providers/cerebras",
  "@ai-sdk/deepinfra": "@opencode/ai/providers/deepinfra",
  "@ai-sdk/togetherai": "@opencode/ai/providers/togetherai",
  "@ai-sdk/alibaba": "@opencode/ai/providers/alibaba/chat",
  "@ai-sdk/cohere": "@opencode/ai/providers/cohere",
};

const STANDARD_EFFORT_LEVELS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
const ALL_EFFORT_OPTIONS = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"];
const VALID_DISCOVERY_FORMATS = new Set(["openai", "openrouter", "litellm"]);

// ---------------------------------------------------------------------------
// Pure Helpers
// ---------------------------------------------------------------------------

/** Strips UTF-8 BOM, JSONC comments, and trailing commas outside string literals. */
export function parseJsonc(raw) {
  const src = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  let stripped = "";
  let inString = false;
  let escaped = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    const next = src[i + 1];

    if (inString) {
      stripped += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      stripped += ch;
      continue;
    }

    if (ch === "/" && next === "/") {
      while (i + 1 < src.length && src[i + 1] !== "\n") i++;
      continue;
    }

    if (ch === "/" && next === "*") {
      i += 2;
      while (i + 1 < src.length && !(src[i] === "*" && src[i + 1] === "/")) i++;
      i++;
      continue;
    }

    stripped += ch;
  }

  let cleaned = "";
  inString = false;
  escaped = false;
  for (let i = 0; i < stripped.length; i++) {
    const ch = stripped[i];
    if (inString) {
      cleaned += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      cleaned += ch;
      continue;
    }
    if (ch === ",") {
      let j = i + 1;
      while (j < stripped.length && /\s/.test(stripped[j])) j++;
      if (stripped[j] === "}" || stripped[j] === "]") continue;
    }
    cleaned += ch;
  }

  if (!cleaned.trim()) return {};
  return JSON.parse(cleaned);
}

function resolveConfigDir() {
  if (process.env.OPENCODE_CONFIG_DIR && process.env.OPENCODE_CONFIG_DIR.trim()) {
    return path.resolve(process.env.OPENCODE_CONFIG_DIR.trim());
  }
  if (process.env.XDG_CONFIG_HOME && process.env.XDG_CONFIG_HOME.trim()) {
    return path.join(path.resolve(process.env.XDG_CONFIG_HOME.trim()), "opencode");
  }
  return path.join(os.homedir(), ".config", "opencode");
}

function maskSecret(secret) {
  if (typeof secret !== "string" || !secret) return "";
  const envMatch = secret.match(/^\{env:([^}]+)\}$/);
  if (envMatch) return `{env:${envMatch[1]}}`;
  if (secret.length <= 8) return "•".repeat(secret.length);
  return `${secret.slice(0, 4)}••••${secret.slice(-4)}`;
}

export function slugifyId(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function resolvePackageName(protocol, customPkg) {
  const preset = PROTOCOL_PRESETS.find((p) => p.id === protocol);
  if (preset) return preset.pkg;
  const trimmed = String(customPkg || "").trim();
  return LEGACY_NPM_TO_V2[trimmed] || trimmed || "@opencode/ai/providers/openai-compatible";
}

function detectProtocolFromPackage(pkg) {
  if (!pkg) return "openai-compatible";
  return PACKAGE_TO_PROTOCOL[pkg] || "custom";
}

function isAnthropicProtocol(protocol) {
  return protocol === "anthropic" || protocol === "anthropic-compatible";
}

function isResponsesProtocol(protocol) {
  return protocol === "openai" || protocol === "openai-responses" || protocol === "openai-compatible-responses";
}

export function orderEffortLevels(levels) {
  const rank = new Map(ALL_EFFORT_OPTIONS.map((lvl, idx) => [lvl, idx]));
  const seen = new Set();
  const clean = [];
  for (const item of Array.isArray(levels) ? levels : []) {
    const val = String(item || "").trim().toLowerCase();
    if (!val || seen.has(val)) continue;
    seen.add(val);
    clean.push(val);
  }
  return clean.sort((a, b) => {
    const ra = rank.has(a) ? rank.get(a) : 999;
    const rb = rank.has(b) ? rank.get(b) : 999;
    return ra !== rb ? ra - rb : a.localeCompare(b);
  });
}

function defaultUltraTargetForProtocol(protocol) {
  return isAnthropicProtocol(protocol) || protocol === "google" ? "max" : "xhigh";
}

function buildVariantSettingsForProtocol(protocol, effortVal) {
  const eff = String(effortVal || "").trim().toLowerCase() || "xhigh";
  if (isAnthropicProtocol(protocol)) {
    return {
      thinking: { type: "adaptive", display: "summarized" },
      effort: eff === "ultra" ? "max" : eff,
    };
  }
  if (protocol === "google") {
    return {
      thinkingConfig: {
        includeThoughts: true,
        thinkingLevel: eff === "ultra" ? "high" : eff,
      },
    };
  }
  if (isResponsesProtocol(protocol)) {
    return {
      reasoningEffort: eff,
      reasoningSummary: "auto",
      include: ["reasoning.encrypted_content"],
    };
  }
  return { reasoningEffort: eff };
}

function normalizeModelRecord(modelKey, raw) {
  const m = raw && typeof raw === "object" ? raw : {};
  const ctxLim = typeof m.limit?.context === "number" ? m.limit.context : null;
  const outLim = typeof m.limit?.output === "number" ? m.limit.output : null;
  const collected = [];
  let ultraTarget = null;

  if (Array.isArray(m.capabilities?.reasoning?.effort)) {
    for (const lvl of m.capabilities.reasoning.effort) {
      if (typeof lvl === "string" && lvl.trim()) collected.push(lvl.trim());
    }
  }
  if (Array.isArray(m.variants)) {
    for (const v of m.variants) {
      if (v && typeof v.id === "string" && v.id.trim()) {
        const vid = v.id.trim().toLowerCase();
        collected.push(vid);
        if (vid === "ultra" && v.settings && typeof v.settings === "object") {
          const t =
            v.settings.reasoningEffort ||
            v.settings.effort ||
            v.settings.thinkingConfig?.thinkingLevel ||
            v.settings.thinkingLevel;
          if (typeof t === "string" && t.trim()) ultraTarget = t.trim().toLowerCase();
        }
      }
    }
  } else if (m.variants && typeof m.variants === "object") {
    for (const [vidRaw, vcfg] of Object.entries(m.variants)) {
      const vid = String(vidRaw || "").trim().toLowerCase();
      if (!vid) continue;
      collected.push(vid);
      if (vid === "ultra" && vcfg && typeof vcfg === "object") {
        const t = vcfg.reasoningEffort || vcfg.effort || vcfg.thinkingLevel;
        if (typeof t === "string" && t.trim()) ultraTarget = t.trim().toLowerCase();
      }
    }
  }

  const rawModelPkg =
    typeof m.package === "string" && m.package.trim()
      ? LEGACY_NPM_TO_V2[m.package.trim()] || m.package.trim()
      : typeof m.npm === "string" && m.npm.trim()
        ? LEGACY_NPM_TO_V2[m.npm.trim()] || m.npm.trim()
        : "";
  const modelProtocol = rawModelPkg ? detectProtocolFromPackage(rawModelPkg) : "inherit";

  return {
    id: modelKey,
    name: typeof m.name === "string" && m.name.trim() ? m.name.trim() : modelKey,
    modelID:
      typeof m.modelID === "string" && m.modelID.trim()
        ? m.modelID.trim()
        : typeof m.id === "string" && m.id !== modelKey
          ? m.id
          : null,
    contextLimit: ctxLim,
    outputLimit: outLim,
    protocol: modelProtocol,
    pkg: rawModelPkg || null,
    effortLevels: orderEffortLevels(collected),
    ultraTarget,
  };
}

/** Converts either V2 (`providers`) or legacy V1 (`provider`) entry into canonical V2 config shape. */
export function convertRawToV2Config(rawEntry) {
  const raw = rawEntry && typeof rawEntry === "object" ? rawEntry : {};
  const isV1 = "npm" in raw || "options" in raw || "api" in raw;
  const rawPkg = typeof raw.package === "string" ? raw.package : typeof raw.npm === "string" ? raw.npm : "";
  const mappedPkg = LEGACY_NPM_TO_V2[rawPkg] || rawPkg || "@opencode/ai/providers/openai-compatible";

  const srcSettings = {
    ...(raw.options && typeof raw.options === "object" ? raw.options : {}),
    ...(raw.settings && typeof raw.settings === "object" ? raw.settings : {}),
  };

  let baseURL = "";
  if (typeof srcSettings.baseURL === "string") baseURL = srcSettings.baseURL.trim();
  else if (typeof raw.api === "string") baseURL = raw.api.trim();

  const headers = {};
  if (srcSettings.headers && typeof srcSettings.headers === "object") {
    for (const [k, v] of Object.entries(srcSettings.headers)) {
      if (typeof v === "string") headers[k] = v;
    }
  }
  if (raw.headers && typeof raw.headers === "object") {
    for (const [k, v] of Object.entries(raw.headers)) {
      if (typeof v === "string") headers[k] = v;
    }
  }

  let env = Array.isArray(raw.env) ? raw.env.filter((x) => typeof x === "string" && x.trim()) : [];
  const apiKey = typeof srcSettings.apiKey === "string" ? srcSettings.apiKey.trim() : "";

  const envRef = apiKey.match(/^\{env:([^}]+)\}$/);
  if (envRef && !env.includes(envRef[1])) {
    env = [...env, envRef[1]];
  }

  const nextSettings = { ...srcSettings };
  delete nextSettings.headers;
  delete nextSettings.setCacheKey;
  if (baseURL) nextSettings.baseURL = baseURL;
  if (apiKey) nextSettings.apiKey = apiKey;

  const models = {};
  if (raw.models && typeof raw.models === "object") {
    for (const [mid, mval] of Object.entries(raw.models)) {
      if (!mval || typeof mval !== "object") continue;
      const entry = { ...mval };
      delete entry.npm;
      delete entry.id;
      entry.name = typeof mval.name === "string" && mval.name.trim() ? mval.name.trim() : mid;
      if (typeof mval.modelID === "string" && mval.modelID.trim()) entry.modelID = mval.modelID.trim();
      else if (typeof mval.id === "string" && mval.id.trim() && mval.id !== mid) entry.modelID = mval.id.trim();
      const rawMPkg =
        typeof mval.package === "string"
          ? mval.package.trim()
          : typeof mval.npm === "string"
            ? mval.npm.trim()
            : "";
      if (rawMPkg) entry.package = LEGACY_NPM_TO_V2[rawMPkg] || rawMPkg;
      if (mval.limit && typeof mval.limit === "object") {
        const limit = {};
        if (typeof mval.limit.context === "number" && Number.isFinite(mval.limit.context)) {
          limit.context = Math.trunc(mval.limit.context);
        }
        if (typeof mval.limit.input === "number" && Number.isFinite(mval.limit.input)) {
          limit.input = Math.trunc(mval.limit.input);
        }
        if (typeof mval.limit.output === "number" && Number.isFinite(mval.limit.output)) {
          limit.output = Math.trunc(mval.limit.output);
        }
        if (Object.keys(limit).length > 0) entry.limit = limit;
        else delete entry.limit;
      }
      if (mval.capabilities && typeof mval.capabilities === "object") entry.capabilities = mval.capabilities;
      if (Array.isArray(mval.variants)) {
        const cleanedVariants = mval.variants.filter((v) => v && typeof v.id === "string" && v.id.trim());
        if (cleanedVariants.length > 0) entry.variants = cleanedVariants;
        else delete entry.variants;
      } else if (mval.variants && typeof mval.variants === "object") {
        const converted = Object.entries(mval.variants)
          .filter(([vid, vcfg]) => vid && vcfg && typeof vcfg === "object")
          .map(([vid, vcfg]) => ({ id: vid, settings: vcfg }));
        if (converted.length > 0) entry.variants = converted;
        else delete entry.variants;
      }
      models[mid] = entry;
    }
  }

  const result = {
    ...(typeof raw.canonical === "string" && raw.canonical.trim() ? { canonical: raw.canonical.trim() } : {}),
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : "Custom Provider",
    package: mappedPkg,
  };
  if (env.length > 0) result.env = env;
  if (Object.keys(nextSettings).length > 0) result.settings = nextSettings;
  if (Object.keys(headers).length > 0) result.headers = headers;
  if (raw.body && typeof raw.body === "object" && !Array.isArray(raw.body)) result.body = raw.body;
  if (typeof raw.identity === "string" && raw.identity.trim()) result.identity = raw.identity.trim();
  if (raw.discovery && typeof raw.discovery === "object" && VALID_DISCOVERY_FORMATS.has(raw.discovery.format)) {
    const disc = { format: raw.discovery.format };
    if (typeof raw.discovery.path === "string" && /^\/(?![/\\])[^\\\s]*$/.test(raw.discovery.path.trim())) {
      disc.path = raw.discovery.path.trim();
    }
    result.discovery = disc;
  }
  if (isV1 && srcSettings.setCacheKey !== undefined) {
    result.compatibility = { supportsPromptCacheKey: Boolean(srcSettings.setCacheKey) };
  } else if (raw.compatibility && typeof raw.compatibility === "object") {
    result.compatibility = raw.compatibility;
  }
  result.models = models;
  return result;
}

function isCustomProviderEntry(raw) {
  if (!raw || typeof raw !== "object") return false;
  const sett =
    raw.settings && typeof raw.settings === "object"
      ? raw.settings
      : raw.options && typeof raw.options === "object"
        ? raw.options
        : null;
  return Boolean(
    (typeof raw.package === "string" && raw.package.trim()) ||
      (typeof raw.npm === "string" && raw.npm.trim()) ||
      (typeof raw.api === "string" && raw.api.trim()) ||
      (sett && typeof sett.baseURL === "string" && sett.baseURL.trim())
  );
}

function buildModelConfigEntry({
  name,
  modelID,
  contextLimit,
  outputLimit,
  modelPkg,
  effortLevels,
  ultraTarget,
  effectiveProtocol,
  prevModel,
  omitName,
}) {
  const mEntry = prevModel && typeof prevModel === "object" ? { ...prevModel } : {};
  delete mEntry.npm;
  delete mEntry.id;
  delete mEntry.limit;
  delete mEntry.capabilities;
  delete mEntry.variants;
  delete mEntry.package;
  delete mEntry.modelID;

  if (!omitName) {
    mEntry.name = String(name || "").trim() || String(modelID || "");
  } else if (prevModel && typeof prevModel.name === "string" && prevModel.name.trim()) {
    mEntry.name = prevModel.name.trim();
  }
  if (modelID && typeof modelID === "string" && modelID.trim()) {
    mEntry.modelID = modelID.trim();
  }
  if (modelPkg) {
    mEntry.package = modelPkg;
  }

  const limit = {};
  if (typeof prevModel?.limit?.input === "number" && prevModel.limit.input > 0) {
    limit.input = Math.trunc(prevModel.limit.input);
  }
  if (typeof contextLimit === "number" && contextLimit > 0) limit.context = Math.trunc(contextLimit);
  if (typeof outputLimit === "number" && outputLimit > 0) limit.output = Math.trunc(outputLimit);
  if (Object.keys(limit).length > 0) mEntry.limit = limit;

  const orderedEfforts = orderEffortLevels(effortLevels || []);
  const stdEfforts = orderedEfforts.filter((lvl) => STANDARD_EFFORT_LEVELS.includes(lvl));
  const customEfforts = orderedEfforts.filter((lvl) => !STANDARD_EFFORT_LEVELS.includes(lvl));

  const prevCaps =
    prevModel?.capabilities && typeof prevModel.capabilities === "object" ? { ...prevModel.capabilities } : {};
  delete prevCaps.reasoning;
  if (stdEfforts.length > 0) {
    mEntry.capabilities = {
      ...prevCaps,
      reasoning: { supported: true, effort: stdEfforts },
    };
  } else if (Object.keys(prevCaps).length > 0) {
    mEntry.capabilities = prevCaps;
  }

  const prevVariants = Array.isArray(prevModel?.variants)
    ? prevModel.variants.filter(
        (v) =>
          v &&
          typeof v.id === "string" &&
          v.id.toLowerCase() !== "ultra" &&
          !customEfforts.includes(v.id.toLowerCase())
      )
    : [];
  const customVariants = customEfforts.map((vid) => {
    const effVal =
      vid === "ultra"
        ? String(ultraTarget || "").trim().toLowerCase() || defaultUltraTargetForProtocol(effectiveProtocol)
        : vid;
    return {
      id: vid,
      settings: buildVariantSettingsForProtocol(effectiveProtocol, effVal),
    };
  });
  const nextVariants = [...prevVariants, ...customVariants];
  if (nextVariants.length > 0) {
    mEntry.variants = nextVariants;
  }

  return mEntry;
}

function mergeRawProvidersV2(cfg) {
  return {
    ...(cfg.provider && typeof cfg.provider === "object"
      ? Object.fromEntries(
          Object.entries(cfg.provider).map(([k, v]) => [k, isCustomProviderEntry(v) ? convertRawToV2Config(v) : v])
        )
      : {}),
    ...(cfg.providers && typeof cfg.providers === "object" ? { ...cfg.providers } : {}),
  };
}

function collectRawProviders(cfg) {
  const out = {};
  if (cfg && cfg.provider && typeof cfg.provider === "object") {
    for (const [id, entry] of Object.entries(cfg.provider)) {
      if (entry && typeof entry === "object") out[id] = entry;
    }
  }
  if (cfg && cfg.providers && typeof cfg.providers === "object") {
    for (const [id, entry] of Object.entries(cfg.providers)) {
      if (entry && typeof entry === "object") out[id] = entry;
    }
  }
  return out;
}

export function buildModelsProbeUrls(baseURL) {
  const clean = String(baseURL || "").trim().replace(/\/+$/, "");
  if (!clean) return [];
  const stripped = clean.replace(/\/(?:chat\/completions|responses|messages|models)$/i, "");
  const candidates = [`${stripped}/models`];
  try {
    const parsed = new URL(stripped);
    if (!/\/v\d+(?:alpha|beta)?$/i.test(parsed.pathname.replace(/\/+$/, ""))) {
      candidates.push(`${stripped}/v1/models`);
    }
    if (parsed.pathname && parsed.pathname !== "/" && !parsed.pathname.endsWith("/v1")) {
      candidates.push(`${parsed.origin}/v1/models`);
    }
  } catch {
    // URL validation handled by caller
  }
  return [...new Set(candidates)];
}

export function normalizeBaseUrlForProtocol(rawUrl, protocol) {
  let clean = String(rawUrl || "").trim().replace(/\/+$/, "");
  if (!clean) return "";
  if (protocol && protocol !== "custom") {
    clean = clean.replace(/\/(?:chat\/completions|responses|messages|models)$/i, "");
    clean = clean.replace(/\/+$/, "");
  }
  return clean;
}

function unwrapList(res) {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.data)) return res.data;
  return [];
}

function normalizeDiscoveryPath(rawPath) {
  const trimmed = String(rawPath || "").trim();
  if (!trimmed) return "";
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

// ---------------------------------------------------------------------------
// Server Plugin Entrypoint
// ---------------------------------------------------------------------------

export function createHandlers(ctx, overrideConfigDir) {
  const configDir = overrideConfigDir ? path.resolve(overrideConfigDir) : resolveConfigDir();
  const lastSyncByProvider = new Map();

  async function resolveConfigFile() {
    const jsonc = path.join(configDir, "opencode.jsonc");
    const json = path.join(configDir, "opencode.json");
    if (fs.existsSync(jsonc)) return { filePath: jsonc, exists: true };
    if (fs.existsSync(json)) return { filePath: json, exists: true };
    return { filePath: jsonc, exists: false };
  }

  async function readConfigObject(filePath) {
    if (!fs.existsSync(filePath)) return {};
    const raw = await fsp.readFile(filePath, "utf8");
    const parsed = parseJsonc(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(`Configuration root in ${path.basename(filePath)} must be a JSON object.`);
    }
    return parsed;
  }

  let writeChain = Promise.resolve();
  async function writeConfigObject(filePath, cfg) {
    const run = async () => {
      await fsp.mkdir(path.dirname(filePath), { recursive: true });
      const next = { ...cfg };
      if (!next.$schema) next.$schema = "https://opencode.ai/config.json";
      const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 6)}.tmp`;
      const serialized = JSON.stringify(next, null, 2) + "\n";
      await fsp.writeFile(tmpPath, serialized, "utf8");
      try {
        let renamed = false;
        let lastErr = null;
        for (let attempt = 0; attempt < 5; attempt++) {
          try {
            await fsp.rename(tmpPath, filePath);
            renamed = true;
            break;
          } catch (err) {
            lastErr = err;
            if (err && (err.code === "EPERM" || err.code === "EBUSY" || err.code === "EACCES")) {
              await new Promise((r) => setTimeout(r, 15 * (1 << attempt)));
              continue;
            }
            throw err;
          }
        }
        if (!renamed) {
          if (lastErr && (lastErr.code === "EPERM" || lastErr.code === "EBUSY" || lastErr.code === "EACCES")) {
            await fsp.writeFile(filePath, serialized, "utf8");
          } else if (lastErr) {
            throw lastErr;
          }
        }
      } finally {
        await fsp.unlink(tmpPath).catch(() => {});
      }
    };
    const nextWrite = writeChain.then(run, run);
    writeChain = nextWrite.catch(() => {});
    return nextWrite;
  }

  async function reloadCatalogSoft() {
    try {
      await Promise.allSettled([
        typeof ctx?.provider?.reload === "function" ? ctx.provider.reload() : Promise.resolve(),
        typeof ctx?.model?.reload === "function" ? ctx.model.reload() : Promise.resolve(),
        typeof ctx?.integration?.reload === "function" ? ctx.integration.reload() : Promise.resolve(),
      ]);
      return true;
    } catch {
      return false;
    }
  }

  async function fetchConnectedIntegrations() {
    try {
      if (typeof ctx?.integration?.list !== "function") return new Set();
      const list = unwrapList(await ctx.integration.list());
      const connected = new Set();
      for (const item of list) {
        if (item?.id && Array.isArray(item.connections) && item.connections.length > 0) {
          connected.add(item.id);
        }
      }
      return connected;
    } catch {
      return new Set();
    }
  }

  async function findDesktopConfig() {
    const desktopDir = path.join(os.homedir(), "Desktop");
    for (const name of ["opencode.jsonc", "opencode.json"]) {
      const candidate = path.join(desktopDir, name);
      if (fs.existsSync(candidate)) {
        try {
          const parsed = parseJsonc(await fsp.readFile(candidate, "utf8"));
          const rawMap = collectRawProviders(parsed);
          if (Object.keys(rawMap).length > 0) {
            return { filePath: candidate, providers: rawMap };
          }
        } catch {
          // Ignore unreadable desktop files cleanly
        }
      }
    }
    return null;
  }

  function toProviderView(id, rawEntry, connectedSet) {
    const raw = rawEntry && typeof rawEntry === "object" ? rawEntry : {};
    const v2 = convertRawToV2Config(raw);
    const settings = v2.settings || {};
    const apiKey = typeof settings.apiKey === "string" ? settings.apiKey : "";
    const envList = Array.isArray(v2.env) ? v2.env : [];
    const primaryEnv = envList[0] || (apiKey.match(/^\{env:([^}]+)\}$/)?.[1] ?? "");

    let authMode = "none";
    if (apiKey && !/^\{env:[^}]+\}$/.test(apiKey)) {
      authMode = "key";
    } else if (primaryEnv) {
      authMode = "env";
    }

    const envPresent = primaryEnv ? Boolean(process.env[primaryEnv]) : false;
    const protocol = detectProtocolFromPackage(v2.package);
    const models = Object.entries(v2.models || {}).map(([mid, m]) => normalizeModelRecord(mid, m));

    let headersJson = "";
    if (v2.headers && Object.keys(v2.headers).length > 0) {
      headersJson = JSON.stringify(v2.headers, null, 2);
    }

    const discoveryFormat =
      v2.discovery && typeof v2.discovery.format === "string" ? v2.discovery.format : "";
    const discoveryPath =
      v2.discovery && typeof v2.discovery.path === "string" ? v2.discovery.path : "";

    return {
      id,
      name: v2.name || id,
      protocol,
      pkg: v2.package || "",
      baseURL: typeof settings.baseURL === "string" ? settings.baseURL : "",
      authMode,
      hasKey: Boolean(apiKey),
      apiKeyMask: maskSecret(apiKey),
      envVar: primaryEnv,
      envPresent,
      connected:
        connectedSet.has(id) ||
        (authMode === "key" && Boolean(apiKey)) ||
        (authMode === "env" && envPresent),
      headersJson,
      discoveryFormat,
      discoveryPath,
      lastSync: lastSyncByProvider.get(id) || null,
      models,
    };
  }

  async function probeModelsEndpoint(input) {
    const urls = buildModelsProbeUrls(input.baseURL);
    if (urls.length === 0) {
      return {
        ok: false,
        url: "",
        suggestedBaseURL: null,
        status: 0,
        latencyMs: 0,
        error: "Base URL is required.",
        models: [],
      };
    }

    let resolvedKey = "";
    if (input.authMode === "key") {
      const raw = String(input.apiKeyInput || "").trim();
      if (raw) {
        const envRef = raw.match(/^\{env:([^}]+)\}$/);
        resolvedKey = envRef ? String(process.env[envRef[1]] || "") : raw;
      } else if (input.existingId) {
        try {
          const { filePath, exists } = await resolveConfigFile();
          if (exists) {
            const cfg = await readConfigObject(filePath);
            const rawMap = collectRawProviders(cfg);
            const existing = rawMap[input.existingId] ? convertRawToV2Config(rawMap[input.existingId]) : null;
            const stored = existing?.settings?.apiKey || "";
            const envRef = stored.match(/^\{env:([^}]+)\}$/);
            resolvedKey = envRef ? String(process.env[envRef[1]] || "") : stored;
          }
        } catch {
          // Fall through unauthenticated
        }
      }
    } else if (input.authMode === "env" && input.envVar) {
      resolvedKey = String(process.env[input.envVar.trim()] || "");
    }

    const headers = { Accept: "application/json" };
    if (String(input.headersJson || "").trim()) {
      try {
        const custom = JSON.parse(input.headersJson);
        if (custom && typeof custom === "object") {
          for (const [k, v] of Object.entries(custom)) headers[k] = String(v);
        }
      } catch {
        // Ignore invalid JSON headers during probe
      }
    }
    if (resolvedKey) {
      headers.Authorization = `Bearer ${resolvedKey}`;
      if (isAnthropicProtocol(input.protocol)) {
        headers["x-api-key"] = resolvedKey;
        headers["anthropic-version"] = headers["anthropic-version"] || "2023-06-01";
      }
    }

    let lastErr = "Request failed";
    let lastUrl = urls[0];
    let lastStatus = 0;
    const started = Date.now();

    for (const probeUrl of urls) {
      lastUrl = probeUrl;
      try {
        const res = await fetch(probeUrl, {
          method: "GET",
          headers,
          signal: AbortSignal.timeout(12000),
        });
        lastStatus = res.status;
        const contentType = String(res.headers.get("content-type") || "").toLowerCase();
        const text = await res.text();
        if (!res.ok) {
          lastErr = `HTTP ${res.status}${text ? `: ${text.slice(0, 180)}` : ""}`;
          continue;
        }
        if (!text.trim()) {
          lastErr = `Empty response body (HTTP ${res.status})`;
          continue;
        }
        if (contentType.includes("text/html") || /^\s*(?:<!doctype|<html\b)/i.test(text)) {
          lastErr = "Endpoint returned an HTML webpage instead of JSON (check if Base URL needs /v1).";
          continue;
        }
        const json = JSON.parse(text);
        const list = Array.isArray(json?.data)
          ? json.data
          : Array.isArray(json?.models)
            ? json.models
            : Array.isArray(json)
              ? json
              : [];
        const models = list
          .map((item) => {
            const mid =
              typeof item?.id === "string"
                ? item.id
                : typeof item?.name === "string"
                  ? item.name
                  : "";
            if (!mid) return null;
            const rawName =
              typeof item?.display_name === "string"
                ? item.display_name
                : typeof item?.name === "string"
                  ? item.name
                  : mid;
            const ctxLim =
              typeof item?.context_length === "number"
                ? item.context_length
                : typeof item?.max_model_len === "number"
                  ? item.max_model_len
                  : typeof item?.inputTokenLimit === "number"
                    ? item.inputTokenLimit
                    : typeof item?.top_provider?.context_length === "number"
                      ? item.top_provider.context_length
                      : null;
            const outLim =
              typeof item?.max_output_tokens === "number"
                ? item.max_output_tokens
                : typeof item?.output_token_limit === "number"
                  ? item.output_token_limit
                  : typeof item?.outputTokenLimit === "number"
                    ? item.outputTokenLimit
                    : typeof item?.max_completion_tokens === "number"
                      ? item.max_completion_tokens
                      : typeof item?.top_provider?.max_completion_tokens === "number"
                        ? item.top_provider.max_completion_tokens
                        : null;
            return { id: mid, name: rawName, contextLimit: ctxLim, outputLimit: outLim };
          })
          .filter(Boolean)
          .sort((a, b) => a.id.localeCompare(b.id));

        const suggestedBaseURL = probeUrl.replace(/\/models(?:\?.*)?$/i, "");
        return {
          ok: true,
          url: probeUrl,
          suggestedBaseURL: suggestedBaseURL || null,
          status: res.status,
          latencyMs: Date.now() - started,
          error: null,
          models,
        };
      } catch (err) {
        lastErr = err instanceof Error ? err.message : String(err);
      }
    }

    return {
      ok: false,
      url: lastUrl,
      suggestedBaseURL: null,
      status: lastStatus,
      latencyMs: Date.now() - started,
      error: lastErr,
      models: [],
    };
  }

  function computeSyncDiff(configuredModels, liveModels) {
    const liveById = new Map();
    for (const lm of liveModels) {
      if (lm && typeof lm.id === "string" && lm.id.trim()) {
        liveById.set(lm.id.trim(), lm);
      }
    }

    const configuredKeys = new Set();
    const removed = [];
    const changedLimits = [];

    for (const cm of configuredModels) {
      const upstreamId = cm.modelID || cm.id;
      configuredKeys.add(cm.id);
      configuredKeys.add(upstreamId);

      const live = liveById.get(upstreamId) || liveById.get(cm.id);
      if (!live) {
        removed.push({ id: cm.id, name: cm.name || cm.id, modelID: cm.modelID || null });
        continue;
      }

      const ctxChanged = typeof live.contextLimit === "number" && live.contextLimit > 0 && live.contextLimit !== cm.contextLimit;
      const outChanged = typeof live.outputLimit === "number" && live.outputLimit > 0 && live.outputLimit !== cm.outputLimit;
      if (ctxChanged || outChanged) {
        changedLimits.push({
          id: cm.id,
          name: cm.name || cm.id,
          oldContextLimit: cm.contextLimit,
          newContextLimit: typeof live.contextLimit === "number" && live.contextLimit > 0 ? live.contextLimit : cm.contextLimit,
          oldOutputLimit: cm.outputLimit,
          newOutputLimit: typeof live.outputLimit === "number" && live.outputLimit > 0 ? live.outputLimit : cm.outputLimit,
        });
      }
    }

    const added = [];
    for (const lm of liveModels) {
      if (!configuredKeys.has(lm.id)) {
        added.push(lm);
      }
    }

    return { added, removed, changedLimits };
  }

  return {
    async getState() {
      try {
        const { filePath, exists } = await resolveConfigFile();
        const cfg = exists ? await readConfigObject(filePath) : {};
        const rawMap = collectRawProviders(cfg);
        const connectedSet = await fetchConnectedIntegrations();
        const providers = [];
        const modelOverrides = [];

        for (const [id, entry] of Object.entries(rawMap)) {
          if (isCustomProviderEntry(entry)) {
            providers.push(toProviderView(id, entry, connectedSet));
          } else if (entry?.models && typeof entry.models === "object") {
            for (const [mid, mRaw] of Object.entries(entry.models)) {
              const norm = normalizeModelRecord(mid, mRaw);
              modelOverrides.push({
                providerID: id,
                modelID: mid,
                contextLimit: norm.contextLimit,
                outputLimit: norm.outputLimit,
                effortLevels: norm.effortLevels,
                ultraTarget: norm.ultraTarget,
              });
            }
          }
        }

        const existingIds = new Set(providers.map((p) => p.id));
        const desktop = await findDesktopConfig();
        const desktopCandidates = desktop
          ? Object.entries(desktop.providers).map(([id, entry]) => {
              const v2 = convertRawToV2Config(entry);
              return {
                id,
                name: v2.name || id,
                protocol: detectProtocolFromPackage(v2.package),
                baseURL: v2.settings?.baseURL || "",
                modelCount: Object.keys(v2.models || {}).length,
                alreadyExists: existingIds.has(id),
              };
            })
          : [];

        return {
          configPath: filePath,
          configExists: exists,
          desktopPath: desktop ? desktop.filePath : null,
          desktopCandidates,
          providers,
          modelOverrides,
          lastError: null,
        };
      } catch (err) {
        return {
          configPath: path.join(configDir, "opencode.jsonc"),
          configExists: false,
          desktopPath: null,
          desktopCandidates: [],
          providers: [],
          modelOverrides: [],
          lastError: err instanceof Error ? err.message : String(err),
        };
      }
    },

    async saveProvider(input) {
      const id = slugifyId(input.id);
      if (!id) {
        return { ok: false, message: "Provider ID must contain letters or numbers.", importedCount: 0 };
      }

      const baseURL = normalizeBaseUrlForProtocol(input.baseURL, input.protocol);
      if (!baseURL || !/^https?:\/\//i.test(baseURL)) {
        return { ok: false, message: "Base URL must start with http:// or https://.", importedCount: 0 };
      }

      let parsedHeaders = undefined;
      if (String(input.headersJson || "").trim()) {
        try {
          const obj = JSON.parse(input.headersJson);
          if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
            return { ok: false, message: "Custom headers must be a JSON object.", importedCount: 0 };
          }
          parsedHeaders = Object.fromEntries(Object.entries(obj).map(([k, v]) => [String(k), String(v)]));
        } catch (err) {
          return {
            ok: false,
            message: `Invalid headers JSON: ${err instanceof Error ? err.message : String(err)}`,
            importedCount: 0,
          };
        }
      }

      let discovery = undefined;
      const discFormat = String(input.discoveryFormat || "").trim().toLowerCase();
      if (discFormat && discFormat !== "none") {
        if (!VALID_DISCOVERY_FORMATS.has(discFormat)) {
          return {
            ok: false,
            message: `Unsupported discovery format "${discFormat}". Use openai, openrouter, or litellm.`,
            importedCount: 0,
          };
        }
        discovery = { format: discFormat };
        const discPath = normalizeDiscoveryPath(input.discoveryPath);
        if (discPath) {
          if (!/^\/(?![/\\])[^\\\s]*$/.test(discPath)) {
            return {
              ok: false,
              message: "Discovery path must be a URL path starting with '/' (e.g. /v1/models).",
              importedCount: 0,
            };
          }
          discovery.path = discPath;
        }
      }

      const { filePath } = await resolveConfigFile();
      const cfg = await readConfigObject(filePath);
      const nextProviders = mergeRawProvidersV2(cfg);

      const lookupId = input.originalId || id;
      const existingRaw = nextProviders[lookupId] ? convertRawToV2Config(nextProviders[lookupId]) : null;
      if (input.originalId && input.originalId !== id) {
        delete nextProviders[input.originalId];
      }

      const pkg = resolvePackageName(input.protocol, input.customPkg);
      const settings = { ...(existingRaw?.settings || {}), baseURL };
      delete settings.apiKey;
      let env = undefined;

      if (input.authMode === "key") {
        const keyVal = String(input.apiKeyInput || "").trim();
        if (keyVal) {
          settings.apiKey = keyVal;
          const envRef = keyVal.match(/^\{env:([^}]+)\}$/);
          if (envRef) env = [envRef[1]];
        } else if (input.keepExistingKey && existingRaw?.settings?.apiKey) {
          settings.apiKey = existingRaw.settings.apiKey;
          if (existingRaw.env?.length) env = existingRaw.env;
        }
      } else if (input.authMode === "env") {
        const varName = String(input.envVar || "").trim();
        if (!varName) {
          return { ok: false, message: "Environment variable name is required in Env mode.", importedCount: 0 };
        }
        env = [varName];
        settings.apiKey = `{env:${varName}}`;
      }

      const modelsObj = {};
      for (const m of input.models || []) {
        const mid = String(m.id || "").trim();
        if (!mid) continue;
        const prevModel =
          existingRaw?.models && typeof existingRaw.models[mid] === "object" ? existingRaw.models[mid] : null;
        const rawProto = typeof m.protocol === "string" && m.protocol.trim() ? m.protocol.trim() : "inherit";
        let modelPkg = null;
        if (rawProto === "custom") {
          const customP = String(m.pkg || "").trim();
          if (customP) modelPkg = LEGACY_NPM_TO_V2[customP] || customP;
        } else if (rawProto !== "inherit") {
          modelPkg = resolvePackageName(rawProto, m.pkg || "");
        }
        const effectiveProtocol = rawProto && rawProto !== "inherit" ? rawProto : input.protocol;
        modelsObj[mid] = buildModelConfigEntry({
          name: String(m.name || "").trim() || mid,
          modelID: m.modelID && m.modelID.trim() && m.modelID.trim() !== mid ? m.modelID.trim() : null,
          contextLimit: m.contextLimit,
          outputLimit: m.outputLimit,
          modelPkg,
          effortLevels: m.effortLevels || [],
          ultraTarget: m.ultraTarget,
          effectiveProtocol,
          prevModel,
          omitName: false,
        });
      }

      const entry = {
        ...(existingRaw?.canonical ? { canonical: existingRaw.canonical } : {}),
        name: String(input.name || "").trim() || id,
        package: pkg,
        ...(env ? { env } : {}),
        ...(existingRaw?.compatibility ? { compatibility: existingRaw.compatibility } : {}),
        settings,
        ...(parsedHeaders && Object.keys(parsedHeaders).length > 0 ? { headers: parsedHeaders } : {}),
        ...(existingRaw?.body ? { body: existingRaw.body } : {}),
        ...(existingRaw?.identity ? { identity: existingRaw.identity } : {}),
        ...(discovery ? { discovery } : {}),
        models: modelsObj,
      };

      nextProviders[id] = entry;
      delete cfg.provider;
      cfg.providers = nextProviders;

      if (input.setAsDefaultModel) {
        const firstModel = Object.keys(modelsObj)[0];
        if (firstModel) cfg.model = `${id}/${firstModel}`;
      }

      await writeConfigObject(filePath, cfg);
      await reloadCatalogSoft();
      const modelCount = Object.keys(modelsObj).length;
      return {
        ok: true,
        message: discovery
          ? `Saved "${entry.name}" (${modelCount} model(s), discovery: ${discovery.format}).`
          : `Saved "${entry.name}" (${modelCount} model(s)).`,
        importedCount: 1,
      };
    },

    async deleteProvider({ id }) {
      const { filePath, exists } = await resolveConfigFile();
      if (!exists) return { ok: false, message: "No config file found.", importedCount: 0 };

      const cfg = await readConfigObject(filePath);
      const nextProviders = mergeRawProvidersV2(cfg);

      if (!(id in nextProviders)) {
        return { ok: false, message: `Provider "${id}" not found.`, importedCount: 0 };
      }

      const removedName = nextProviders[id]?.name || id;
      delete nextProviders[id];
      lastSyncByProvider.delete(id);
      delete cfg.provider;
      if (Object.keys(nextProviders).length > 0) {
        cfg.providers = nextProviders;
      } else {
        delete cfg.providers;
      }

      await writeConfigObject(filePath, cfg);
      await reloadCatalogSoft();
      return { ok: true, message: `Deleted "${removedName}".`, importedCount: 0 };
    },

    async importDesktop({ onlyMissing }) {
      const desktop = await findDesktopConfig();
      if (!desktop) {
        return { ok: false, message: "No providers found in Desktop/opencode.jsonc.", importedCount: 0 };
      }

      const { filePath } = await resolveConfigFile();
      const cfg = await readConfigObject(filePath);
      const nextProviders = mergeRawProvidersV2(cfg);

      let count = 0;
      for (const [id, entry] of Object.entries(desktop.providers)) {
        if (onlyMissing && id in nextProviders) continue;
        nextProviders[id] = convertRawToV2Config(entry);
        count++;
      }

      if (count === 0) {
        return { ok: true, message: "All Desktop providers are already imported.", importedCount: 0 };
      }

      delete cfg.provider;
      cfg.providers = nextProviders;
      await writeConfigObject(filePath, cfg);
      await reloadCatalogSoft();
      return {
        ok: true,
        message: `Imported ${count} provider(s) from Desktop config.`,
        importedCount: count,
      };
    },

    async importJson({ text, overwrite }) {
      let parsed;
      try {
        parsed = parseJsonc(String(text || ""));
      } catch (err) {
        return {
          ok: false,
          message: `Invalid JSON/JSONC: ${err instanceof Error ? err.message : String(err)}`,
          importedCount: 0,
        };
      }

      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { ok: false, message: "Pasted text must be a JSON object.", importedCount: 0 };
      }

      let rawMap = collectRawProviders(parsed);
      if (Object.keys(rawMap).length === 0) {
        const looksLikeProviderMap = Object.values(parsed).some(
          (v) =>
            v &&
            typeof v === "object" &&
            ("models" in v || "options" in v || "settings" in v || "npm" in v || "package" in v)
        );
        if (looksLikeProviderMap) rawMap = parsed;
      }

      const entries = Object.entries(rawMap);
      if (entries.length === 0) {
        return {
          ok: false,
          message: 'No providers found. Paste an object with "providers" or "provider".',
          importedCount: 0,
        };
      }

      const { filePath } = await resolveConfigFile();
      const cfg = await readConfigObject(filePath);
      const nextProviders = mergeRawProvidersV2(cfg);

      let count = 0;
      for (const [id, entry] of entries) {
        const cleanId = slugifyId(id);
        if (!cleanId) continue;
        if (!overwrite && cleanId in nextProviders) continue;
        nextProviders[cleanId] = convertRawToV2Config(entry);
        count++;
      }

      delete cfg.provider;
      cfg.providers = nextProviders;
      await writeConfigObject(filePath, cfg);
      await reloadCatalogSoft();
      return {
        ok: true,
        message: `Imported ${count} provider(s) into config.`,
        importedCount: count,
      };
    },

    async fetchModels(input) {
      return probeModelsEndpoint(input);
    },

    async listCatalogModels() {
      const { filePath, exists } = await resolveConfigFile();
      const cfg = exists ? await readConfigObject(filePath) : {};
      const rawMap = collectRawProviders(cfg);
      const customProviderIds = new Set(
        Object.entries(rawMap)
          .filter(([, e]) => isCustomProviderEntry(e))
          .map(([pid]) => pid)
      );

      let serverError = null;
      const providerNameMap = new Map();
      let liveModels = [];
      try {
        const [provRes, modRes] = await Promise.all([
          typeof ctx?.provider?.list === "function" ? ctx.provider.list().catch(() => []) : Promise.resolve([]),
          typeof ctx?.model?.list === "function" ? ctx.model.list() : Promise.resolve([]),
        ]);
        for (const p of unwrapList(provRes)) {
          if (p?.id) providerNameMap.set(p.id, p.name || p.id);
        }
        liveModels = unwrapList(modRes);
      } catch (err) {
        serverError = err instanceof Error ? err.message : String(err);
      }

      const combined = new Map();
      for (const m of liveModels) {
        const pid = String(m?.providerID || "").trim();
        const mid = String(m?.id || "").trim();
        if (!pid || !mid) continue;
        const norm = normalizeModelRecord(mid, m);
        const cfgProv = rawMap[pid];
        const cfgMod = cfgProv?.models && typeof cfgProv.models === "object" ? cfgProv.models[mid] : null;
        const cfgNorm = cfgMod ? normalizeModelRecord(mid, cfgMod) : null;
        const hasOverride = Boolean(
          cfgMod &&
            (!customProviderIds.has(pid) ||
              (cfgNorm && (cfgNorm.effortLevels.length > 0 || cfgNorm.contextLimit || cfgNorm.outputLimit)))
        );
        combined.set(`${pid}/${mid}`, {
          providerID: pid,
          providerName: providerNameMap.get(pid) || cfgProv?.name || pid,
          id: mid,
          name: String(m.name || mid),
          protocol: detectProtocolFromPackage(m.package),
          isCustomProvider: customProviderIds.has(pid),
          contextLimit: norm.contextLimit,
          outputLimit: norm.outputLimit,
          effortLevels: norm.effortLevels,
          hasOverride,
          overrideContextLimit: cfgNorm?.contextLimit ?? null,
          overrideOutputLimit: cfgNorm?.outputLimit ?? null,
          overrideEffortLevels: cfgNorm?.effortLevels ?? [],
          overrideUltraTarget: cfgNorm?.ultraTarget ?? null,
        });
      }

      for (const [pid, cfgProv] of Object.entries(rawMap)) {
        if (!cfgProv?.models || typeof cfgProv.models !== "object") continue;
        const isCustom = customProviderIds.has(pid);
        const provPkg = typeof cfgProv.package === "string" ? cfgProv.package : "";
        for (const [mid, cfgMod] of Object.entries(cfgProv.models)) {
          const key = `${pid}/${mid}`;
          if (combined.has(key)) continue;
          const norm = normalizeModelRecord(mid, cfgMod);
          const proto =
            norm.protocol && norm.protocol !== "inherit" ? norm.protocol : detectProtocolFromPackage(provPkg);
          combined.set(key, {
            providerID: pid,
            providerName: providerNameMap.get(pid) || cfgProv.name || pid,
            id: mid,
            name: norm.name || mid,
            protocol: proto,
            isCustomProvider: isCustom,
            contextLimit: norm.contextLimit,
            outputLimit: norm.outputLimit,
            effortLevels: norm.effortLevels,
            hasOverride: true,
            overrideContextLimit: norm.contextLimit,
            overrideOutputLimit: norm.outputLimit,
            overrideEffortLevels: norm.effortLevels,
            overrideUltraTarget: norm.ultraTarget,
          });
        }
      }

      const list = Array.from(combined.values()).sort((a, b) =>
        a.providerID !== b.providerID ? a.providerID.localeCompare(b.providerID) : a.id.localeCompare(b.id)
      );
      return { ok: !serverError || list.length > 0, error: serverError, models: list };
    },

    async saveModelOverride(input) {
      const pid = String(input.providerID || "").trim();
      const mid = String(input.modelID || "").trim();
      if (!pid || !mid) return { ok: false, message: "Provider ID and Model ID are required.", importedCount: 0 };

      const { filePath } = await resolveConfigFile();
      const cfg = await readConfigObject(filePath);
      const nextProviders = mergeRawProvidersV2(cfg);

      const existingProv = nextProviders[pid] && typeof nextProviders[pid] === "object" ? { ...nextProviders[pid] } : {};
      const isCustom = isCustomProviderEntry(existingProv);
      const existingModels =
        existingProv.models && typeof existingProv.models === "object" ? { ...existingProv.models } : {};
      const prevModel = existingModels[mid] && typeof existingModels[mid] === "object" ? existingModels[mid] : null;

      const built = buildModelConfigEntry({
        name: prevModel?.name || mid,
        modelID: prevModel?.modelID || null,
        contextLimit: input.contextLimit,
        outputLimit: input.outputLimit,
        modelPkg: prevModel?.package || null,
        effortLevels: input.effortLevels || [],
        ultraTarget: input.ultraTarget,
        effectiveProtocol: input.protocol || "openai-compatible",
        prevModel,
        omitName: !isCustom,
      });

      if (!isCustom && Object.keys(built).length === 0) {
        delete existingModels[mid];
        if (Object.keys(existingModels).length > 0) {
          nextProviders[pid] = { ...existingProv, models: existingModels };
        } else {
          delete nextProviders[pid];
        }
      } else {
        existingModels[mid] = built;
        nextProviders[pid] = { ...existingProv, models: existingModels };
      }

      delete cfg.provider;
      if (Object.keys(nextProviders).length > 0) cfg.providers = nextProviders;
      else delete cfg.providers;

      await writeConfigObject(filePath, cfg);
      await reloadCatalogSoft();
      return { ok: true, message: `Updated ${pid}/${mid}.`, importedCount: 1 };
    },

    async batchBoostModels(input) {
      const pid = String(input.providerID || "").trim();
      if (!pid || !Array.isArray(input.models) || input.models.length === 0) {
        return { ok: false, message: "No models selected to boost.", importedCount: 0 };
      }

      const { filePath } = await resolveConfigFile();
      const cfg = await readConfigObject(filePath);
      const nextProviders = mergeRawProvidersV2(cfg);

      const existingProv = nextProviders[pid] && typeof nextProviders[pid] === "object" ? { ...nextProviders[pid] } : {};
      const isCustom = isCustomProviderEntry(existingProv);
      const existingModels =
        existingProv.models && typeof existingProv.models === "object" ? { ...existingProv.models } : {};

      let count = 0;
      for (const item of input.models) {
        const mid = String(item.modelID || "").trim();
        if (!mid) continue;
        const prevModel = existingModels[mid] && typeof existingModels[mid] === "object" ? existingModels[mid] : null;
        const built = buildModelConfigEntry({
          name: prevModel?.name || mid,
          modelID: prevModel?.modelID || null,
          contextLimit:
            input.contextLimit !== undefined && input.contextLimit !== null
              ? input.contextLimit
              : prevModel?.limit?.context ?? null,
          outputLimit:
            input.outputLimit !== undefined && input.outputLimit !== null
              ? input.outputLimit
              : prevModel?.limit?.output ?? null,
          modelPkg: prevModel?.package || null,
          effortLevels: input.effortLevels || [],
          ultraTarget: input.ultraTarget,
          effectiveProtocol: item.protocol || "openai-compatible",
          prevModel,
          omitName: !isCustom,
        });
        if (!isCustom && Object.keys(built).length === 0) {
          delete existingModels[mid];
        } else {
          existingModels[mid] = built;
        }
        count++;
      }

      if (!isCustom && Object.keys(existingModels).length === 0) {
        delete nextProviders[pid];
      } else {
        nextProviders[pid] = { ...existingProv, models: existingModels };
      }

      delete cfg.provider;
      if (Object.keys(nextProviders).length > 0) cfg.providers = nextProviders;
      else delete cfg.providers;

      await writeConfigObject(filePath, cfg);
      await reloadCatalogSoft();
      return { ok: true, message: `Boosted ${count} model(s) in "${pid}".`, importedCount: count };
    },

    async resetModelOverride({ providerID, modelID }) {
      const pid = String(providerID || "").trim();
      const mid = String(modelID || "").trim();
      if (!pid || !mid) return { ok: false, message: "Invalid model identifier.", importedCount: 0 };

      const { filePath, exists } = await resolveConfigFile();
      if (!exists) return { ok: true, message: "Already at default.", importedCount: 0 };
      const cfg = await readConfigObject(filePath);
      const nextProviders = mergeRawProvidersV2(cfg);

      const existingProv = nextProviders[pid];
      if (!existingProv || typeof existingProv !== "object" || !existingProv.models || !(mid in existingProv.models)) {
        return { ok: true, message: "No override found.", importedCount: 0 };
      }

      const isCustom = isCustomProviderEntry(existingProv);
      const existingModels = { ...existingProv.models };
      if (!isCustom) {
        delete existingModels[mid];
        if (Object.keys(existingModels).length > 0) {
          nextProviders[pid] = { ...existingProv, models: existingModels };
        } else {
          delete nextProviders[pid];
        }
      } else {
        const prev = existingModels[mid];
        existingModels[mid] = {
          name: prev?.name || mid,
          ...(prev?.modelID ? { modelID: prev.modelID } : {}),
          ...(prev?.package ? { package: prev.package } : {}),
        };
        nextProviders[pid] = { ...existingProv, models: existingModels };
      }

      delete cfg.provider;
      if (Object.keys(nextProviders).length > 0) cfg.providers = nextProviders;
      else delete cfg.providers;

      await writeConfigObject(filePath, cfg);
      await reloadCatalogSoft();
      return { ok: true, message: `Reset ${pid}/${mid} to default.`, importedCount: 1 };
    },

    async reloadServer() {
      const ok = await reloadCatalogSoft();
      return ok
        ? { ok: true, message: "OpenCode provider catalog reloaded.", importedCount: 0 }
        : { ok: false, message: "Reload failed on server.", importedCount: 0 };
    },

    async syncProviderModels({ providerId }) {
      const checkedAt = Date.now();
      const { filePath, exists } = await resolveConfigFile();
      const cfg = exists ? await readConfigObject(filePath) : {};
      const rawMap = collectRawProviders(cfg);
      const targetId = providerId && typeof providerId === "string" && providerId.trim() ? providerId.trim() : null;

      const entries = Object.entries(rawMap).filter(([id, entry]) => {
        if (!isCustomProviderEntry(entry)) return false;
        if (targetId && id !== targetId) return false;
        return true;
      });

      const reports = await Promise.all(
        entries.map(async ([id, rawEntry]) => {
          const view = toProviderView(id, rawEntry, new Set());
          const probe = await probeModelsEndpoint({
            existingId: id,
            baseURL: view.baseURL,
            protocol: view.protocol,
            authMode: view.authMode,
            apiKeyInput: "",
            envVar: view.envVar,
            headersJson: view.headersJson,
          });

          if (!probe.ok) {
            lastSyncByProvider.set(id, {
              checkedAt,
              ok: false,
              status: probe.status,
              latencyMs: probe.latencyMs,
              error: probe.error || "Check failed",
              addedCount: 0,
              removedCount: 0,
              changedLimitsCount: 0,
              liveCount: 0,
            });
            return {
              providerId: id,
              providerName: view.name,
              ok: false,
              url: probe.url,
              status: probe.status,
              latencyMs: probe.latencyMs,
              checkedAt,
              error: probe.error || "Check failed",
              liveCount: 0,
              configuredCount: view.models.length,
              added: [],
              removed: [],
              changedLimits: [],
            };
          }

          const diff = computeSyncDiff(view.models, probe.models);
          lastSyncByProvider.set(id, {
            checkedAt,
            ok: true,
            status: probe.status,
            latencyMs: probe.latencyMs,
            error: null,
            addedCount: diff.added.length,
            removedCount: diff.removed.length,
            changedLimitsCount: diff.changedLimits.length,
            liveCount: probe.models.length,
          });

          return {
            providerId: id,
            providerName: view.name,
            ok: true,
            url: probe.url,
            status: probe.status,
            latencyMs: probe.latencyMs,
            checkedAt,
            error: null,
            liveCount: probe.models.length,
            configuredCount: view.models.length,
            added: diff.added,
            removed: diff.removed,
            changedLimits: diff.changedLimits,
          };
        })
      );

      reports.sort((a, b) => a.providerName.localeCompare(b.providerName));

      let totalNew = 0;
      let totalRemoved = 0;
      let totalChangedLimits = 0;
      for (const r of reports) {
        totalNew += r.added.length;
        totalRemoved += r.removed.length;
        totalChangedLimits += r.changedLimits.length;
      }

      return {
        checkedAt,
        totalNew,
        totalRemoved,
        totalChangedLimits,
        reports,
      };
    },

    async applyModelSync(input) {
      const pid = String(input.providerId || "").trim();
      if (!pid) {
        return { ok: false, message: "Provider ID is required.", importedCount: 0 };
      }

      const { filePath, exists } = await resolveConfigFile();
      if (!exists) {
        return { ok: false, message: "No config file found.", importedCount: 0 };
      }

      const cfg = await readConfigObject(filePath);
      const nextProviders = mergeRawProvidersV2(cfg);
      const rawProv = nextProviders[pid];
      if (!rawProv || typeof rawProv !== "object") {
        return { ok: false, message: `Provider "${pid}" not found.`, importedCount: 0 };
      }

      const v2 = convertRawToV2Config(rawProv);
      const effectiveProtocol = detectProtocolFromPackage(v2.package);
      const modelsObj = { ...(v2.models || {}) };

      let addedCount = 0;
      let removedCount = 0;
      let updatedCount = 0;

      for (const dm of input.addModels || []) {
        const mid = String(dm?.id || "").trim();
        if (!mid || mid in modelsObj) continue;
        const ctxLim =
          typeof dm.contextLimit === "number" && dm.contextLimit > 0
            ? dm.contextLimit
            : typeof input.defaultContextLimit === "number" && input.defaultContextLimit > 0
              ? input.defaultContextLimit
              : null;
        const outLim =
          typeof dm.outputLimit === "number" && dm.outputLimit > 0
            ? dm.outputLimit
            : typeof input.defaultOutputLimit === "number" && input.defaultOutputLimit > 0
              ? input.defaultOutputLimit
              : null;
        modelsObj[mid] = buildModelConfigEntry({
          name: String(dm.name || "").trim() || mid,
          modelID: null,
          contextLimit: ctxLim,
          outputLimit: outLim,
          modelPkg: null,
          effortLevels: input.defaultEffortLevels || [],
          ultraTarget: input.defaultUltraTarget,
          effectiveProtocol,
          prevModel: null,
          omitName: false,
        });
        addedCount++;
      }

      for (const rid of input.removeIds || []) {
        const cleanId = String(rid || "").trim();
        if (cleanId && cleanId in modelsObj) {
          delete modelsObj[cleanId];
          removedCount++;
        }
      }

      for (const upd of input.updateLimits || []) {
        const mid = String(upd?.id || "").trim();
        if (!mid || !(mid in modelsObj)) continue;
        const prev = modelsObj[mid] && typeof modelsObj[mid] === "object" ? { ...modelsObj[mid] } : {};
        const nextLimit = prev.limit && typeof prev.limit === "object" ? { ...prev.limit } : {};
        if (typeof upd.contextLimit === "number" && upd.contextLimit > 0) {
          nextLimit.context = Math.trunc(upd.contextLimit);
        }
        if (typeof upd.outputLimit === "number" && upd.outputLimit > 0) {
          nextLimit.output = Math.trunc(upd.outputLimit);
        }
        if (Object.keys(nextLimit).length > 0) {
          prev.limit = nextLimit;
        }
        modelsObj[mid] = prev;
        updatedCount++;
      }

      if (addedCount === 0 && removedCount === 0 && updatedCount === 0) {
        return { ok: true, message: "No sync changes selected.", importedCount: 0 };
      }

      v2.models = modelsObj;
      nextProviders[pid] = v2;
      delete cfg.provider;
      cfg.providers = nextProviders;

      // Update cached sync counts so Settings card badges immediately reflect the sync
      const prevSync = lastSyncByProvider.get(pid);
      if (prevSync && prevSync.ok) {
        lastSyncByProvider.set(pid, {
          ...prevSync,
          addedCount: Math.max(0, prevSync.addedCount - addedCount),
          removedCount: Math.max(0, prevSync.removedCount - removedCount),
          changedLimitsCount: Math.max(0, prevSync.changedLimitsCount - updatedCount),
        });
      }

      await writeConfigObject(filePath, cfg);
      await reloadCatalogSoft();

      const parts = [];
      if (addedCount > 0) parts.push(`+${addedCount} added`);
      if (removedCount > 0) parts.push(`-${removedCount} removed`);
      if (updatedCount > 0) parts.push(`~${updatedCount} limits updated`);
      return {
        ok: true,
        message: `Synced "${v2.name}": ${parts.join(", ")}.`,
        importedCount: addedCount,
      };
    },
  };
}

export default {
  id: "custom-provider",
  async setup(ctx) {
    const handlers = createHandlers(ctx);
    const registration = await ctx.rpc.register(CustomProviderRpc, handlers);
    return () => {
      if (typeof registration?.dispose === "function") {
        return registration.dispose();
      }
      if (typeof registration === "function") {
        return registration();
      }
    };
  },
};

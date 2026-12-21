<div align="center">

# OpenCode Custom Provider

**إضافة وأداة تثبيت حديثة لـ OpenCode v2.6+ (Rune / Psychoscript) لإدارة الـ Custom Providers، مزامنة موديلات البوابة، وتعديل حدود الموديلات ومستويات التفكير.**

**A zero-dependency plugin & modern GUI installer for OpenCode v2.6+ (Rune / Psychoscript) to manage custom AI providers, diff & sync gateway models, and boost model limits and reasoning efforts.**

<p>
  <a href="#ar"><strong>🇸🇦 العربية</strong></a>
  &nbsp;·&nbsp;
  <a href="#en"><strong>🇺🇸 English</strong></a>
</p>

<!-- Project & Compatibility Badges -->
<p>
  <img src="https://img.shields.io/badge/Version-2.1.0-2563EB?style=for-the-badge" alt="Version 2.1.0" />
  <img src="https://img.shields.io/badge/OpenCode-v2.6%2B%20(Rune)-111827?style=for-the-badge" alt="OpenCode v2.6+ (Rune)" />
  <img src="https://img.shields.io/badge/Contract-1.22-7C3AED?style=for-the-badge" alt="Contract 1.22" />
  <img src="https://img.shields.io/badge/Dependencies-Zero-0D9488?style=for-the-badge" alt="Zero Dependencies" />
  <img src="https://img.shields.io/badge/License-MIT-16A34A?style=for-the-badge" alt="MIT License" />
</p>

<!-- Languages, Runtime & UI Stack -->
<p>
  <img src="https://img.shields.io/badge/JavaScript-ESM%20%26%20CJS-F7DF1E?style=flat-square&logo=javascript&logoColor=111827" alt="JavaScript (ESM & CJS)" />
  <img src="https://img.shields.io/badge/Node.js-Built--ins%20%26%20Fetch-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js Built-ins & Fetch API" />
  <img src="https://img.shields.io/badge/Psychoscript-%40opencode%2Fplugin%20%26%20ui-6D28D9?style=flat-square" alt="Psychoscript" />
  <img src="https://img.shields.io/badge/RPC-JSON%20Schema%20(13%20methods)-0284C7?style=flat-square&logo=json&logoColor=white" alt="JSON Schema RPC" />
  <img src="https://img.shields.io/badge/JSONC-opencode.jsonc-475569?style=flat-square&logo=json&logoColor=white" alt="JSONC" />
  <img src="https://img.shields.io/badge/TOML-plugin.toml-9C4121?style=flat-square&logo=toml&logoColor=white" alt="TOML" />
  <img src="https://img.shields.io/badge/SVG-Custom%20Icon-FFB13B?style=flat-square&logo=svg&logoColor=111827" alt="SVG" />
</p>

<!-- Installers & Platforms -->
<p>
  <img src="https://img.shields.io/badge/PowerShell-5.1%2B-5391FE?style=flat-square" alt="PowerShell 5.1+" />
  <img src="https://img.shields.io/badge/WPF%20%2F%20XAML-Dark%20Mode%20GUI-512BD4?style=flat-square" alt="WPF / XAML Dark Mode GUI" />
  <img src="https://img.shields.io/badge/Windows-Batch%20%26%20GUI-0078D4?style=flat-square" alt="Windows" />
  <img src="https://img.shields.io/badge/macOS-Bash%20%26%20osascript-000000?style=flat-square&logo=apple&logoColor=white" alt="macOS" />
  <img src="https://img.shields.io/badge/Linux-Bash%20%2F%20Zenity%20%2F%20KDialog-FCC624?style=flat-square&logo=linux&logoColor=111827" alt="Linux" />
</p>

<!-- Supported AI Protocols & Gateways -->
<p>
  <img src="https://img.shields.io/badge/OpenAI-Compatible%20%26%20Responses-412991?style=flat-square&logo=openai&logoColor=white" alt="OpenAI Compatible & Responses API" />
  <img src="https://img.shields.io/badge/Anthropic-Official%20%26%20Compatible-D97757?style=flat-square&logo=anthropic&logoColor=white" alt="Anthropic" />
  <img src="https://img.shields.io/badge/Google-Gemini-4285F4?style=flat-square&logo=googlegemini&logoColor=white" alt="Google Gemini" />
  <img src="https://img.shields.io/badge/OpenRouter%20%2F%20Bifrost-Discovery-6467F2?style=flat-square&logo=openrouter&logoColor=white" alt="OpenRouter / Bifrost" />
  <img src="https://img.shields.io/badge/LiteLLM-%2Fv1%2Fmodel%2Finfo-0F766E?style=flat-square" alt="LiteLLM" />
  <img src="https://img.shields.io/badge/Ollama%20%2F%20LM%20Studio-No%20Auth-18181B?style=flat-square&logo=ollama&logoColor=white" alt="Ollama & LM Studio" />
</p>

</div>

---

<a id="ar"></a>

## 🇸🇦 العربية

### نظرة عامة

**OpenCode Custom Provider** عبارة عن بلاجن متكامل لـ **OpenCode v2.6+** (مبني على **Rune + Psychoscript + Server RPC** بـ Contract `1.22` وبدون أي `node_modules` أو خطوة Build) مع واجهة تثبيت حديثة داكنة لنظام ويندوز وسكربتات تثبيت لـ macOS و Linux.

تسمح لك الإضافة بـ:
- إضافة وتعديل وحذف واستيراد الـ Custom Providers (`OpenAI-Compatible`, `Responses API`, `Anthropic-Compatible`, `Anthropic`, `OpenAI`, `Gemini`, `Ollama`, `LM Studio`، أو أي Package مخصص).
- **مراقبة ومزامنة موديلات البوابة تلقائيًا (Gateway Model Sync & Diff)**.
- تعديل **Context Limit** و **Output Limit** ومستويات التفكير (**Reasoning Efforts**) لأي موديل مخصص أو مدمج.
- حفظ الإعدادات مباشرة في `opencode.jsonc` لتكون متزامنة عبر **Desktop و Web و CLI و TUI و Remote Servers**.

### المميزات الرئيسية في v2.1.0

1. **مراقبة ومزامنة موديلات البوابة (Gateway Model Sync & Diff):**
   - زر **Sync** لكل بروفايدر، وزر **Check Gateways** لفحص جميع البروفايدرات دفعة واحدة، بالإضافة لأمر **`/custom-provider-sync`** من داخل الشات.
   - شارات حالة مباشرة على كارت كل بروفايدر (`In sync · 38ms`، `+3 new`، `-2 missing`، `~1 limits`، `Sync Failed`) وبانر تنبيه تلقائي عند وجود تحديثات.
   - نافذة **Diff & Sync** تقسم التغييرات إلى 3 أقسام:
     - **New on Gateway (`+N`)** — محددة تلقائيًا للإضافة السريعة مع إمكانية ضبط قيم افتراضية للـ Context / Output / Efforts.
     - **Missing on Gateway (`-N`)** — غير محددة افتراضيًا لحمايتك من الحذف بالخطأ.
     - **Updated Limits (`~N`)** — تعرض الفرق (`old → new`) قبل تطبيق التحديث.

2. **تعزيز وتعديل الموديلات (Model Boost & Overrides):**
   - تعديل فردي أو جماعي (`batchBoostModels`) لقيم **Context Limit** (`128K`, `200K`, `400K`, `1M`) و **Output Limit** (`16K`, `32K`, `64K`, `128K`).
   - فتح وتخصيص مستويات التفكير: `none` · `minimal` · `low` · `medium` · `high` · `xhigh` · `max` · `ultra` (مع تحويل `ultra` تلقائيًا إلى `max` أو `xhigh` أو `ultra` حسب اختيارك).
   - استيراد الإعدادات من Desktop أو من JSON/JSONC خام، مع تحويل تلقائي لحزم `@ai-sdk/*` القديمة إلى صيغة `@opencode/ai/providers/*` الحديثة.

3. **واجهة تثبيت حديثة داكنة (`installer-gui.ps1`):**
   - مبنية بـ **PowerShell + WPF / XAML** بدون إطار تقليدي (Frameless Rounded Window + Custom Titlebar + Drop Shadow).
   - 3 كروت حالة حيّة: **OpenCode Host** · **Plugin Status** · **Runtime Process**.
   - تنقل سلس (Pill Segmented Navigation) بين **`1. Install Plugin`** و **`2. Direct Setup`** و **`3. What's New`**.
   - شريط تقدّم (**Progress Bar**) وقائمة خطوات مرئية (**3-Step Checklist**) تتحول إلى ✓ أخضر أثناء التثبيت، مع تصميم داكن مخصص للـ Dropdowns و Checkboxes و Scrollbars.
   - تنظيف تلقائي لأي ملف قديم (`gui-experimental.cjs`) وفك الحظر (`Unblock-File`) والتحقق من سلامة النسخ.

4. **متوافق بالكامل مع OpenCode v2.6.6+ (Rune / Psychoscript):**
   - خالٍ تمامًا من التبعيات الخارجية (`Zero dependencies`) وبدون أي Build Step.
   - يدعم استكشاف الموديلات (**Gateway Model Discovery**): `openai` (`/models`) و `openrouter` / Bifrost (مع الحدود) و `litellm` (`/v1/model/info`).
   - يعمل على **OpenCode Desktop (Rune) و Web و CLI/TUI و Remote Servers**.

### التقنيات المستخدمة

| الفئة | التقنيات والأدوات |
| --- | --- |
| **بيئة الإضافة** | OpenCode v2.6+ (Rune), Psychoscript (`@opencode/plugin`, `@opencode/ui`), Contract `1.22` |
| **الباك-إند والمنطق** | JavaScript (ES Modules), Node.js built-ins (`node:fs`, `node:fs/promises`, `node:os`, `node:path`), Native `fetch` + `AbortSignal.timeout` |
| **واجهة البلاجن** | JavaScript (CommonJS / Psychoscript), SVG Icon |
| **التواصل والإعدادات** | Shared JSON Schema RPC (`13` method), TOML (`plugin.toml`), Custom JSONC parser (`opencode.jsonc`) |
| **مثبّت ويندوز** | PowerShell 5.1+, WPF / XAML (`PresentationFramework`, `PresentationCore`, `WindowsBase`, `System.Windows.Forms`), Windows Batch (`.bat`), TLS 1.2 / 1.3 |
| **مثبّت ماك ولينكس** | Bash (`set -euo pipefail`), `osascript` (macOS), `zenity` / `kdialog` (Linux X11 / Wayland) |
| **بروتوكولات الذكاء الاصطناعي** | `openai-compatible`, `openai-compatible/responses`, `anthropic-compatible`, `anthropic`, `openai`, `openai/chat`, `openai/responses`, `google` (Gemini)، وأي Custom Package |
| **اكتشاف الموديلات والمصادقة** | OpenAI `/models`, OpenRouter / Bifrost, LiteLLM `/v1/model/info`, API Key, `{env:VAR}`, No Auth (Ollama / LM Studio) |

### البروتوكولات والتحويل التلقائي للحزم القديمة

تدعم الإضافة البروتوكولات الجاهزة التالية مع تحويل تلقائي لحزم `@ai-sdk/*` القديمة عند الاستيراد:
- **OpenAI:** `openai`, `openai-chat`, `openai-responses`, `openai-compatible`, `openai-compatible-responses`
- **Anthropic:** `anthropic`, `anthropic-compatible`
- **Google:** `google` (Gemini)
- **محلي بدون مفتاح (No Auth):** Ollama, LM Studio
- **تحويل تلقائي (Legacy `@ai-sdk/*` → `@opencode/ai/providers/*`):** Vertex, OpenRouter, Groq, Mistral, xAI, Cerebras, DeepInfra, TogetherAI, Alibaba, Cohere

### طريقة التثبيت والتشغيل

#### ويندوز (Windows — Modern GUI)
1. فك ضغط الملف المضغوط (**Extract All...**) إذا كان الملف بصيغة `.zip`.
2. اضغط مرتين على **`Install-Windows.bat`**.
3. اضغط على **`Install / Update Plugin`**.
4. **عند أول تشغيل لـ OpenCode v2.6+:** وافق على رسالة الصلاحية:
   > **Enable plugin "Custom Providers"?** (الصلاحية المطلوبة: `server-write`)
5. افتح **`Settings -> Custom Providers`** أو اكتب **`/custom-provider`** أو **`/custom-provider-sync`** في الشات.

> للإصدارات الأقدم من `v2.6.0` استخدم تبويب **`2. Direct Setup`** داخل المثبّت، وللترمينال أو الأتمتة:
> ```powershell
> .\install.ps1 -ConfigDir "D:\custom\.config\opencode" -Quiet -RestartOpenCode
> # أو عبر ملف الـ bat
> Install-Windows.bat -ConfigDir "D:\custom\.config\opencode" -Quiet
> ```
> لإلغاء التثبيت: شغّل **`Uninstall-Windows.bat`** (يفتح الواجهة الرسومية عند الضغط المزدوج) أو نفّذ `.\install.ps1 -Uninstall`.

#### ماك أو لينكس (macOS / Linux)
```bash
bash install.sh
```
خيارات إضافية:
```bash
bash install.sh --cli                  # التشغيل في الترمينال فقط بدون نافذة رسومية
bash install.sh --config-dir <path>    # تحديد مسار إعدادات OpenCode مخصص
bash install.sh --quiet                # مخرجات مختصرة (يفعّل --cli تلقائيًا)
bash install.sh --uninstall            # إلغاء تثبيت الإضافة
```
*(يفتح السكربت نافذة رسومية تلقائيًا عبر `osascript` على macOS أو `zenity` / `kdialog` على Linux Desktop).*

### الأوامر وواجهة RPC

- **أوامر الشات (Slash Commands):**
  - `/custom-provider` — يفتح صفحة `Settings -> Custom Providers`.
  - `/custom-provider-sync` — يفحص بوابات البروفايدرات ويعرض التحديثات المتاحة للمزامنة.
- **عناصر البحث في الإعدادات:** `Configured Custom Providers` · `Gateway Model Sync & Diff` · `Built-in & Connected Model Boost` · `Configuration Storage`
- **دوال الـ RPC (`13` دالة في `plugin/rpc.js`):**
  `getState`, `saveProvider`, `deleteProvider`, `importDesktop`, `importJson`, `listCatalogModels`, `saveModelOverride`, `batchBoostModels`, `resetModelOverride`, `fetchModels`, `reloadServer`, `syncProviderModels`, `applyModelSync`

---

<a id="en"></a>

## 🇺🇸 English

### Overview

**OpenCode Custom Provider** is a zero-dependency plugin for **OpenCode v2.6+** (built on **Rune + Psychoscript + Server RPC**, Contract `1.22`) paired with a modern dark-mode WPF GUI installer for Windows and Bash installers with native GUI prompts for macOS and Linux.

It lets you:
- Add, edit, delete, and import custom AI providers (`OpenAI-Compatible`, `Responses API`, `Anthropic-Compatible`, `Anthropic`, `OpenAI`, `Gemini`, `Ollama`, `LM Studio`, or any custom package).
- **Monitor and selectively sync gateway models (Diff & Sync)**.
- Override **Context Limit**, **Output Limit**, and **Reasoning Efforts** on custom, built-in, and connected models.
- Persist changes directly to `opencode.jsonc`, keeping configuration synchronized across **Desktop, Web, CLI, TUI, and Remote Servers**.

### Key Features in v2.1.0

1. **Gateway Model Sync & Diff:**
   - Per-provider **Sync** button, global **Check Gateways** scan, and the **`/custom-provider-sync`** chat slash command.
   - Live status badges on every provider card (`In sync · 38ms`, `+3 new`, `-2 missing`, `~1 limits`, `Sync Failed`) plus an automatic update banner.
   - **Diff & Sync** modal organized into three sections:
     - **New on Gateway (`+N`)** — pre-selected for quick addition with configurable default Context/Output/Effort settings.
     - **Missing on Gateway (`-N`)** — unchecked by default to prevent accidental deletion.
     - **Updated Limits (`~N`)** — shows the exact diff (`old → new`) before applying updates.

2. **Model Boost & Overrides:**
   - Single or batch editing (`batchBoostModels`) for **Context Limit** (`128K`, `200K`, `400K`, `1M`) and **Output Limit** (`16K`, `32K`, `64K`, `128K`).
   - Customize reasoning effort levels: `none` · `minimal` · `low` · `medium` · `high` · `xhigh` · `max` · `ultra` (with configurable `ultra` target mapping to `max`, `xhigh`, or `ultra`).
   - Import from existing Desktop config or raw JSON/JSONC, with automatic migration of legacy `@ai-sdk/*` packages to `@opencode/ai/providers/*`.

3. **Modern Dark-Mode GUI Installer (`installer-gui.ps1`):**
   - Built with **PowerShell + WPF / XAML** featuring a frameless rounded window, custom titlebar, and drop shadow.
   - 3 live status cards: **OpenCode Host** · **Plugin Status** · **Runtime Process**.
   - Pill-segmented navigation across **`1. Install Plugin`**, **`2. Direct Setup`**, and **`3. What's New`**.
   - Animated **Progress Bar** + **3-Step Checklist** (turns green ✓ during installation) with custom dark-styled dropdowns, checkboxes, and scrollbars.
   - Automatically removes legacy Electron bundle (`gui-experimental.cjs`), unblocks copied files (`Unblock-File`), and verifies copy integrity.

4. **Fully Compatible with OpenCode v2.6.6+ (Rune / Psychoscript):**
   - Pure multi-file architecture with **zero `node_modules`** and **no build step**.
   - Built-in **Gateway Model Discovery** formats: `openai` (`/models`), `openrouter` / Bifrost (with limits), and `litellm` (`/v1/model/info`).
   - Works seamlessly on **OpenCode Desktop (Rune), Web, CLI/TUI, and Remote Servers**.

### Tech Stack

| Layer | Technologies Used |
| --- | --- |
| **Plugin Platform** | OpenCode v2.6+ (Rune), Psychoscript (`@opencode/plugin`, `@opencode/ui`), Contract `1.22` |
| **Server Plugin** | JavaScript (ES Modules), Node.js built-ins (`node:fs`, `node:fs/promises`, `node:os`, `node:path`), Native `fetch` + `AbortSignal.timeout` |
| **GUI Plugin** | JavaScript (CommonJS / Psychoscript), SVG Icon |
| **Contract & Config** | Shared JSON Schema RPC (`13` methods), TOML (`plugin.toml`), Custom JSONC parser (`opencode.jsonc`) |
| **Windows Installer** | PowerShell 5.1+, WPF / XAML (`PresentationFramework`, `PresentationCore`, `WindowsBase`, `System.Windows.Forms`), Windows Batch (`.bat`), TLS 1.2 / 1.3 |
| **macOS / Linux Installer** | Bash (`set -euo pipefail`), `osascript` (macOS), `zenity` / `kdialog` (Linux X11 / Wayland) |
| **AI Protocols** | `openai-compatible`, `openai-compatible/responses`, `anthropic-compatible`, `anthropic`, `openai`, `openai/chat`, `openai/responses`, `google` (Gemini), or any custom package |
| **Discovery & Auth** | OpenAI `/models`, OpenRouter / Bifrost, LiteLLM `/v1/model/info`, API Key, `{env:VAR}`, No Auth (Ollama / LM Studio) |

### Supported Protocols & Legacy Migration

- **OpenAI:** `openai`, `openai-chat`, `openai-responses`, `openai-compatible`, `openai-compatible-responses`
- **Anthropic:** `anthropic`, `anthropic-compatible`
- **Google:** `google` (Gemini)
- **Local / No Auth:** Ollama, LM Studio
- **Auto-migrated legacy `@ai-sdk/*` packages:** Vertex, OpenRouter, Groq, Mistral, xAI, Cerebras, DeepInfra, TogetherAI, Alibaba, Cohere

### Installation & Usage

#### Windows (Modern GUI)
1. If downloaded as a `.zip`, right-click and choose **Extract All...** first.
2. Double-click **`Install-Windows.bat`**.
3. Click **`Install / Update Plugin`**.
4. **On first launch in OpenCode v2.6+:** approve the permission prompt:
   > **Enable plugin "Custom Providers"?** (capability: `server-write`)
5. Open **`Settings -> Custom Providers`**, or run **`/custom-provider`** or **`/custom-provider-sync`** in chat.

> For OpenCode versions older than `v2.6.0`, use the **`2. Direct Setup`** tab. For CLI / automation:
> ```powershell
> .\install.ps1 -ConfigDir "D:\custom\.config\opencode" -Quiet -RestartOpenCode
> # or via batch wrapper
> Install-Windows.bat -ConfigDir "D:\custom\.config\opencode" -Quiet
> ```
> To uninstall, run **`Uninstall-Windows.bat`** (opens the GUI when double-clicked) or `.\install.ps1 -Uninstall`.

#### macOS / Linux
```bash
bash install.sh
```
Additional flags:
```bash
bash install.sh --cli                  # Force terminal mode (no GUI prompt)
bash install.sh --config-dir <path>    # Override OpenCode config directory
bash install.sh --quiet                # Minimal output (implies --cli)
bash install.sh --uninstall            # Remove the installed plugin
```
*(Automatically opens a native dialog via `osascript` on macOS or `zenity` / `kdialog` on Linux desktop).*

### Slash Commands & RPC Contract

- **Slash Commands:**
  - `/custom-provider` — Opens `Settings -> Custom Providers`.
  - `/custom-provider-sync` — Scans configured provider gateways and surfaces diffs for syncing.
- **Settings Search Entries:** `Configured Custom Providers` · `Gateway Model Sync & Diff` · `Built-in & Connected Model Boost` · `Configuration Storage`
- **RPC Methods (`13` defined in `plugin/rpc.js`):**
  `getState`, `saveProvider`, `deleteProvider`, `importDesktop`, `importJson`, `listCatalogModels`, `saveModelOverride`, `batchBoostModels`, `resetModelOverride`, `fetchModels`, `reloadServer`, `syncProviderModels`, `applyModelSync`

---

## Project Structure / هيكل المشروع

```text
opencode-custom-provider/
├── Install-Windows.bat         # Windows launcher (GUI by default, CLI with args)
├── Uninstall-Windows.bat       # Windows uninstaller launcher
├── installer-gui.ps1           # Modern Dark-Mode WPF/XAML GUI installer & configurator
├── install.ps1                 # PowerShell CLI installer / uninstaller
├── install.sh                  # macOS / Linux installer (osascript / zenity / kdialog / CLI)
├── README.md                   # Bilingual documentation (Arabic & English)
└── plugin/
    ├── package.json            # Zero-dependency ESM package manifest (v2.1.0)
    ├── index.js                # Server plugin (config I/O, JSONC parser, /models fetch, Diff & Sync RPC)
    ├── rpc.js                  # Shared JSON Schema RPC contract (13 methods)
    └── gui/
        ├── plugin.toml         # Psychoscript manifest (contract 1.22, capability: server-write)
        ├── init.js             # Window UI half (Settings, Editor, Model Boost, Model Sync)
        └── icons/
            └── providers.svg   # Settings navigation icon
```

---

## License / الترخيص

Released under the **MIT License** (declared in `plugin/gui/plugin.toml`).

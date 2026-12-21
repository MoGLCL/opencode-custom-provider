# OpenCode Custom Provider — Plugin v2.1.0 (v2.6+ Rune / Psychoscript) & Modern GUI Installer

أداة وبلاجن لـ **OpenCode v2.6+** (مبني على **Rune + Psychoscript + Server RPC** بـ Contract `1.22`) لإضافة وإدارة الـ Custom Providers (`OpenAI-Compatible`, `Responses API`, `Anthropic-Compatible`, `Anthropic`, `OpenAI`, `Gemini`, `Ollama`, `LM Studio`, وأي Package مخصص) مع **مراقبة ومزامنة تلقائية لموديلات البوابة (Diff & Sync New Models)** وتعديل **Context Limit** و **Output Limit** ومستويات التفكير (**`none` · `minimal` · `low` · `medium` · `high` · `xhigh` · `max` · `ultra`**).

---

## المميزات الجديدة في v2.1.0
1. **مراقبة ومزامنة موديلات البوابة (Gateway Model Sync & Diff):**
   - زر **Sync** على كل بروفايدر وزر **Check Gateways** لفحص كل البروفايدرات دفعة واحدة (وأمر **`/custom-provider-sync`** من الشات).
   - شارات حالة مباشرة على كارت كل بروفايدر (`In sync · 38ms`, `+3 new`, `-2 missing`, `~1 limits`, `Sync Failed`) وبانر تنبيه تلقائي عند وجود تحديثات.
   - نافذة **Diff & Sync** تقسم التغييرات إلى:
     - **New on Gateway (`+N`)** — محددة تلقائيًا للإضافة السريعة مع اختيار Context/Output/Efforts افتراضية.
     - **Missing on Gateway (`-N`)** — غير محددة افتراضيًا لحمايتك من الحذف بالخطأ.
     - **Updated Limits (`~N`)** — تعرض الفرق (`old → new`) قبل التحديث.
2. **واجهة تثبيت حديثة بالكامل (`installer-gui.ps1`):**
   - نافذة داكنة حديثة بدون إطار تقليدي (Frameless Rounded Window + Custom Titlebar + Drop Shadow).
   - 3 كروت حالة حيّة (**OpenCode Host** · **Plugin Status** · **Runtime Process**).
   - تنقل بـ Pill Segmented Navigation بين **`1. Install Plugin`** و **`2. Direct Setup`** و **`3. What's New`**.
   - شريط تقدّم **Progress Bar** + قائمة خطوات مرئية (**3-Step Checklist**) تتحول إلى ✓ أخضر أثناء التثبيت، وتصميم مخصص داكن لكل الـ Dropdowns و Checkboxes و Scrollbars.
3. **متوافق بالكامل مع OpenCode v2.6.6+ (Rune / Psychoscript):**
   - متعدد الأجزاء بدون أي `node_modules` أو Build Step (`index.js` + `rpc.js` + `gui/plugin.toml` + `gui/init.js`).
   - يدعم **Gateway Model Discovery** (`openai`, `openrouter`, `litellm`) وبروتوكولات `anthropic-compatible` و `openai/chat` و `openai/responses`.
   - يعمل على **OpenCode Desktop و Web و Remote Servers**.

---

## طريقة التثبيت والتشغيل

### ويندوز (Windows — Modern GUI)
1. فك ضغط الملف المضغوط (**Extract All...**) لو وصلك `.zip`.
2. اضغط مرتين على **`Install-Windows.bat`**.
3. اضغط **`Install / Update Plugin`**.
4. **عند أول تشغيل في OpenCode v2.6+:** وافق على رسالة الصلاحية:
   > **Enable plugin "Custom Providers"?** (صلاحية: `server-write`)
5. افتح **`Settings -> Custom Providers`** أو اكتب **`/custom-provider`** أو **`/custom-provider-sync`** في الشات.

*(للنسخ الأقدم من `v2.6.0`: افتح تبويب **`2. Direct Setup`**، وللترمينال/الأتمتة: `install.ps1` أو `Install-Windows.bat -ConfigDir "..." -Quiet`).*

### ماك أو لينكس (macOS / Linux)
```bash
bash install.sh
```
*(يفتح نافذة رسومية تلقائيًا على macOS / Linux desktop، أو استخدم `--cli` للترمينال فقط، و `--uninstall` لإلغاء التثبيت).*

---

## هيكل البلاجن
```text
plugin/
├── package.json
├── index.js                # Server plugin (config I/O, /models fetch, Diff & Sync RPC)
├── rpc.js                  # Shared JSON-Schema RPC contract (13 methods)
└── gui/
    ├── plugin.toml         # Psychoscript manifest (contract 1.22)
    ├── init.js             # Window UI half (Settings, Editor, Model Boost, Model Sync)
    └── icons/
        └── providers.svg   # Settings navigation icon
```

# L2Toolkit engineering reference

Read `CONTEXT.md` first. This reference preserves the engineering constraints that are not obvious from the repository layout.

## Application boundary

L2Toolkit is a single-window Avalonia desktop suite for Lineage 2 server developers. It has more than fifteen data-processing tools and targets .NET 10 with nullable reference types enabled.

- Build/run in development: `make run` (`dotnet run --project src -tl:off`; the terminal logger's live redraw makes the cursor flicker, so the build runs quiet and prints only errors; `dotnet build` at the root uses `L2Toolkit.sln`)
- Release deploy: `make deploy-preview` (build + plan, no publish, no auth) and `make deploy` (`scripts/deploy.mjs` → `scripts/github-release.mjs`). Never run `make deploy` without explicit authorization: it creates the tag and the Latest release that installed apps pick up.
- Release publish: `make build` (Windows), `make macos`, `make linux`, `make dist` (Windows + Inno Setup installer). They run `scripts/build.mjs` under Node.js 20+ (console output in `scripts/build-console.mjs`); Native AOT must run on the target OS. Publish output: `build/Release/<rid>/publish/`; Windows installer: `Setup/L2 Toolkit Installer.exe` at the repository root (git-ignored); tool logs: `build/logs/<rid>/`.
- Build outputs: `Directory.Build.props` sends everything to `build/` (`build/<Config>/[<rid>/]`, intermediates in `build/obj/`, no target-framework folder). There are no `bin/` or `obj/` folders; do not reintroduce paths to them.
- App version: `APP_VERSION` in `.env` is the only source. `L2Toolkit.csproj` turns it into the assembly/file/informational version (the titlebar badge reads the informational version), and `scripts/build.mjs` (via `scripts/app-version.mjs`) passes it to Inno Setup (`/DMyAppVersion`) and the macOS bundle `Info.plist`. Do not hardcode versions elsewhere; `Setup.iss` refuses to compile without the define.
- There is no test project. Verify changed behavior in the running GUI, including the relevant file-processing path.

## UI and application structure

The repository root holds only repository-level files (`L2Toolkit.sln`, `Directory.Build.props`, `Makefile`, `.env`, docs). App code lives in `src/`, where each folder is a namespace under `L2Toolkit` (folder `Views/` → `L2Toolkit.Views`). Keep that folder/namespace match for new code. Installer inputs live in `packaging/` (`windows/Setup.iss`, `macos/Info.plist`).

`Views/MainWindow` owns the sidebar and content region. Its generic navigation path caches each `UserControl`, assigns it to `MainContent.Content`, then marks the selected sidebar button. New tools normally remain an AXAML plus code-behind pair under `Views/`.

| Location (`src/`) | Namespace | Responsibility |
| --- | --- | --- |
| `App.axaml`, `Program.cs` | `L2Toolkit` | Application entry and shared control themes |
| `Views/` | `L2Toolkit.Views` | Avalonia views (main window and tool pages) and tool-specific UI logic |
| `Models/` | `L2Toolkit.Models` | Plain C# models and records |
| `Parsing/` | `L2Toolkit.Parsing` | Low-level text parsers for game data |
| `Processing/` | `L2Toolkit.Processing` (`.Geodata`) | Transformations from game formats to XML or text |
| `ClientDat/` | `L2Toolkit.ClientDat` | Client `.dat` reading/writing and `.l2dat` packing |
| `Settings/` | `L2Toolkit.Settings` | User settings persistence (`AppDatabase`) |
| `Utilities/` | `L2Toolkit.Utilities` | Shared UI and data helpers, including logs and table loading |
| `Localization/` | `L2Toolkit.Localization` | UI string catalogs (`Strings.resx` pt-BR, `Strings.en.resx` en), `AppLanguage`, `LiveText`, build generator/validator |
| `Data/` | `L2Toolkit.Data` | Built-in data (`H5Names`, embedded `Presets.dat`) |
| `Tables/` | — | Embedded `.l2dat` tables shipped with the app |
| `Assets/` | — | App and installer icons |

Embedded resource names follow the folder under the project (`L2Toolkit.Tables.<name>.l2dat`, `L2Toolkit.Data.Presets.dat`); moving `Tables/` or `Data/` changes those names and breaks their loaders.

### Avalonia conventions

- Keep common control appearance in the `ControlTheme` resources in `App.axaml`; controls use the shared ComboBox, Button, TextBox, `PrimaryButton`, and `SecondaryButton` themes.
- The shared ComboBox template presents `ComboBoxLiveSelection.Content` (`Localization/ComboBoxLiveSelection.cs`, registered in `App.Initialize`), not `SelectionBoxItem`: Avalonia snapshots the selected item's `Content` at selection time, so a translated `<ComboBoxItem Content="{DynamicResource …}">` would keep the old language after a live switch. Any other ComboBox template must present the same property.
- Keep button themes free of `BrushTransition`; it produces a two-tone hover flicker.
- Typography: the UI font is Inter, registered by `.WithInterFont()` in `Program.cs` (package `Avalonia.Fonts.Inter`) and applied through Fluent's `ContentControlThemeFontFamily` (`fonts:Inter#Inter, $Default`); views do not set a UI `FontFamily`. Code, XML and log panels keep `Consolas,Courier New,monospace`. The minimum `FontSize` is 13 in AXAML, styles and code-built controls (`ToolTipContentThemeFontSize` is raised to 13 in `App.axaml`); the only exception is the `MainWindow` sidebar section labels (TOOLS/UTILITIES), 11 px regular with 0.5 letter spacing, as the user asked; use weight, case, letter spacing and color for hierarchy instead of smaller sizes.
- Buttons and inputs (TextBox, ComboBox, file-path wrappers, button `ControlTheme`s in pages and windows) use `CornerRadius` 4; `App.axaml` also sets Fluent's `ControlCornerRadius` to 4 for unthemed controls. Cards keep 8, banners 6, popups 10, gallery tiles (`TileButton`) 8.
- Themes: Grafite (default), Dark and Light, chosen in Configurações → APLICATIVO → Tema (items carry the ids `grafite`, `dark`, `light` as `Tag`) and saved as `app_theme` in the settings file (`Utilities/AppTheme`; a missing or unknown id is Grafite). When Grafite became the default, every profile was moved to it once: `AppTheme.ApplySaved` writes `app_theme=grafite` while the marker `app_theme_default` is not `grafite`, then sets the marker, so later choices persist. Grafite is the custom variant `AppTheme.Grafite`, which inherits `ThemeVariant.Dark`, so Fluent controls fall back to their Dark resources; its dictionary in `Themes/Colors.axaml` is keyed with `{x:Static utilities:AppTheme.Grafite}`. `FluentTheme.Palettes` throws for any variant other than Light and Dark, so Grafite replaces the system-blue accent by overriding Fluent's control keys (`SliderThumbBackground*`, `SliderTrackValueFill*`, `CheckBoxCheckBackgroundFillChecked*`, `CheckBoxCheckGlyphForegroundChecked*`) in its dictionary; overriding `SystemAccentColor*` there has no effect. Every app color is a `Theme*` brush in `Themes/Colors.axaml` with a Dark, a Light and a Grafite value. Text and icons on `ThemeButtonPrimary` use `ThemeOnAccent` (white in Dark/Light, `#171717` in Grafite), never a literal white. Views use `{DynamicResource Theme*}`; controls built in code bind with `[!Border.BackgroundProperty] = AppTheme.Brush("Theme*")` (also `Border.BorderBrushProperty`, `TextElement.ForegroundProperty`, `Shape.StrokeProperty`) so a theme switch updates them live. Never hardcode a hex color in a view or code-behind; add a token to every theme dictionary. Swatches that show data colors (client `.dat` values) stay literal.
- Dark palette and its restrained surface steps: sidebar `#2A2A2A`, page and titlebar (page side, `ThemeSurfaceChrome`) `#333333` with no bottom line (`ThemeBorderChrome` is transparent in Dark), panels/cards `#2C2C2C`, recessed inputs `#252525`, borders `#464646`, blue accent around `#5B9BD5`, page subtitles in `#E8E8E8`, secondary labels no darker than `#B8B8B8`. Get contrast from text and borders, not from large gaps between surface grays. Light follows a cool neutral scale: page, titlebar, cards and inputs/text areas are all white, set apart by borders (cards by their `#CDD2DA` border, inputs by their border or the card's divider), not by tinted surfaces, hover `#EDEFF2`–`#F1F2F5`, pressed/active `#DADDE3`, borders `#CDD2DA` (ghost buttons `#B4BAC4`), titles `#111318`, body `#1F2329`, labels and section headers `#2F3540`, secondary text `#4A515D` and never lighter (the WebServer reference's `#FAFAFB`/`#E6E8EC`/`#5C6370`, and a later `#F3F4F6` page with `#DCDFE4` borders, read too flat in this app's large text panels; a grey `#E7E9ED` page was tried and replaced by white at the user's request); its accent, icons and primary buttons are near-black (`#1A1D23`), not blue; Fluent's own accent follows it through `ColorPaletteResources` in `App.axaml`. Borders use `ThemeBorder*` tokens, never `ThemeSurface*`.
- Grafite follows the Phoenix graphite palette (`phoenix-gpui-design` skill): frame `#2A2A2A` for page, titlebar and sidebar; cards `#222222`; inputs and text panels `#171717`; lines and hover `#333333`; selection `#434343`; text `#E6E6E6`/`#B3B3B3`/`#939393`; accent and primary button `#D9D9D9` (hover `#EEEEEE`) with `#171717` on it; gold `#F4CD88` warning, green `#82D99F` success, coral `#FF8C80` error. Its `ThemeSidebarBackground` is a tiled `DrawingBrush` (1-px `#434343` dot every 8 px), so the sidebar surface is a single `Border` behind the titlebar brand and the nav in `MainWindow`, keeping the grid continuous.
- The `MainWindow` sidebar is dark in every theme (`#2A2A2A` in Dark, slate `#2D2F33` in Light, dotted `#2A2A2A` in Grafite) and uses only the `ThemeSidebar*` tokens (background, border, text, section, icon, active icon, divider, hover, selected, selected border, pressed, indicator, badge, badge text). The titlebar's brand area (app name, version badge; no icon) sits on the same 240-px sidebar column and tokens, so the sidebar reaches the top of the window; the chrome background and its bottom border cover only the page side. In Light those tokens give white text and icons, and the active item gets a `#464A4F` outline (`ThemeSidebarSelectedBorder`; in Dark it equals the selected fill, so no outline shows); do not point sidebar elements at page tokens such as `ThemeAccent` or `ThemeTextTitle`, which are dark in Light. Sidebar icons get their color from the sidebar `Border.Styles`, so new nav `PathIcon`s carry no `Foreground`.
- Fluent's `TextBox` watermark has a template-fixed `Opacity="0.5"`; the placeholder color comes from `TextControlPlaceholderForeground`, `…PointerOver` and `…Focused` in `Themes/Colors.axaml` (white in Dark, black in Light). At rest Fluent would inherit the TextBox `Foreground`, so a style in `App.axaml` points `PART_Watermark` at the first key; hover and focus come from Fluent's own state styles reading the other two (a style on `PART_Watermark` loses to those). Change the placeholder only through those keys, never per page.
- Color selection uses the shared `Views/Controls/HsvColorPicker` (saturation/value square + hue strip, RGB only) hosted in a page `Popup`; pages call `SetColor` when opening it and react to `ColorChanged`. Do not build per-page slider pickers.
- The custom titlebar supports drag-to-move and double-click maximize. Do not replace that behavior when changing window chrome.
- Never write UI text as a literal in a view or code-behind; every label comes from the string catalog (see [Localization](#localization)).

### Shared runtime services

`GlobalLogs` is a per-page, thread-safe log buffer. Create/register it with the page log `TextBox`, write with `AddLog`, and let it dispatch updates to the Avalonia UI thread. It keeps the newest 120 entries.

`AppDatabase.GetInstance()` returns the settings store. Settings live in `%APPDATA%/L2Toolkit/settings.properties`; use `GetValue`/`GetInt` to read and `UpdateValue` to persist a value.

Pages select files or folders through Avalonia's storage provider, process asynchronously, and write outputs to disk. Log meaningful progress and failure context through the page's `GlobalLogs` instance.

### Product documentation

`docs/index.html` is the public, single-page product documentation. It is standalone HTML/CSS with Font Awesome and Google Fonts; update it directly when product documentation changes.

## Localization

The UI is bilingual: pt-BR (default) and en, chosen in Configurações → APLICATIVO → Idioma and saved as `app_language` (`pt-BR` | `en`; missing or unknown → pt-BR, nothing is written until the user switches). The switch is live, no restart.

**Files** (`src/Localization/`): `Strings.resx` (pt-BR, base catalog: defines keys and parameter order), `Strings.en.resx` (en, same keys), `NonTranslatable.txt`, `AppLanguage.cs`, `LiveText.cs`, `Localization.targets`. The csproj lists the catalogs as `L2LocCatalog` items (first = base). The build generates `build/obj/<Config>/Localization.g.cs` (`Loc`, `LocKey`, `LocCatalog`); never edit it, read it for signatures. There is no `ResourceManager` or satellite assembly. Edit the `.resx` as XML text (the VS/Rider designer drops the per-area `<!-- ═══ Area ═══ -->` anchors); add keys under the area anchor, sorted, same order in both files.

**Keys**: `Area.Element[.Qualifier]`, PascalCase, at least two segments, except the Fluent overrides `String*` (no dot, e.g. `StringTextFlyoutCopyText` for the TextBox menu), which go only to the resource dictionary, never to `Loc`. Area = view name without technical suffix (`SplashScreen`, `Geodata`, `Settings`…), plus `Common` (generic: Cancel, Close, Copy, Save, Browse, Error, Done, All files), `Nav` (tool names), `Main`, `Update`, `Format`, and `Splash`/`Brush`/`Tables` for `Processing/Splash`, `Processing/Brush` and `Utilities/TableManager`/`Utilities/Parser` messages. Only `Common.*` and `Nav.*` are reused across areas. The last segment names the role: `…Button`, `…Label`, `…Title`, `…Hint`, `…Tip`, `…Watermark`, `…Status`, `…Error`, `…Log`, `…Picker` (file-dialog title), `…Filter` (`FilePickerFileType` name), `…Item`. Placeholders are named camelCase (`{count}`, `{fileName}`, `{folder}`), optional format (`{count:N0}`), literal braces `{{ }}`; never `{0}`. Add `<comment>` when a value is ambiguous or has placeholders.

**API** (`using L2Toolkit.Localization;`) and which text follows a language switch:

| Text | Use | Follows switch |
| --- | --- | --- |
| Static AXAML (`Text`, `Content`, `Header`, `Watermark`, `PlaceholderText`, `ToolTip.Tip`, `Title`, `ComboBoxItem`, `Run`) | `{DynamicResource Area.Key}` (keys without placeholders/plural) | Yes |
| Fixed label on a control built in code | `[!TextBlock.TextProperty] = AppLanguage.Bind(LocKey.Area.Key)` | Yes |
| State text that stays on screen (status, counter, composed title) | `LiveText.Set(control, () => Loc.Area.Key(args))` or `LiveText.Set(target, property, …)`; afterwards write only through `LiveText.Set`/`LiveText.Clear` (a direct assignment is overwritten on the next switch). UI thread only | Yes |
| Transient text (log line, notification, MessageBox, exception message) | `Loc.Area.Key` / `Loc.Area.Key(args)` at emission | No, stays in the emission language |

`Loc.*` is thread-safe and formats with `CultureInfo.InvariantCulture` (numbers stay invariant). Parameters follow first appearance in the pt-BR value. **Plural**: sibling keys `X.One` and `X.Other`, both with `{count}`; call `Loc.Area.X(count, …)` (`count == 1` → One; replaces `arquivo(s)`). **Dates**: `date.ToString(Loc.Format.DateTime)` (`dd/MM/yyyy HH:mm` / `yyyy-MM-dd HH:mm`). **ComboBox**: each item has a stable `Tag` id and a translated `Content`; logic reads `Tag` or `SelectedIndex`, never the displayed text. The closed box follows a live switch through `ComboBoxLiveSelection` (see the ComboBox theme rule above). Values from game data (grades, preset names, Prime Shop categories) are not translated.

**Literals that stay untranslated**: add the whole trimmed literal as one line of `NonTranslatable.txt`, under its `# ── Area ──` block and a `#` reason. Only product/tool names, glossary domain terms (`Skills`, `Weapons`…), formats/versions, numbers/sizes, language endonyms and game-data values qualify; labels, titles, tabs and column headers go to the catalog even when both languages read the same. A C# literal whose own line ends in `// loc-ok` is skipped, only for text that never reaches the screen (default file extension, resource key, geometry); in a multi-line call or assignment the marker goes on each literal's line, not on the line where the call starts.

**Build diagnostics** (`ValidateLocalization` runs on every build with file/line/column; an error stops the build before C# compiles; a typo in `Loc.X.Y` is a normal compile error):

| Code | Level | Condition |
| --- | --- | --- |
| L2LOC001 | error | Key in one catalog and missing in the other |
| L2LOC002 | error | Placeholder sets differ between languages, or malformed placeholder/brace |
| L2LOC003 | error | Invalid key format, duplicate key, leaf that is also a prefix, or name that breaks the generated C# |
| L2LOC004 | error | Empty value |
| L2LOC005 | error | AXAML `DynamicResource` to a missing dotted key, or to a key with placeholders/plural |
| L2LOC006 | error | Incomplete plural (`.One` without `.Other` or vice versa) or without `{count}` |
| L2LOC007 | error | AXAML literal with letters in `Text`, `Content`, `Header`, `Watermark`, `PlaceholderText`, `ToolTip.Tip`, `Title`, or element text, not in `NonTranslatable.txt` |
| L2LOC008 | error | C# literal with letters in `Views/`, `Processing/`, `Utilities/` assigned to `Text`/`Title`/`Content`/`Watermark`/`PlaceholderText` or passed to `AddLog(`, `GetMessageBoxStandard(`, `new FilePickerFileType(`, `PickOpenAsync(`, `PickSaveAsync(`, `SendNotify(`, `ShowNotification(`, `throw new …Exception(`; not in `NonTranslatable.txt` and no `// loc-ok` |
| L2LOC009 | warning | Key not used in AXAML (`DynamicResource`) nor C# (`Loc.`/`LocKey.`) |

The scanners are heuristics: text that flows through variables or helpers is not seen, so zero diagnostics is necessary, not sufficient.

**New feature checklist**:

1. Pick area and key name by the convention above.
2. Add the `<data>` to `Strings.resx` in Portuguese and the same key to `Strings.en.resx` in English (en uses sentence case; section titles stay uppercase in both; `…` marks an action that opens a dialog; labels and buttons have no final period, status and error sentences do).
3. Use it: AXAML `{DynamicResource Area.Key}`; C# `Loc.Area.Key` / `Loc.Area.Key(args)`; state text `LiveText.Set`; code-built controls `AppLanguage.Bind(LocKey.Area.Key)`; ComboBox `Tag` id + translated `Content`.
4. `make run`: L2LOC errors point at what is missing. With the screen open, switch Configurações → APLICATIVO → Idioma and check that nothing stays in the old language or gets clipped.

**Adding a third language**: create `Strings.<tag>.resx` with every key (L2LOC001 lists the missing ones); add an `L2LocCatalog` item with `Language="<tag>"` in the csproj; add the `UiLanguage` value, its tag (`AppLanguage.Tag`/`Parse`) and plural rule in `AppLanguage`; add a `ComboBoxItem` with `Tag="<tag>"` and the endonym as `Content` to the selector in `AppSettingsControl` (it maps items through `AppLanguage.Tag`/`Parse`), and the endonym to `NonTranslatable.txt`.

**Not localized**: server artifacts and their output file names (`Log-{name}`, `l2brush_<seed>.png`, suggested export names), technical messages from `ClientDat/` (English in both languages; the folder never references `Loc`), MessageBox "Ok" buttons and native OS dialogs, code comments, and `README.md`/`docs/index.html` (they only mention the language option). The installer's `[Languages]` (`english`, `brazilianportuguese`) is chosen independently and does not pass its language to the app.

**Invariants**: text that reaches a server artifact never goes through the catalog, or the same input would produce different output per language (the Prime Shop fallback `ID {id} sem nome` ends up in the XML/.dat, so it stays a literal). Logic never reads displayed text: ComboBox items built in code use `Models/Option(Id, Label)` (read `Id`; `ToString()` shows `Label`), the code counterpart of the AXAML `Tag`.

**Why a custom generator**: release publish uses Native AOT with `InvariantGlobalization`, so the catalogs are compiled into static arrays instead of `ResourceManager`, satellite assemblies or `CultureInfo` (that `new CultureInfo("pt-BR")` fails under invariant globalization was assumed, not verified). The catalogs are ResX XML because an inline MSBuild task (`RoslynCodeTaskFactory`) can use `System.Xml.Linq` but not `System.Text.Json` (checked in a spike). `L2LOC*` diagnostics are logged with a null subcategory because `scripts/build.mjs` counts warnings by the `: warning ` text; a subcategory would break that count. Design-time builds (IDE) skip validation but still generate `Localization.g.cs`.

**Pending GUI verification** (only static/automated checks exist so far): a profile with an old `settings.properties` that lacks `app_language`; every secondary window (`SplashLibraryWindow`, `SplashComposeWindow`, `BrushVariantsWindow`, `L2DatBuildWindow`, `PawnAnimationPicker`) and every page with real data loaded, in both languages and with a live switch (SystemMsgColor with a file open, Splash library with a pending swap, SkinBuilder logs, Settings status); the Light theme in both languages; the `TextBox` context menu (Cut/Copy/Paste vs Recortar/Copiar/Colar); identical server artifacts and `.dat`/BMP/PNG outputs in en and pt-BR with real client/server data; and a human read of `Strings.en.resx` against `Strings.resx` and the style rules in the checklist above (sentence case, `…` on dialog actions, product and tool names identical in both languages).

## App updates

`Utilities/AppUpdater` updates the app from GitHub Releases of `majestic-world/Toolkit` (`releases/latest`). A release counts as newer when its tag (`3.9`, `v3.9.1`; missing parts are 0) is above `APP_VERSION`, so publish each release with the tag equal to the `.env` version and the Inno Setup installer (`.exe`) as an asset.

- `CheckAsync` is the only way to query: at most one request every 10 s (anti-flood, in memory), concurrent callers share the running request, and the throttled result carries the remaining wait.
- Nothing downloads without consent. On open (`MainWindow`) and from Configurações → APLICATIVO → "Verificar atualizações", an available release opens `MainWindow.PromptUpdate`: a modal with current → new version, release name, publish date, installer size and the release notes (GitHub `body`), plus "Ver no GitHub", "Agora não" and "Atualizar agora". Declining just closes it; the next open asks again.
- `DownloadAsync` saves to `%TEMP%\L2Toolkit`, checks size and the asset's GitHub `digest` (SHA-256). `LaunchInstaller` opens the installer wizard (`/SP- /NORESTART /CLOSEAPPLICATIONS`, not silent) and the app shuts down right after; the wizard ends on the Finished page with the "Abrir L2 Toolkit" checkbox (`postinstall` entry in `Setup.iss`), same as a manual install. The next start deletes leftover installers.
- After "Atualizar agora" the same modal switches to download progress and can cancel the download. Outside Windows there is no installer: confirming opens the release page.

`make deploy` keeps this contract: tag = `APP_VERSION` without prefix, title = tag, exactly one `.exe` asset named `L2.Toolkit.Installer.exe` (the client takes the first `.exe`), uploaded as a draft, checked for size and `digest` on GitHub, then published with `make_latest=true`. It refuses a version at or below the current Latest (same `System.Version` comparison as the client). Do not change `AppUpdater` to fit the pipeline; installed versions already depend on this shape.

## Embedded tables

`Tables/*.l2dat` are embedded resources. Application startup calls `TableManager.EnsureTables()`, which materializes any missing resource in `AppContext.BaseDirectory/tables/`.

`TableManager.LoadTable(name)` prefers `tables/{name}.l2dat` on disk, falls back to `L2Toolkit.Tables.{name}.l2dat` in the assembly, unpacks it, then shares the result through a `ConcurrentDictionary` cache. This disk-first rule deliberately lets users replace a table without recompiling. Call `TableManager.InvalidateCache()` after replacing a disk table in a running process.

The `.l2dat` container is not encrypted: `L2DT` magic, two-byte filename length, UTF-8 filename, then Brotli content. `L2Pack.Pack` and `L2Pack.Unpack` are its canonical APIs.

## Client `.dat` pipeline

The Fafurion client `.dat` pipeline must remain compatible with the Java L2DatEditor text representation and with client binary expectations.

### Module map and supported files

- `DatCrypto.cs`: RSA decryption and zlib decompression.
- `L2DatFile.cs`: binary parsers and text serializers.
- `DatEnums.cs`: enum-to-string mappings that must match Java text output.
- `L2Pack.cs`: Brotli-based `.l2dat` container.
- `Dat*.cs`: parsed record types.

Supported file families are `L2GameDataName`, `ItemStatData`, `ItemName`, `Skillgrp`, `SkillName`, `Armorgrp`, `Weapongrp`, `EtcItemgrp`, and `SystemMsg`.

### Read and write path

1. Load the Name table first when the target file has `MAP_INT` fields: `L2DatFile.LoadNameTable()`.
2. Read with `DatCrypto.DecryptFile(path)`, then parse with the matching `L2DatFile.ParseXxx` method.
3. Map records to the UI model without discarding raw values needed for serialization.
4. On save, map UI changes back to records, call `L2DatFile.SerializeXxx`, then `DatCrypto.EncryptFile` and write the encrypted bytes.

`SystemMsgColor` is the reference page for direct `.dat` editing.

### Crypto and file integrity

All supported files use the `Lineage2Ver413` container: a UTF-16LE header, 128-byte RSA payload blocks, and a footer of nineteen `0x00` bytes followed by `0x64`.

`DatCrypto.DecryptFile()` tries both v413 key pairs. `DatCrypto.EncryptFile()` always uses `v413_encdec`; the output is for private clients configured with that public key. An official NCSoft client requires `v413_original` signing, which cannot be generated without NCSoft's private key.

For every file marked `isSafePackage="true"` in the structure XML, the serializer must append the 13-byte ASCF `SafePackage` footer. `SystemMsg`, `DatFullArmorEnchantEffect`, and `DatWeaponEnchantEffect` are known examples. Missing it causes the client to report that the file is corrupted.

### Binary conventions that must survive edits

- `MAP_INT` is a four-byte little-endian Name table index. Preserve and serialize the raw index, not merely its resolved string.
- ASCF strings use a compact length: zero for empty, a positive value for null-terminated Latin-1, and a negative value for null-terminated UTF-16LE. Use `L2BinaryReader.ReadAscfString()` and `L2DatFile.WriteAscf`.
- The Java reference writer uses UTF-16LE for characters above `0x7F`; the C# writer uses Latin-1 through `0xFF`. Both forms are readable by the client, but their byte sequences differ.
- Preserve color byte ordering for the exact file type. `SystemMsg` stores BGRA; map to RRGGBB only for UI presentation, then restore the source byte order on save.
- UE compact integers use bit 7 as sign, bit 6 as continuation, and the remaining six bits in the first byte as value. Use `ReadCompactInt` and `WriteCompactInt` rather than open-coding it.

### Adding a directly editable file type

1. Add a mutable `DatXxx` record under `ClientDat/`.
2. Add matching `ParseXxx(byte[])` and `SerializeXxx(List<DatXxx>)` methods to `L2DatFile`.
3. Check the structure XML for `isSafePackage`; append the SafePackage footer when required.
4. Wire page load through decrypt → parse → UI mapping, and save through UI mapping → serialize → encrypt → write.

`Views/L2DatBuildWindow` owns the L2DAT Build: Configurações → L2DAT BUILD → "Abrir L2DAT Build…" opens it. It packs the source folder's root `.txt` files to `.l2dat` (all of them, or only the tables the app loads), verifies the round trip byte for byte, and lists each file with its sizes or its error. Source and output folders, compression level and the "only required" filter persist as `build_source_dir`, `build_output_dir`, `build_quality` and `build_only_required`.

## Pawn animation editor

`Views/PawnDataControl` edits one `PawnAnimData` record (`pawnanim_data_begin … pawnanim_data_end`) and outputs it as text to copy; `Parsing/PawnAnimationLine` parses and serializes it, `Data/PawnAnimations` is the embedded type catalog and `Views/PawnAnimationPicker` is the modal selector. It does not open or write the binary `.dat`, import in batch, edit the auxiliary blocks, or check that a sequence exists in the NPC package.

- **Catalog**: 339 types = keys 0–338 of the Fafurion client's `PawnFields[]` (the name-type keys; later keys are parameters of other types, not animation options). The key identifies the field; the sequence name is a free per-pawn value (type 5 DamageFly may hold `Knock_Down`). Wait (8) and AtkWait (9) are distinct. Game identifiers (type names, "Attack", "Special Attack") and typed sequence names are not localized.
- **Families**: Attack = 20–22 and Special Attack = 28–55 are selected, added and removed as one unit; AtkUp, ExceptionalClassAtk, ShieldAtk (56) and ExAtk are individual types. In the picker only "Adicionar" applies the choices, cancel changes nothing, and any family already present (even a partial one) is excluded, so completing a partial group means removing it and adding it again.
- **Initial state**: the page opens with 20 default fields (`AddDefaultFields`; Special Attack only 28–37) and "Restaurar padrão" restores them. Empty fields are omitted on generate, and there is no completeness check for a newly added group (one existed in `7e31ccf` and was deliberately removed in `16d273c`), so a new group can be generated with missing members. An imported group that was partial keeps only the variants it had.
- **Variants**: one `N=sequence` per line sets explicit variant numbers; without any `=`, sequences separated by `;` or newlines are numbered from 0. If a field contains `=`, every line needs `N=`.
- **Import**: exactly one record (no embedded CR/LF, nothing after `pawnanim_data_end`); a type ≥ 339 or a repeated (type, variant) is rejected. Failure changes nothing (not even the name); success replaces the whole edit instead of merging.
- **Generation**: preserves type IDs, variant numbers, the case and content of sequence names, and the `int_params`, `int_params2` and `float_params` blocks verbatim (a new record starts with `{}`). The contract is data equivalence, not text identity: tuples are ordered by type and variant and fields are TAB-separated. Verify changes through the running page: import real records (including ones with a non-empty `int_params2`), generate, re-import and compare field by field.

## Splash screens

`Views/SplashScreen` edits the client opening bitmaps (`SysTextures/sp_256_*.bmp`, `sp_32b_*.bmp`, `logo_*.bmp`); the codec lives in `Processing/Splash/` (`L2Toolkit.Processing.Splash`). These files are not client `.dat`: they are plain BMPs inside an XOR `Lineage2Ver###` envelope (28-byte UTF-16LE header).

- `SplashEnvelope`: version 111 XORs with `0xAC`; version 121 XORs with the low byte of the sum of the lowercase file name's UTF-16 units, so saving under another name changes the key. Other versions are rejected.
- `SplashConverter` is the single conversion path for both the page preview and `SplashFile.Save`, so the preview is the saved result. Formats without alpha flatten transparency onto the key color (default `#00FF00`, the retail chroma green). Retail 256-color files do not store the key at a fixed palette slot (`166Retail/sp_256_01.bmp` has black at index 0), so the key color is a user setting, never inferred from the palette. In 256-color output, pixels with alpha < 128 map exactly to the key color, never to a dithered neighbor.
- An image with ≤ 256 colors keeps its exact colors when re-saved (palette order may change); larger images use a weighted median cut, optional Floyd–Steinberg.
- `SplashFile.Save` writes to a sibling `.tmp` then replaces the target; the page copies the original to `<file>.bak` on the first overwrite. PNG/JPG/WEBP import and PNG export go through SkiaSharp (explicit reference, same version Avalonia.Skia brings) as unpremultiplied RGBA.
- "Pasta do client" opens `Views/SplashLibraryWindow`. It lists the folder's BMPs through `SplashLibrary` (parallel decode, 240 px thumbnails, files over 48 MB or unreadable skipped); clicking a tile raises `FileChosen` and the page loads that file. The folder persists as `splash_last_folder`; without it, the open file's folder is used. `Utilities/RgbaBitmap` converts `RgbaImage` to an Avalonia bitmap for the pages and galleries.
- "Trocar todos por imagem…" in that window applies one image (PNG/JPG/WEBP/BMP) to every listed BMP in memory only, at the image's own resolution (never resized: an 800 × 600 art saves 800 × 600 over a 640 × 480 file; the client does not require 640 × 480). Each tile shows the conversion the save will apply (its own format, `SplashConverter.RetailKeyColor`, no dithering), marked "Trocado · W × H · não salvo". "Descartar" restores the tiles; changing or reloading the folder drops pending swaps. "Salvar todos" writes each file in parallel with its original format and encryption, using the same `SplashFile.BackupOnce` + `SplashFile.Save` path as the page, then rereads the tiles and raises `FilesSaved`; the page reloads its open file when it was rewritten and has no unsaved edits.
- "Compor com brush…" opens `Views/SplashComposeWindow`: it cuts an art (preloaded from the editor canvas when there is one) with a procedural brush mask, like a Photoshop clipping mask. `BrushGenerator.Cut` multiplies each pixel's alpha by `BrushGenerator.Mask`, which renders the same brush field as the exported brushes at the art's size; at scale 100% the brush spans the art's longer side, centered, and the position sliders shift it in fractions of width/height. "Enviar para o editor" raises `ResultSent`; the page treats it like "Substituir imagem" (keeps the cut's resolution) and switches to 32-bit, since the cut only survives with a real alpha channel. "Exportar PNG…" saves the cut with transparency.
- "Ocupar a arte toda (−10 px)" switches the compose window to `BrushGenerator.MaskFilled(settings, w, h, inset: 5)`: the brush is measured at a small probe scale (so its tips never clip), then each axis is rescaled independently so the painted bounding box spans the art minus 5 px per side (640 × 480 → 630 × 470); a second pass corrects the antialias/blur drift (≈1 px). `Placement` therefore carries separate `HalfX`/`HalfY`; square brush exports keep them equal, so exported brushes are unchanged. Size/position sliders are dimmed and ignored in this mode.
- "CONTORNO" (section) in the compose window adds a solid stroke around the cut, like Photoshop's Stroke layer style: thickness 0–50 px (0 = off, default), color (default `#FFFFFF`) and position Fora/Dentro/Centro. `Processing/Splash/SplashStroke.Apply` runs after `BrushGenerator.Cut`, so the stroke is part of what goes to the editor and to the PNG. The edge is alpha ≥ 128; distances come from `DistanceField` (exact Euclidean distance transform, Felzenszwalb–Huttenlocher) with half a pixel of antialias. Outside is a layer under the cut (full under the silhouette, so the antialiased rim leaves no gap); inside recolors the cut without changing its alpha, and pixels below alpha 128 count as the rim; center is half of each. Cracks, holes and debris are edges too, so they get stroked as in Photoshop.
- "Sombra projetada" (checkbox, off by default) adds a CSS box-shadow/drop-shadow style shadow under the cut and the stroke: color (default `#000000`), opacity (60%), horizontal/vertical offset (−50…50 px, default 6), blur (0–50 px, CSS semantics: σ = blur / 2, three box-blur passes) and spread (0–30 px, the alpha ≥ 128 silhouette grown with `DistanceField` before the blur). `SplashShadow.Apply` runs last; the canvas keeps its size, so shadow past the edge is clipped. Stroke and shadow share one `HsvColorPicker` popup; `_pickColor` routes the picked color to whichever button opened it. Both layers go under the image through `Compositing.PaintUnder`.

## Gallery windows

`SplashLibraryWindow`, `SplashComposeWindow`, `BrushVariantsWindow` and `L2DatBuildWindow` are the app's secondary windows and follow one pattern: independent (no owner, so they do not sit on top of the page), single instance per page (clicking the page button again activates it), and closed when the main window closes. The gallery windows send results back to the page through an event. Gallery tiles use the shared `TileButton` theme in `App.axaml`; the `current` class marks the item on the page's stage.

## Brush generator

`Views/BrushGeneratorPage` generates Photoshop brushes in the torn-edge style of L2 splash art; the algorithm lives in `Processing/Brush/` (`L2Toolkit.Processing.Brush`). Output is a grayscale PNG, black brush on white, up to 5000 px (Photoshop's brush limit).

- `BrushGenerator` is deterministic: the same `BrushSettings` (seed + intensities) always produce the same bytes. The page preview (720 px) and the export run the same code in normalized coordinates, so the preview matches the export at any size.
- The silhouette is a pixel field (polar radius with lobes, ridged spikes and notches, domain warp, edge-band noise, narrow cracks, holes only near the edge); shards, claws and debris are SkiaSharp paths drawn on top. Each path feature draws from its own `Random` stream, so changing one intensity does not reshuffle the others.
- Intensities go 0–1 with 0.5 as the neutral look (internally scaled ×2). "Borda suave" adds gray grain on the inner edge band and blurs the paths. The page opens with Pontas 50, Rachaduras 10, Garras 0, Estilhaços 10, Borda suave 0, Simetria 30 (`BrushGeneratorPage.axaml`); the compose window keeps its own defaults.
- "Simetria" (`BrushSettings.Symmetry`, page default 30, compose window default 0) blends toward the balanced splash look: superellipse silhouette (rounded rectangle), no rotation, smaller lobes, no deep notches, more and smaller spikes, rarer holes, and claws tucked onto the edge. The field is mirrored on the vertical axis by blending `Body(u, v)` with `Body(−u, v)` on the left half; each path is mirrored with probability `Symmetry` (folded to the right half and redrawn flipped, count thinned so density stays the same, `Stream(4)`), anchored on `MirroredRadius`. At 0 nothing changes and no extra random draws happen, so existing seeds export byte-identical.
- "Gerar vários…" opens `Views/BrushVariantsWindow`: the user sets a count (1–200, saved as `brush_variants_count`), the window draws that many random seeds with the page's current intensities and renders 180 px thumbnails. Clicking one raises `VariantChosen` with its exact `BrushSettings`, and the page applies seed and intensities. "Exportar todos…" writes the shown settings (not the page's current sliders) as `l2brush_<seed>.png` at the page's selected size; the last export folder persists as `brush_last_folder`.

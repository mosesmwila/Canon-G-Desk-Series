# Canon G-Series Desk — Roadmap

Current release: **`v0.2.0`**

---

## Completed Milestones

### Phase 0 — Environment Discovery & Architecture ✅
- Verified Apple Silicon macOS toolchain (Go, Node/npm, Wails v3, Homebrew `sane-backends`).
- Probed Canon PIXMA G2410 / G2010 Series SANE capabilities (`75`/`150`/`300`/`600` DPI, `Color`/`Gray`/`Lineart`, `Flatbed`, `216×297 mm`).
- Documented read-only CUPS printing policy (`G2010IPP` on `ipp://127.0.0.1:8632/ipp/print`).

### Phase 1 — SANE Scanner Backend (`internal/scanner`) ✅
- Dynamic USB scanner discovery via `scanimage -f "%d|%v|%m%n"`.
- Lossless PNG capture into `~/Pictures/CanonGSeriesDesk/sessions/<sessionId>/page_NNN.png`.
- Real-time stderr progress parsing and clean process cancellation via `context.Context`.

### Phase 2 — Wails v3 Integration & Native macOS Scan UI ✅
- Wrapped scanner service in Wails v3 with `"scan:progress"` live event streaming and safe base64 PNG preview serving.
- Built native macOS translucent sidebar shell (Home, Scan, Documents, PDF Tools, Print, Settings) with Tailwind CSS v4.
- Implemented Scan screen with device selector, Mode, Resolution (`75`/`150`/`300`/`600` DPI), Paper Size (`A4`, `Letter`, `Full Flatbed`), live progress bar, and cancel button.

### Phase 3 — Pure-Go PDF Management & Smart Compression (`internal/pdf`) ✅
- Implemented pure-Go PDF export (`fpdf` + `golang.org/x/image/draw`) and PDF merging (`pdfcpu`) with zero Python/OpenCV/CGo dependencies.
- Added `Email-Friendly` (~150 DPI, JPEG Q74), `Balanced` (~200 DPI, JPEG Q82), and `Archival` (300+ DPI, JPEG Q92) compression presets.
- Built PDF Tools UI with page reordering (drag-and-drop + buttons), per-page rotation, deletion from export list, native macOS Save File dialog, estimated/actual file size readouts, and **Open in Finder**.

### Phase 4 — Pure-Go Document Enhancement (`internal/enhancement`) ✅
- Implemented pure-Go illumination leveling, paper whitening, color-preserving stamp enhancement, manual brightness/contrast sliders, and rotation.
- Presets: `Original`, `Clean Document`, and `Enhanced Colour`.
- Non-destructive output to `<sessionDir>/enhanced/` with full reversibility and an interactive **Before / After split comparison slider**.
- Wired enhanced image paths directly into the Phase 3 PDF exporter.

### Phase 5 — Local Documents Workspace & Read-Only CUPS Printing (`internal/documents`, `internal/printer`) ✅
- Built Local Documents Workspace under `~/Pictures/CanonGSeriesDesk/` with search, filter (Sessions / PDFs), inline rename, delete with confirmation, and Reveal in Finder.
- Built strictly read-only CUPS integration (`lpstat -p -d -v`, `lpstat -o`, `lpoptions -l`) and standard `lp` print job submission.
- Upgraded Home screen with live SANE scanner, CUPS printer, and workspace status cards plus **Quick Scan** and **Quick Print** actions.

### Phase 6 — UX Polish, Settings/Diagnostics & Custom macOS Icon (`v0.2.0`) ✅
- Added **Single Page** vs. **Multi-Page (Batch)** scan mode with *"Place the next page on the flatbed"* prompts, **Finish & Review**, and one-click **Apply to All Pages** enhancement.
- Implemented persistent JSON Settings (`~/Library/Application Support/CanonGDesk/settings.json`), filename templates with live preview, read-only System Diagnostics, and About section.
- Generated custom 1024×1024 macOS app icon (`icons.icns`) and updated macOS bundle metadata (`Canon G-Series Desk`, `v0.2.0`, MIT License).
- Published public `README.md`, Apple Silicon Canon G2410 setup guide, and updated roadmap.

---

## Future Ideas (Post-`v0.2.0`)

- **macOS `.dmg` Release Packaging & Notarization:** Signed Apple Silicon `.dmg` installer via `wails3 task darwin:package:dmg`.
- **On-Device OCR (Optional):** Searchable text layer inside exported PDFs using native macOS Vision framework or local Tesseract if installed.
- **Custom Crop / Deskew Tool:** Interactive corner crop handles on the Document Editor canvas.
- **Keyboard Shortcuts:** Native macOS menu bar accelerators (`⌘S` Scan, `⌘E` Export PDF, `⌘P` Print).

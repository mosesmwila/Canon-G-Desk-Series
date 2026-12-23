# Canon G-Series Desk

**A native macOS desktop workstation for scanning, enhancing, organizing, and printing documents with Canon PIXMA G2410 / G2010 Series printers on Apple Silicon.**

Built with **Go**, **Wails v3**, **React**, **TypeScript**, and **Tailwind CSS** — zero Python, zero OpenCV, zero CGo image dependencies.

---

## Why Canon G-Series Desk?

Canon PIXMA G2410 / G2010 Series USB printers lack modern official macOS scanning software on Apple Silicon. While Homebrew's `sane-backends` (`scanimage`) talks to the flatbed reliably over USB, typing long `scanimage` CLI commands, manually stitching multi-page scans, compressing huge raw PNGs down to email-friendly PDFs, and enhancing dim scans in separate tools is tedious.

**Canon G-Series Desk** replaces those Terminal workflows with a clean, native macOS app that wraps `scanimage` and read-only CUPS (`lpstat` / `lpoptions` / `lp`) behind a fast, self-contained Go desktop binary.

---

## Features (`v0.2.0`)

- **Single & Multi-Page (Batch) Flatbed Scanning**
  - Dynamic SANE USB discovery (`scanimage -f`) with one-click refresh.
  - **Single Page** mode captures a page and opens preview/enhancement immediately.
  - **Multi-Page (Batch)** mode guides you through multi-page flatbed documents with a live **Session Pages** thumbnail strip (`Page 1`, `Page 2`, ...), *"Place the next page on the flatbed"* prompts, and one-click **Finish & Review**.
  - Supports native device capabilities: **Color**, **Gray**, and **Lineart** modes; **75**, **150**, **300**, and **600 DPI**; **A4**, **Letter**, and **Full Flatbed** (`216 × 297 mm`) sizes; live progress streaming and cancellation.
- **Pure-Go Document Enhancement (Non-Destructive)**
  - Presets: **Original**, **Clean Document** (gentle background illumination leveling, mild white-point lift, balanced contrast while keeping faint handwriting and signatures legible), and **Enhanced Colour** (brighter paper while preserving vivid stamps and colored ink).
  - Manual **Brightness**, **Contrast**, and **Rotation** (`0°`/`90°`/`180°`/`270°`) controls.
  - Interactive **Before / After split comparison slider** and one-click **Apply to All Pages** for multi-page batches.
  - Always reads from lossless original PNGs and writes enhanced copies into `<session>/enhanced/` — originals are never overwritten and every edit is fully reversible.
- **Pure-Go PDF Export & Smart Compression**
  - Reorder pages (drag-and-drop or up/down), rotate individual pages, or remove unwanted pages from the export list.
  - Output page sizes: **A4**, **Letter**, or **Original**.
  - Compression presets:
    - **Email-Friendly** (`~150 DPI`, JPEG Q74) — turns massive raw scans into compact, email-ready PDFs.
    - **Balanced** (`~200 DPI`, JPEG Q82) — crisp text with compact size for everyday documents.
    - **Archival** (`300+ DPI` / original dimensions, JPEG Q92) — preserves maximum detail.
  - Native macOS Save File dialog, estimated & actual exported file size readouts, **Open in Finder**, and **Merge PDFs** for combining existing PDF files.
- **Local Documents Workspace**
  - Browse saved scan sessions and exported PDFs under `~/Pictures/CanonGSeriesDesk/`.
  - Live search by name, filter by Sessions or PDFs, inline rename, delete with confirmation, and **Reveal in Finder**.
- **Read-Only CUPS Printing Integration**
  - Discovers existing CUPS queues via `lpstat -p -d -v` (e.g., `G2010IPP` on `ipp://127.0.0.1:8632/ipp/print`), displays real printer status (`idle`, `printing`, `disabled`) and active jobs (`lpstat -o`), and submits jobs via `lp`.
  - Respects only options genuinely advertised by `lpoptions` — never fabricates ink levels or modifies system CUPS queues, PPDs, or local IPP bridges.
- **Settings, System Diagnostics & Native macOS Polish**
  - Persistent JSON settings (`~/Library/Application Support/CanonGDesk/settings.json`) for default output folder, filename template (`{date}`, `{time}`, `{page}`) with live preview, and default scan/enhancement/PDF presets.
  - Read-only **System Diagnostics** showing `scanimage` path & version, detected scanner ID, and CUPS printer status.
  - Custom macOS rounded-square blue scanner app icon and native translucent sidebar.

---

## Screenshots

| Home & Live Status | Scan (Single & Multi-Page) |
| :---: | :---: |
| ![Home & Live Status](docs/screenshots/Home%20%26%20Live%20Status.png) | ![Scan — Single & Multi-Page](docs/screenshots/Scan%20%28Single%20%26%20Multi-Page.png) |

| Document Enhancement (Before / After) | PDF Tools & Smart Compression |
| :---: | :---: |
| ![Document Enhancement — Before and After](docs/screenshots/Document%20Enhancement%20%28Before%20%3A%20After%29.png.jpeg) | ![PDF Tools & Smart Compression](docs/screenshots/PDF%20Tools%20%26%20Smart%20Compression.png) |

| Local Documents Workspace | Print & CUPS Queue |
| :---: | :---: |
| ![Local Documents Workspace](docs/screenshots/Local%20Documents%20Workspace.png) | ![Print & CUPS Queue](docs/screenshots/Print%20%26%20CUPS%20Queue.png) |

---

## Prerequisites

- **macOS** on Apple Silicon (`arm64`, macOS 12+)
- **Homebrew `sane-backends`** (`brew install sane-backends`) for USB flatbed scanning
- **Go** (`1.26+` / `1.27+`)
- **Node.js & npm** (for the React + Vite frontend)
- **Wails v3 CLI** (`v3.1.0+`)

> **Hardware Setup Guide:** See [`docs/CANON-G2410-MACOS-SETUP.md`](docs/CANON-G2410-MACOS-SETUP.md) for step-by-step SANE scanning verification and read-only CUPS printing notes for the Canon PIXMA G2410 / G2010 Series.

---

## Development & Build

### 1. Run in Development Mode (Hot Reload)

```bash
wails3 dev
```

### 2. Run Go Unit Tests

```bash
go test ./...
```

### 3. Build Production Binary

```bash
wails3 build
```

### 4. Package macOS `.app` Bundle

```bash
wails3 package
```

The compiled binary and macOS `.app` bundle are output to `bin/`.

---

## Project Architecture

```text
Canon-G-Desk/
├── main.go                    # Wails v3 entrypoint & window/service registration
├── scannerapp.go              # Wails bindings for SANE scanning + live progress events
├── enhanceapp.go              # Wails bindings for pure-Go enhancement & previews
├── pdfapp.go                  # Wails bindings for PDF export, merge & macOS dialogs
├── documentsapp.go            # Wails bindings for local workspace management
├── printerapp.go              # Wails bindings for read-only CUPS status & lp printing
├── settingsapp.go             # Wails bindings for persistent JSON settings & diagnostics
├── internal/
│   ├── scanner/               # Dynamic SANE discovery, PNG capture, progress & cancel
│   ├── enhancement/           # Pure-Go illumination leveling, presets & rotation
│   ├── pdf/                   # Pure-Go fpdf/pdfcpu export, compression & merging
│   ├── documents/             # ~/Pictures/CanonGSeriesDesk/ listing, search, rename, delete
│   ├── printer/               # Read-only lpstat/lpoptions parsing & lp job submission
│   └── settings/              # JSON settings persistence & read-only SANE/CUPS diagnostics
├── frontend/                  # React + TypeScript + Vite + Tailwind CSS v4 UI
├── build/                     # Custom macOS app icon, Info.plist & Wails v3 build config
└── docs/                      # Setup guide, discovery report, roadmap & screenshots
```

---

## Author & License

Created by **Moses Mwila — Zykar Solutions**.

Released under the **MIT License**.

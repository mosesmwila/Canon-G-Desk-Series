# Phase 0: Environment Discovery Report

**Date:** 2026-12-23
**Host:** macOS 27.2.1 (Build 26B131) — Apple Silicon (`arm64`)

## 1. Toolchain
- **Go:** `go1.27.5 darwin/arm64` (`/opt/homebrew/bin/go`)
- **Node/npm:** Available via `fnm`
- **Homebrew:** `/opt/homebrew/bin/brew`
- **SANE:** `scanimage (sane-backends) 1.4.0` (`/opt/homebrew/bin/scanimage`)
- **Wails CLI:** Not found in `PATH` — verify `~/go/bin` or install Wails v3

## 2. Scanner Capabilities (Verified)
- **Device ID:** `pixma:04A9183A_<YOUR_SERIAL>` (to be discovered dynamically via `scanimage -f "%d|%v|%m%n"`)
- **Reported Model:** `CANON Canon PIXMA G2010 Series`
- **Resolutions:** `75`, `150`, `300`, `600` DPI (default `75`; `200` DPI unsupported)
- **Color Modes:** `Color`, `Gray`, `Lineart` (default `Color`)
- **Source:** `Flatbed`
- **Scan Area:** `0–216.069 mm` (W) × `0–297.011 mm` (H)
- **Direct Output Formats:** `pnm`, `tiff`, `png`, `jpeg`, `pdf`
- **Calibration:** `--calibrate Once|Always|Never` (default `Once`)

## 3. Printing Infrastructure (Preserve Untouched)
- **Default Queue:** `G2010IPP`
- **Device URI:** `ipp://127.0.0.1:8632/ipp/print`
- **PPD:** `/etc/cups/ppd/G2010IPP.ppd`
- **Policy:** Read-only integration via CUPS (`lpstat`, `lp`, `lpoptions`) in Phase 5. Do not alter the local IPP bridge on port `8632` or the PPD.

## 4. Architecture Decisions
- **Original Scans:** Capture via `scanimage --format=png` into an isolated session folder under `~/Pictures/CanonGSeriesDesk/sessions/<id>/` so originals are never overwritten.
- **Progress & Cancel:** Run `scanimage -p` via Go `exec.CommandContext` and stream progress events to React via Wails events.
- **Enhancement & PDF (Phases 3–4):** Pure Go image processing (`image/draw`, `golang.org/x/image`) + PDF assembly (`github.com/phpdave11/gofpdf` or `pdfcpu`) to keep the Apple Silicon binary self-contained with no CGo/OpenCV dependency headaches.
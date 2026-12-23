# Canon PIXMA G2410 / G2010 Series — Apple Silicon macOS Setup Guide

This guide documents how **Canon G-Series Desk** communicates with the **Canon PIXMA G2410** (reported over USB as **Canon PIXMA G2010 Series**) on modern Apple Silicon macOS (`arm64`).

> **Important Safety Notice:**
> Canon G-Series Desk **never** replaces, modifies, or reinstalls macOS printer drivers, CUPS queues, `/etc/cups/ppd/G2010IPP.ppd`, or local IPP bridge services. All CUPS integration is strictly read-only inspection (`lpstat`, `lpoptions`) and standard print job submission (`lp`).

---

## 1. Scanning via SANE (`pixma` Backend)

Modern macOS does not ship an official Canon IJ Scan Utility for Apple Silicon G2410/G2010 USB models, but SANE's `pixma` backend supports the hardware natively over USB.

### Install `sane-backends` via Homebrew

```bash
brew install sane-backends
```

Confirm `scanimage` is installed (typically `/opt/homebrew/bin/scanimage` on Apple Silicon):

```bash
which scanimage
scanimage --version
```

### Verify Scanner Detection

Connect the Canon PIXMA G2410 via USB, power it on, and run:

```bash
scanimage -L
```

Example verified output:

```text
device `pixma:04A9183A_<YOUR_SERIAL>' is a CANON Canon PIXMA G2010 Series multi-function peripheral
```

Canon G-Series Desk discovers scanners dynamically using:

```bash
scanimage -f "%d|%v|%m%n"
```

### Verified Hardware Capabilities

| Capability | Verified Values | Notes |
| --- | --- | --- |
| **USB Device ID** | `pixma:04A9183A_<YOUR_SERIAL>` (serial varies per unit) | Discovered dynamically on launch and refresh |
| **Reported Model** | `CANON Canon PIXMA G2010 Series` | Shared USB family for G2410 / G2010 |
| **Source** | `Flatbed` only | No ADF on G2410/G2010 |
| **Color Modes** | `Color`, `Gray`, `Lineart` | Default `Color` |
| **Resolutions** | `75`, `150`, `300`, `600` DPI | **`200` DPI is NOT natively exposed** by this scanner and is intentionally omitted from the Scan UI |
| **Scan Area** | `0–216.069 mm` (W) × `0–297.011 mm` (H) | Covers A4 (`210×297`), Letter (`215.9×279.4`), and Full Flatbed (`216×297`) |
| **Capture Format** | Lossless PNG (`--format=png`) | Saved under `~/Pictures/CanonGSeriesDesk/sessions/<sessionId>/` |

### Quick Manual Scan Sanity Check (Optional)

```bash
scanimage -d "pixma:04A9183A_<YOUR_SERIAL>" --format=png --source Flatbed --mode Color --resolution 300 -p -o test-scan.png
```

---

## 2. Printing via CUPS & Local IPP Bridge (Read-Only)

On Apple Silicon macOS, a working Canon G2410 / G2010 print setup typically uses a CUPS queue (such as `G2010IPP`) backed by a local IPP bridge on port `8632`:

- **Queue Name:** `G2010IPP`
- **Device URI:** `ipp://127.0.0.1:8632/ipp/print`
- **PPD File:** `/etc/cups/ppd/G2010IPP.ppd`

### Read-Only Verification Commands

Verify your existing CUPS queue and status without modifying anything:

```bash
# List printers, default destination, and device URIs
lpstat -p -d -v

# Check active print queue jobs
lpstat -o

# Inspect options advertised by the queue (e.g., PageSize, ColorModel)
lpoptions -p G2010IPP -l
```

Example healthy output:

```text
printer G2010IPP is idle.  enabled since Tue Dec 22 12:36:06 2026
system default destination: G2010IPP
device for G2010IPP: ipp://127.0.0.1:8632/ipp/print
```

### How Canon G-Series Desk Prints

- **Discovery & Status:** Runs `lpstat -p -d -v`, `lpstat -o`, and `lpoptions -p <queue> -l` (read-only).
- **Job Submission:** Submits PDFs or images via standard CUPS `lp`:
  ```bash
  lp -d G2010IPP -n <copies> -o media=<A4|Letter> -- <file>
  ```
  Plus any color/grayscale flag actually advertised by `lpoptions -l` on that queue.
- **No Driver Interference:** Canon G-Series Desk does **not** run `lpadmin`, edit `/etc/cups/ppd/G2010IPP.ppd`, restart CUPS daemons, or touch port `8632`.

---

## 3. Troubleshooting

- **Scanner not detected in the app:**
  1. Confirm the printer is powered on and connected directly via USB.
  2. Run `scanimage -L` in Terminal. If macOS Image Capture or another scanning app has the USB interface claimed, close it and click **Refresh** in Canon G-Series Desk.
  3. Check **Settings → System Diagnostics** inside Canon G-Series Desk to confirm `scanimage` path and detected device ID.
- **Printer shows `disabled` or jobs stay queued:**
  - Verify your existing local IPP bridge on `127.0.0.1:8632` is running and check macOS **System Settings → Printers & Scanners** for `G2010IPP`.

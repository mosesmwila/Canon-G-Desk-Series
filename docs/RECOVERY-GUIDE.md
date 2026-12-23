# Canon PIXMA G2010 / G2410 — macOS Printing Technical Recovery Guide

> **Historical Note (Updated December 2026):**
> This document records the original **10 December 2026** printing recovery that restored USB printing for the Canon PIXMA G2010 / G2410 Series on Apple Silicon macOS.
> Since then:
> - **Scanning** is now handled cleanly via SANE (`pixma` backend) inside **Canon G-Series Desk** (see [`CANON-G2410-MACOS-SETUP.md`](CANON-G2410-MACOS-SETUP.md)).
> - The live local print bridge runs from `~/Library/Application Support/G2010PrintServer/` rather than `~/Developer/canon-g2010-macos`.
> - **Canon G-Series Desk** integrates with this queue strictly in **read-only** mode (`lpstat`, `lpoptions`, `lp`) and never modifies `/etc/cups/ppd/G2010IPP.ppd`, the `G2010IPP` queue, or port `8632`.

---

## 1. Architecture Overview

Modern Apple Silicon macOS dropped legacy Canon IJ USB drivers and deprecated raw PPD-only USB queues for many older G-Series models. To restore reliable printing without relying on unsupported vendor installers, printing is bridged locally through CUPS IPP Everywhere (`ippeveprinter`) and **Gutenprint 5.3.3**:

```text
macOS App / Canon G-Series Desk (`lp -d G2010IPP`)
        │
        ▼
CUPS Queue: G2010IPP
  URI: ipp://127.0.0.1:8632/ipp/print
  PPD: /etc/cups/ppd/G2010IPP.ppd
        │
        ▼
Local IPP Bridge (`ippeveprinter` listening on TCP port 8632)
  Managed from: ~/Library/Application Support/G2010PrintServer/
        │
        ▼
Gutenprint 5.3.3 Filter Pipeline (`rastertogutenprint.5.3`)
        │
        ▼
macOS CUPS USB Backend
  usb://Canon/G2010%20series?serial=<YOUR_SERIAL>
        │
        ▼
Canon PIXMA G2410 / G2010 Series (USB)
```

This architecture was verified end-to-end (including multi-page jobs such as a four-page web form) without requiring Rosetta or legacy Canon GUI drivers.

---

## 2. Core Components & Setup Summary

### A. Gutenprint 5.3.3

Gutenprint 5.3.3 provides the Canon PIXMA G2010/G2410 raster driver (`rastertogutenprint.5.3`) and PPD definitions used by the local bridge. Ensure Gutenprint 5.3.3 is installed and its CUPS filters remain intact under `/Library/Printers/Gutenprint.printerDriver/` and `/usr/libexec/cups/filter/`.

### B. Local `ippeveprinter` Bridge (Port `8632`)

The local IPP server runs from `~/Library/Application Support/G2010PrintServer/` (typically kept alive by a user `LaunchAgent`) and listens on TCP port `8632`:

- **IPP Endpoint:** `ipp://127.0.0.1:8632/ipp/print`
- **Wrapper Script:** Receives incoming IPP print jobs from `ippeveprinter`, renders them through Gutenprint 5.3.3, and forwards raw printer bytes over USB to the physical printer.

### C. CUPS Queue (`G2010IPP`)

The macOS CUPS queue is registered against the local IPP endpoint:

- **Queue Name:** `G2010IPP`
- **Device URI:** `ipp://127.0.0.1:8632/ipp/print`
- **PPD Path:** `/etc/cups/ppd/G2010IPP.ppd`

Example registration command (only needed if rebuilding a wiped queue after a clean macOS install):

```bash
lpadmin -p G2010IPP -E \
  -v ipp://127.0.0.1:8632/ipp/print \
  -P /etc/cups/ppd/G2010IPP.ppd
```

---

## 3. USB Serial Fix (`<YOUR_SERIAL>`)

Each Canon PIXMA G2410 / G2010 unit exposes a unique USB serial number. If the printer is replaced, or if a script references the wrong serial, USB delivery will fail silently or hang.

1. Connect and power on the printer, then look up your device's exact serial number:
   ```bash
   system_profiler SPUSBDataType | grep -A 12 -i "Canon\|G2010\|G2410"
   ```
2. Verify the exact CUPS USB device URI reported by macOS:
   ```bash
   /usr/libexec/cups/backend/usb
   ```
   Expected format:
   ```text
   direct usb://Canon/G2010%20series?serial=<YOUR_SERIAL> "Canon G2010 series" "Canon G2010 series" ...
   ```
3. Update any bridge configuration under `~/Library/Application Support/G2010PrintServer/` so it matches `<YOUR_SERIAL>` exactly.

---

## 4. Diagnostic Commands (Read-Only)

Run these commands whenever printing stalls or after a macOS update:

```bash
# 1. Full CUPS scheduler, queue, device URI, and active job status
lpstat -t

# 2. Confirm the printer is visible on the USB bus and check <YOUR_SERIAL>
system_profiler SPUSBDataType

# 3. Confirm CUPS USB backend can enumerate the Canon G2010 series
/usr/libexec/cups/backend/usb

# 4. Confirm the local IPP bridge is listening on TCP port 8632
lsof -nP -iTCP:8632 -sTCP:LISTEN
```

Healthy indicators:
- `lpstat -t` reports `printer G2010IPP is idle. enabled since ...` and `device for G2010IPP: ipp://127.0.0.1:8632/ipp/print`.
- `lsof -nP -iTCP:8632 -sTCP:LISTEN` shows `ippeveprinter` listening on `127.0.0.1:8632` (or localhost).
- `/usr/libexec/cups/backend/usb` lists `usb://Canon/G2010%20series?serial=<YOUR_SERIAL>`.

---

## 5. Security Warning — Port `8632`

> **Security Warning:**
> `ippeveprinter` listens on TCP port **`8632`** without authentication by default.
> - Always ensure the bridge is bound to **`127.0.0.1`** (loopback) or blocked on external interfaces by the macOS Application Firewall / `pf`.
> - **Do not** expose port `8632` on public Wi-Fi or untrusted LANs, as any host able to reach port `8632` could submit unauthenticated print jobs to your printer.
> - Confirm with `lsof -nP -iTCP:8632 -sTCP:LISTEN` that the listener is not unnecessarily exposed on `*:8632` on untrusted networks.

---

## 6. macOS Update Recovery Checklist

Major and point macOS updates occasionally reset CUPS permissions, pause queues, or unload user LaunchAgents. Walk through this checklist in order:

- [ ] **1. Check USB detection:** Run `system_profiler SPUSBDataType` and `/usr/libexec/cups/backend/usb` to confirm `<YOUR_SERIAL>` is enumerated.
- [ ] **2. Check local IPP bridge:** Run `lsof -nP -iTCP:8632 -sTCP:LISTEN`. If nothing is listening, reload the LaunchAgent pointing to `~/Library/Application Support/G2010PrintServer/`.
- [ ] **3. Check CUPS queue state:** Run `lpstat -t`. If `G2010IPP` is paused/disabled, re-enable it with `cupsenable G2010IPP` and `cupsaccept G2010IPP`.
- [ ] **4. Verify PPD & Gutenprint filters:** Confirm `/etc/cups/ppd/G2010IPP.ppd` exists and `/usr/libexec/cups/filter/rastertogutenprint.5.3` is executable and not quarantined by Gatekeeper.
- [ ] **5. Run a test print:** Submit a 1-page PDF (or a multi-page test such as a four-page web form) via `lp -d G2010IPP test.pdf` or from the **Print** tab in **Canon G-Series Desk**.
- [ ] **6. Verify scanner independently:** Run `scanimage -L` to confirm Homebrew `sane-backends` still sees the flatbed over USB (note: macOS Image Capture must not hold an exclusive lock on the USB device).

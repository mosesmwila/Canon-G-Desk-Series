package settings

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"changeme/internal/printer"
	"changeme/internal/scanner"
)

// Settings stores persistent user preferences for Canon G-Series Desk.
type Settings struct {
	OutputFolder       string `json:"outputFolder"`
	FilenameTemplate   string `json:"filenameTemplate"`
	DefaultScanMode    string `json:"defaultScanMode"`    // "single" or "multi"
	DefaultColorMode   string `json:"defaultColorMode"`   // "Color", "Gray", "Lineart"
	DefaultResolution  int    `json:"defaultResolution"`  // 75, 150, 300, 600
	DefaultPaperSize   string `json:"defaultPaperSize"`   // "A4", "Letter", "Full Flatbed"
	DefaultCompression string `json:"defaultCompression"` // "email", "balanced", "archival"
	DefaultEnhancement string `json:"defaultEnhancement"` // "original", "clean_document", "enhanced_colour"
}

// Diagnostics holds read-only system status for SANE and CUPS.
type Diagnostics struct {
	ScanimagePath       string `json:"scanimagePath"`
	ScanimageVersion    string `json:"scanimageVersion"`
	DetectedScannerID   string `json:"detectedScannerId"`
	DetectedScannerName string `json:"detectedScannerName"`
	CupsPrinterName     string `json:"cupsPrinterName"`
	CupsPrinterStatus   string `json:"cupsPrinterStatus"`
	CupsDeviceURI       string `json:"cupsDeviceUri"`
	SettingsFilePath    string `json:"settingsFilePath"`
}

// Service manages loading/saving JSON settings and reading system diagnostics.
type Service struct {
	filePath string
	mu       sync.Mutex
}

func NewService() *Service {
	home, err := os.UserHomeDir()
	if err != nil {
		return &Service{filePath: "settings.json"}
	}
	return &Service{
		filePath: filepath.Join(home, "Library", "Application Support", "CanonGDesk", "settings.json"),
	}
}

func NewServiceWithPath(filePath string) *Service {
	return &Service{filePath: filePath}
}

func DefaultSettings() Settings {
	home, _ := os.UserHomeDir()
	outDir := filepath.Join(home, "Pictures", "CanonGSeriesDesk")
	return Settings{
		OutputFolder:       outDir,
		FilenameTemplate:   "Scan_{date}_{time}",
		DefaultScanMode:    "single",
		DefaultColorMode:   "Color",
		DefaultResolution:  300,
		DefaultPaperSize:   "A4",
		DefaultCompression: "email",
		DefaultEnhancement: "original",
	}
}

func normalizeSettings(cfg Settings) Settings {
	def := DefaultSettings()
	if strings.TrimSpace(cfg.OutputFolder) == "" {
		cfg.OutputFolder = def.OutputFolder
	}
	if strings.TrimSpace(cfg.FilenameTemplate) == "" {
		cfg.FilenameTemplate = def.FilenameTemplate
	}
	if cfg.DefaultScanMode != "single" && cfg.DefaultScanMode != "multi" {
		cfg.DefaultScanMode = def.DefaultScanMode
	}
	switch cfg.DefaultColorMode {
	case "Color", "Gray", "Lineart":
	default:
		cfg.DefaultColorMode = def.DefaultColorMode
	}
	switch cfg.DefaultResolution {
	case 75, 150, 300, 600:
	default:
		cfg.DefaultResolution = def.DefaultResolution
	}
	switch cfg.DefaultPaperSize {
	case "A4", "Letter", "Full Flatbed":
	default:
		cfg.DefaultPaperSize = def.DefaultPaperSize
	}
	switch cfg.DefaultCompression {
	case "email", "balanced", "archival":
	default:
		cfg.DefaultCompression = def.DefaultCompression
	}
	switch cfg.DefaultEnhancement {
	case "original", "clean_document", "enhanced_colour":
	default:
		cfg.DefaultEnhancement = def.DefaultEnhancement
	}
	return cfg
}

// GetSettings loads settings from disk, falling back to defaults if not yet saved.
func (s *Service) GetSettings() (*Settings, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	data, err := os.ReadFile(s.filePath)
	if err != nil {
		if os.IsNotExist(err) {
			def := DefaultSettings()
			return &def, nil
		}
		return nil, fmt.Errorf("failed to read settings: %w", err)
	}

	var cfg Settings
	if err := json.Unmarshal(data, &cfg); err != nil {
		def := DefaultSettings()
		return &def, nil
	}
	normalized := normalizeSettings(cfg)
	return &normalized, nil
}

// SaveSettings validates and writes settings JSON to disk.
func (s *Service) SaveSettings(cfg Settings) (*Settings, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	normalized := normalizeSettings(cfg)
	if err := os.MkdirAll(filepath.Dir(s.filePath), 0o755); err != nil {
		return nil, fmt.Errorf("failed to create settings directory: %w", err)
	}

	raw, err := json.MarshalIndent(normalized, "", "  ")
	if err != nil {
		return nil, fmt.Errorf("failed to encode settings: %w", err)
	}
	if err := os.WriteFile(s.filePath, raw, 0o644); err != nil {
		return nil, fmt.Errorf("failed to write settings: %w", err)
	}
	return &normalized, nil
}

// ResetSettings restores default settings and saves them.
func (s *Service) ResetSettings() (*Settings, error) {
	return s.SaveSettings(DefaultSettings())
}

// GetDiagnostics performs read-only checks for scanimage, SANE devices, and CUPS printer status.
func (s *Service) GetDiagnostics() (*Diagnostics, error) {
	diag := &Diagnostics{
		SettingsFilePath: s.filePath,
	}

	// 1. scanimage path & version (read-only)
	scanimagePath, err := exec.LookPath("scanimage")
	if err != nil {
		if _, statErr := os.Stat("/opt/homebrew/bin/scanimage"); statErr == nil {
			scanimagePath = "/opt/homebrew/bin/scanimage"
		}
	}
	if scanimagePath != "" {
		diag.ScanimagePath = scanimagePath
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		out, verErr := exec.CommandContext(ctx, scanimagePath, "--version").CombinedOutput()
		cancel()
		if verErr == nil {
			firstLine := strings.Split(strings.TrimSpace(string(out)), "\n")[0]
			diag.ScanimageVersion = strings.TrimSpace(firstLine)
		}
	} else {
		diag.ScanimagePath = "Not found"
		diag.ScanimageVersion = "Install sane-backends via Homebrew"
	}

	// 2. SANE discovered scanner (read-only)
	scanSvc := scanner.NewService()
	if devs, err := scanSvc.DiscoverScanners(); err == nil && len(devs) > 0 {
		diag.DetectedScannerID = devs[0].ID
		diag.DetectedScannerName = strings.TrimSpace(devs[0].Vendor + " " + devs[0].Model)
	} else {
		diag.DetectedScannerID = "None detected"
		diag.DetectedScannerName = "No USB scanner connected"
	}

	// 3. CUPS printer status (strictly read-only via lpstat)
	printSvc := printer.NewService()
	if printers, err := printSvc.DiscoverPrinters(); err == nil && len(printers) > 0 {
		primary := printers[0]
		for _, p := range printers {
			if p.IsDefault {
				primary = p
				break
			}
		}
		diag.CupsPrinterName = primary.Name
		diag.CupsPrinterStatus = primary.Status
		diag.CupsDeviceURI = primary.DeviceURI
	} else {
		diag.CupsPrinterName = "None detected"
		diag.CupsPrinterStatus = "unavailable"
		diag.CupsDeviceURI = ""
	}

	return diag, nil
}

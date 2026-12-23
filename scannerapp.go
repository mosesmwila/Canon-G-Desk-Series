package main

import (
	"encoding/base64"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"changeme/internal/scanner"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// ScanProgress is emitted on the "scan:progress" Wails event during scanning.
type ScanProgress struct {
	Percent float64 `json:"percent"`
	Status  string  `json:"status"`
}

// ScannerApp wraps internal/scanner.Service for Wails v3 bindings.
type ScannerApp struct {
	svc *scanner.Service
	mu  sync.RWMutex
	app *application.App
}

func NewScannerApp() *ScannerApp {
	return &ScannerApp{
		svc: scanner.NewService(),
	}
}

func (s *ScannerApp) setApp(app *application.App) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.app = app
}

func (s *ScannerApp) emitProgress(percent float64, status string) {
	s.mu.RLock()
	app := s.app
	s.mu.RUnlock()
	if app != nil {
		app.Event.Emit("scan:progress", ScanProgress{
			Percent: percent,
			Status:  status,
		})
	}
}

// DiscoverScanners returns all connected SANE scanner devices.
func (s *ScannerApp) DiscoverScanners() ([]scanner.Device, error) {
	devices, err := s.svc.DiscoverScanners()
	if err != nil {
		return nil, err
	}
	if devices == nil {
		return []scanner.Device{}, nil
	}
	return devices, nil
}

// ScanPage scans a single page and emits live "scan:progress" events.
func (s *ScannerApp) ScanPage(opts scanner.ScanOptions) (*scanner.ScanResult, error) {
	return s.svc.ScanPage(opts, func(percent float64, status string) {
		s.emitProgress(percent, status)
	})
}

// CancelScan cancels the currently running scan if one is active.
func (s *ScannerApp) CancelScan() {
	s.svc.CancelScan()
}

// GetImageDataURL safely reads a scanned PNG from the CanonGSeriesDesk sessions directory
// and returns it as a base64 data URL for rendering in the WebView.
func (s *ScannerApp) GetImageDataURL(filePath string) (string, error) {
	if filePath == "" {
		return "", fmt.Errorf("file path is required")
	}

	home, err := os.UserHomeDir()
	if err != nil {
		return "", fmt.Errorf("could not resolve home directory: %w", err)
	}

	baseDir := filepath.Clean(filepath.Join(home, "Pictures", "CanonGSeriesDesk", "sessions"))
	cleanPath := filepath.Clean(filePath)

	rel, err := filepath.Rel(baseDir, cleanPath)
	if err != nil || strings.HasPrefix(rel, "..") || filepath.IsAbs(rel) {
		return "", fmt.Errorf("access denied: path outside scan sessions directory")
	}

	if !strings.EqualFold(filepath.Ext(cleanPath), ".png") {
		return "", fmt.Errorf("unsupported preview format: only PNG files are allowed")
	}

	data, err := os.ReadFile(cleanPath)
	if err != nil {
		return "", fmt.Errorf("failed to read scanned image: %w", err)
	}

	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(data), nil
}

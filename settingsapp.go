package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"

	"changeme/internal/settings"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// SettingsApp exposes persistent user settings, folder picking, and read-only diagnostics to Wails v3.
type SettingsApp struct {
	svc *settings.Service
	mu  sync.RWMutex
	app *application.App
	win application.Window
}

func NewSettingsApp() *SettingsApp {
	return &SettingsApp{
		svc: settings.NewService(),
	}
}

func (s *SettingsApp) setAppAndWindow(app *application.App, win application.Window) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.app = app
	s.win = win
}

func (s *SettingsApp) GetSettings() (*settings.Settings, error) {
	return s.svc.GetSettings()
}

func (s *SettingsApp) SaveSettings(cfg settings.Settings) (*settings.Settings, error) {
	return s.svc.SaveSettings(cfg)
}

func (s *SettingsApp) ResetSettings() (*settings.Settings, error) {
	return s.svc.ResetSettings()
}

func (s *SettingsApp) GetDiagnostics() (*settings.Diagnostics, error) {
	return s.svc.GetDiagnostics()
}

// PickOutputFolderDialog opens a native macOS folder picker for selecting the default output folder.
func (s *SettingsApp) PickOutputFolderDialog() (string, error) {
	s.mu.RLock()
	app := s.app
	win := s.win
	s.mu.RUnlock()

	if app == nil {
		return "", fmt.Errorf("application not initialized")
	}

	cfg, _ := s.svc.GetSettings()
	startDir := ""
	if cfg != nil && cfg.OutputFolder != "" {
		startDir = cfg.OutputFolder
	}
	if startDir == "" {
		home, _ := os.UserHomeDir()
		startDir = filepath.Join(home, "Pictures")
	}

	dialog := app.Dialog.OpenFile().
		SetTitle("Choose Output Folder").
		SetMessage("Select where Canon G-Series Desk stores scan sessions and PDFs").
		SetDirectory(startDir).
		SetButtonText("Select Folder").
		CanChooseDirectories(true).
		CanChooseFiles(false).
		CanCreateDirectories(true)

	if win != nil {
		dialog.AttachToWindow(win)
	}

	return dialog.PromptForSingleSelection()
}

// RevealFolderInFinder opens or reveals the output folder in macOS Finder.
func (s *SettingsApp) RevealFolderInFinder(folderPath string) error {
	clean := filepath.Clean(strings.TrimSpace(folderPath))
	if clean == "" || clean == "." {
		return fmt.Errorf("folder path is required")
	}
	_ = os.MkdirAll(clean, 0o755)
	return exec.Command("open", clean).Run()
}

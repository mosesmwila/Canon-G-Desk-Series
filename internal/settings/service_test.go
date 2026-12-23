package settings

import (
	"path/filepath"
	"testing"
)

func TestSettingsLoadSaveReset(t *testing.T) {
	tmpFile := filepath.Join(t.TempDir(), "settings.json")
	svc := NewServiceWithPath(tmpFile)

	// Defaults when file does not exist
	def, err := svc.GetSettings()
	if err != nil {
		t.Fatalf("GetSettings default: %v", err)
	}
	if def.DefaultResolution != 300 || def.DefaultPaperSize != "A4" || def.DefaultScanMode != "single" {
		t.Fatalf("unexpected defaults: %+v", def)
	}

	// Save custom settings
	custom := Settings{
		OutputFolder:       "/tmp/custom-scans",
		FilenameTemplate:   "Doc_{date}_{page}",
		DefaultScanMode:    "multi",
		DefaultColorMode:   "Gray",
		DefaultResolution:  600,
		DefaultPaperSize:   "Letter",
		DefaultCompression: "archival",
		DefaultEnhancement: "clean_document",
	}
	saved, err := svc.SaveSettings(custom)
	if err != nil {
		t.Fatalf("SaveSettings: %v", err)
	}
	if saved.DefaultScanMode != "multi" || saved.DefaultResolution != 600 || saved.FilenameTemplate != "Doc_{date}_{page}" {
		t.Fatalf("unexpected saved settings: %+v", saved)
	}

	// Reload from disk
	reloaded, err := svc.GetSettings()
	if err != nil {
		t.Fatalf("GetSettings reload: %v", err)
	}
	if reloaded.DefaultEnhancement != "clean_document" || reloaded.DefaultCompression != "archival" {
		t.Fatalf("unexpected reloaded settings: %+v", reloaded)
	}

	// Invalid values are normalized safely
	norm, err := svc.SaveSettings(Settings{DefaultResolution: 200, DefaultScanMode: "invalid"})
	if err != nil {
		t.Fatalf("SaveSettings normalize: %v", err)
	}
	if norm.DefaultResolution != 300 || norm.DefaultScanMode != "single" {
		t.Fatalf("expected invalid resolution/mode to normalize, got %+v", norm)
	}

	// Reset restores defaults
	reset, err := svc.ResetSettings()
	if err != nil {
		t.Fatalf("ResetSettings: %v", err)
	}
	if reset.DefaultScanMode != "single" || reset.DefaultCompression != "email" {
		t.Fatalf("unexpected reset settings: %+v", reset)
	}
}

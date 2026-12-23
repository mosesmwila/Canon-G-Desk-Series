package main

import (
	"encoding/base64"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"changeme/internal/enhancement"
)

// EnhancePreviewResult carries both original and enhanced preview data URLs alongside paths and settings.
type EnhancePreviewResult struct {
	OriginalPath    string  `json:"originalPath"`
	EnhancedPath    string  `json:"enhancedPath"`
	HasEnhancedFile bool    `json:"hasEnhancedFile"`
	OriginalDataURL string  `json:"originalDataUrl"`
	EnhancedDataURL string  `json:"enhancedDataUrl"`
	Preset          string  `json:"preset"`
	Brightness      float64 `json:"brightness"`
	Contrast        float64 `json:"contrast"`
	Rotation        int     `json:"rotation"`
}

// EnhanceApp exposes pure-Go document enhancement and preview bindings to Wails v3.
type EnhanceApp struct {
	svc *enhancement.Service
}

func NewEnhanceApp() *EnhanceApp {
	return &EnhanceApp{
		svc: enhancement.NewService(),
	}
}

func validateSessionImagePath(p string) (string, error) {
	if strings.TrimSpace(p) == "" {
		return "", fmt.Errorf("image path is required")
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", fmt.Errorf("could not resolve home directory: %w", err)
	}
	baseDir := filepath.Clean(filepath.Join(home, "Pictures", "CanonGSeriesDesk", "sessions"))
	cleanPath := filepath.Clean(p)
	rel, err := filepath.Rel(baseDir, cleanPath)
	if err != nil || strings.HasPrefix(rel, "..") || filepath.IsAbs(rel) {
		return "", fmt.Errorf("access denied: path outside scan sessions directory")
	}
	if !strings.EqualFold(filepath.Ext(cleanPath), ".png") {
		return "", fmt.Errorf("only PNG scan files are supported")
	}
	return cleanPath, nil
}

// PreviewEnhancement generates fast in-memory Before/After base64 PNG previews for interactive editing.
func (e *EnhanceApp) PreviewEnhancement(opts enhancement.EnhanceOptions) (*EnhancePreviewResult, error) {
	cleanPath, err := validateSessionImagePath(opts.SourcePath)
	if err != nil {
		return nil, err
	}
	opts.SourcePath = cleanPath

	origBytes, enhBytes, err := e.svc.PreviewEnhancement(opts, 1200)
	if err != nil {
		return nil, err
	}

	enhPath := enhancement.EnhancedPathFor(cleanPath)
	_, statErr := os.Stat(enhPath)

	return &EnhancePreviewResult{
		OriginalPath:    cleanPath,
		EnhancedPath:    enhPath,
		HasEnhancedFile: statErr == nil,
		OriginalDataURL: "data:image/png;base64," + base64.StdEncoding.EncodeToString(origBytes),
		EnhancedDataURL: "data:image/png;base64," + base64.StdEncoding.EncodeToString(enhBytes),
		Preset:          opts.Preset,
		Brightness:      opts.Brightness,
		Contrast:        opts.Contrast,
		Rotation:        opts.Rotation,
	}, nil
}

// EnhancePage saves the full-resolution enhanced PNG into `<sessionDir>/enhanced/` (leaving the original untouched)
// and returns preview data URLs for both original and enhanced images.
func (e *EnhanceApp) EnhancePage(opts enhancement.EnhanceOptions) (*EnhancePreviewResult, error) {
	cleanPath, err := validateSessionImagePath(opts.SourcePath)
	if err != nil {
		return nil, err
	}
	opts.SourcePath = cleanPath

	res, err := e.svc.EnhancePage(opts)
	if err != nil {
		return nil, err
	}

	origBytes, enhBytes, err := e.svc.PreviewEnhancement(opts, 1200)
	if err != nil {
		return nil, err
	}

	hasEnh := res.EnhancedPath != res.OriginalPath
	return &EnhancePreviewResult{
		OriginalPath:    res.OriginalPath,
		EnhancedPath:    res.EnhancedPath,
		HasEnhancedFile: hasEnh,
		OriginalDataURL: "data:image/png;base64," + base64.StdEncoding.EncodeToString(origBytes),
		EnhancedDataURL: "data:image/png;base64," + base64.StdEncoding.EncodeToString(enhBytes),
		Preset:          res.Preset,
		Brightness:      res.Brightness,
		Contrast:        res.Contrast,
		Rotation:        res.Rotation,
	}, nil
}

// GetPagePreviewPair returns base64 preview URLs for the original PNG and any saved enhanced version.
func (e *EnhanceApp) GetPagePreviewPair(originalPath string) (*EnhancePreviewResult, error) {
	cleanPath, err := validateSessionImagePath(originalPath)
	if err != nil {
		return nil, err
	}

	origRaw, err := os.ReadFile(cleanPath)
	if err != nil {
		return nil, fmt.Errorf("failed to read original image: %w", err)
	}
	origURL := "data:image/png;base64," + base64.StdEncoding.EncodeToString(origRaw)

	enhPath := enhancement.EnhancedPathFor(cleanPath)
	if enhRaw, err := os.ReadFile(enhPath); err == nil {
		return &EnhancePreviewResult{
			OriginalPath:    cleanPath,
			EnhancedPath:    enhPath,
			HasEnhancedFile: true,
			OriginalDataURL: origURL,
			EnhancedDataURL: "data:image/png;base64," + base64.StdEncoding.EncodeToString(enhRaw),
			Preset:          enhancement.PresetOriginal,
		}, nil
	}

	return &EnhancePreviewResult{
		OriginalPath:    cleanPath,
		EnhancedPath:    cleanPath,
		HasEnhancedFile: false,
		OriginalDataURL: origURL,
		EnhancedDataURL: origURL,
		Preset:          enhancement.PresetOriginal,
	}, nil
}

// RevertPage deletes the saved file in `enhanced/` so the page reverts cleanly to the lossless original.
func (e *EnhanceApp) RevertPage(originalPath string) error {
	cleanPath, err := validateSessionImagePath(originalPath)
	if err != nil {
		return err
	}
	return e.svc.RevertPage(cleanPath)
}

// EnhanceAllPages applies the given preset and adjustments to every page in a session,
// writing enhanced outputs to `<sessionDir>/enhanced/` while keeping all lossless originals untouched.
func (e *EnhanceApp) EnhanceAllPages(sourcePaths []string, preset string, brightness, contrast float64, rotation int) ([]*EnhancePreviewResult, error) {
	if len(sourcePaths) == 0 {
		return []*EnhancePreviewResult{}, nil
	}
	results := make([]*EnhancePreviewResult, 0, len(sourcePaths))
	for _, p := range sourcePaths {
		res, err := e.EnhancePage(enhancement.EnhanceOptions{
			SourcePath: p,
			Preset:     preset,
			Brightness: brightness,
			Contrast:   contrast,
			Rotation:   rotation,
		})
		if err != nil {
			return nil, err
		}
		results = append(results, res)
	}
	return results, nil
}

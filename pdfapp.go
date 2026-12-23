package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"sync"

	"changeme/internal/enhancement"
	"changeme/internal/pdf"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// ExportResult describes a freshly exported or merged PDF file.
type ExportResult struct {
	FilePath  string `json:"filePath"`
	SizeBytes int64  `json:"sizeBytes"`
	PageCount int    `json:"pageCount"`
}

// SessionInfo summarizes a saved flatbed scan session on disk.
type SessionInfo struct {
	SessionID   string            `json:"sessionId"`
	PagePaths   []string          `json:"pagePaths"`
	EnhancedMap map[string]string `json:"enhancedMap"` // originalPath -> enhancedPath (when present)
	PageCount   int               `json:"pageCount"`
	TotalBytes  int64             `json:"totalBytes"`
}

// PdfApp wraps internal/pdf.Service and native macOS file dialogs for Wails v3 bindings.
type PdfApp struct {
	svc *pdf.Service
	mu  sync.RWMutex
	app *application.App
	win application.Window
}

func NewPdfApp() *PdfApp {
	return &PdfApp{
		svc: pdf.NewService(),
	}
}

func (p *PdfApp) setAppAndWindow(app *application.App, win application.Window) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.app = app
	p.win = win
}

// SavePDFDialog opens the native macOS Save File dialog and returns the chosen path (empty if cancelled).
func (p *PdfApp) SavePDFDialog(defaultFilename string) (string, error) {
	p.mu.RLock()
	app := p.app
	win := p.win
	p.mu.RUnlock()

	if app == nil {
		return "", fmt.Errorf("application not initialized")
	}

	if strings.TrimSpace(defaultFilename) == "" {
		defaultFilename = "CanonGDesk-Scan.pdf"
	}
	if !strings.EqualFold(filepath.Ext(defaultFilename), ".pdf") {
		defaultFilename += ".pdf"
	}

	home, _ := os.UserHomeDir()
	defaultDir := filepath.Join(home, "Pictures", "CanonGSeriesDesk", "exports")
	_ = os.MkdirAll(defaultDir, 0o755)

	dialog := app.Dialog.SaveFile().
		SetMessage("Choose where to save your PDF").
		SetDirectory(defaultDir).
		SetFilename(defaultFilename).
		SetButtonText("Save PDF").
		AddFilter("PDF Document", "*.pdf").
		CanCreateDirectories(true)

	if win != nil {
		dialog.AttachToWindow(win)
	}

	return dialog.PromptForSingleSelection()
}

// OpenPDFsDialog opens the native macOS Open File dialog to select multiple PDF files for merging.
func (p *PdfApp) OpenPDFsDialog() ([]string, error) {
	p.mu.RLock()
	app := p.app
	win := p.win
	p.mu.RUnlock()

	if app == nil {
		return nil, fmt.Errorf("application not initialized")
	}

	home, _ := os.UserHomeDir()
	defaultDir := filepath.Join(home, "Pictures", "CanonGSeriesDesk", "exports")
	_ = os.MkdirAll(defaultDir, 0o755)

	dialog := app.Dialog.OpenFile().
		SetTitle("Select PDFs to Merge").
		SetMessage("Select two or more PDF documents").
		SetDirectory(defaultDir).
		SetButtonText("Select PDFs").
		AddFilter("PDF Documents", "*.pdf").
		CanChooseFiles(true).
		CanChooseDirectories(false)

	if win != nil {
		dialog.AttachToWindow(win)
	}

	paths, err := dialog.PromptForMultipleSelection()
	if err != nil {
		return nil, err
	}
	if paths == nil {
		return []string{}, nil
	}
	return paths, nil
}

// ExportPDF exports the ordered/rotated pages into a compressed PDF and returns its file metadata.
func (p *PdfApp) ExportPDF(opts pdf.ExportOptions) (*ExportResult, error) {
	outPath, err := p.svc.ExportPDF(opts)
	if err != nil {
		return nil, err
	}
	info, err := os.Stat(outPath)
	if err != nil {
		return nil, fmt.Errorf("exported PDF could not be inspected: %w", err)
	}
	return &ExportResult{
		FilePath:  outPath,
		SizeBytes: info.Size(),
		PageCount: len(opts.Pages),
	}, nil
}

// MergePDFs merges multiple existing PDF files into outputPath.
func (p *PdfApp) MergePDFs(inputPaths []string, outputPath string) (*ExportResult, error) {
	outPath, err := p.svc.MergePDFs(inputPaths, outputPath)
	if err != nil {
		return nil, err
	}
	info, err := os.Stat(outPath)
	if err != nil {
		return nil, fmt.Errorf("merged PDF could not be inspected: %w", err)
	}
	return &ExportResult{
		FilePath:  outPath,
		SizeBytes: info.Size(),
		PageCount: len(inputPaths),
	}, nil
}

// EstimateExportSize estimates the output PDF file size in bytes for the given images and preset.
func (p *PdfApp) EstimateExportSize(imagePaths []string, compression string) (int64, error) {
	return p.svc.EstimateExportSize(imagePaths, compression)
}

// ReorderPages moves a page from fromIndex to toIndex.
func (p *PdfApp) ReorderPages(pages []pdf.PageSpec, fromIndex, toIndex int) ([]pdf.PageSpec, error) {
	return p.svc.ReorderPages(pages, fromIndex, toIndex)
}

// DeletePage removes a page from the export list (without modifying source PNGs).
func (p *PdfApp) DeletePage(pages []pdf.PageSpec, index int) ([]pdf.PageSpec, error) {
	return p.svc.DeletePage(pages, index)
}

// RotatePage rotates a page by deltaDegrees (normalized to 0/90/180/270).
func (p *PdfApp) RotatePage(pages []pdf.PageSpec, index, deltaDegrees int) ([]pdf.PageSpec, error) {
	return p.svc.RotatePage(pages, index, deltaDegrees)
}

// ListSessions returns saved scan sessions from ~/Pictures/CanonGSeriesDesk/sessions (newest first).
func (p *PdfApp) ListSessions() ([]SessionInfo, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return nil, fmt.Errorf("could not resolve home directory: %w", err)
	}
	sessionsRoot := filepath.Join(home, "Pictures", "CanonGSeriesDesk", "sessions")
	entries, err := os.ReadDir(sessionsRoot)
	if err != nil {
		if os.IsNotExist(err) {
			return []SessionInfo{}, nil
		}
		return nil, fmt.Errorf("failed to read sessions directory: %w", err)
	}

	var sessions []SessionInfo
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		dirPath := filepath.Join(sessionsRoot, entry.Name())
		files, err := os.ReadDir(dirPath)
		if err != nil {
			continue
		}
		var pagePaths []string
		var totalBytes int64
		for _, f := range files {
			if f.IsDir() || !strings.EqualFold(filepath.Ext(f.Name()), ".png") {
				continue
			}
			full := filepath.Join(dirPath, f.Name())
			pagePaths = append(pagePaths, full)
			if info, statErr := f.Info(); statErr == nil {
				totalBytes += info.Size()
			}
		}
		if len(pagePaths) == 0 {
			continue
		}
		sort.Strings(pagePaths)
		enhancedMap := make(map[string]string)
		for _, orig := range pagePaths {
			enh := enhancement.EnhancedPathFor(orig)
			if _, statErr := os.Stat(enh); statErr == nil {
				enhancedMap[orig] = enh
			}
		}
		sessions = append(sessions, SessionInfo{
			SessionID:   entry.Name(),
			PagePaths:   pagePaths,
			EnhancedMap: enhancedMap,
			PageCount:   len(pagePaths),
			TotalBytes:  totalBytes,
		})
	}

	// Sort newest session first (session IDs are YYYYMMDD-HHMMSS)
	sort.Slice(sessions, func(i, j int) bool {
		return sessions[i].SessionID > sessions[j].SessionID
	})

	if sessions == nil {
		return []SessionInfo{}, nil
	}
	return sessions, nil
}

// OpenInFinder reveals the exported file in macOS Finder (`open -R <path>`).
func (p *PdfApp) OpenInFinder(filePath string) error {
	cleanPath := filepath.Clean(strings.TrimSpace(filePath))
	if cleanPath == "" || cleanPath == "." {
		return fmt.Errorf("file path is required")
	}
	if _, err := os.Stat(cleanPath); err != nil {
		return fmt.Errorf("file not found: %w", err)
	}
	return exec.Command("open", "-R", cleanPath).Run()
}

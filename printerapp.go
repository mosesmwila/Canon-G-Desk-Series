package main

import (
	"fmt"
	"os"
	"path/filepath"
	"sync"

	"changeme/internal/printer"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// PrinterApp exposes read-only CUPS discovery/status and standard `lp` printing to Wails v3.
type PrinterApp struct {
	svc *printer.Service
	mu  sync.RWMutex
	app *application.App
	win application.Window
}

func NewPrinterApp() *PrinterApp {
	return &PrinterApp{
		svc: printer.NewService(),
	}
}

func (p *PrinterApp) setAppAndWindow(app *application.App, win application.Window) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.app = app
	p.win = win
}

// DiscoverPrinters discovers CUPS printers via `lpstat -p -d -v` and advertised options via `lpoptions -l`.
func (p *PrinterApp) DiscoverPrinters() ([]printer.Printer, error) {
	return p.svc.DiscoverPrinters()
}

// GetActiveJobs returns active CUPS jobs via `lpstat -o`.
func (p *PrinterApp) GetActiveJobs() ([]printer.PrintJob, error) {
	return p.svc.GetActiveJobs()
}

// SubmitPrintJob submits a file to CUPS via `lp`.
func (p *PrinterApp) SubmitPrintJob(opts printer.PrintOptions) (*printer.PrintJobResult, error) {
	return p.svc.SubmitPrintJob(opts)
}

// PickPrintableFileDialog opens a native macOS Open File dialog to choose a PDF or image to print.
func (p *PrinterApp) PickPrintableFileDialog() (string, error) {
	p.mu.RLock()
	app := p.app
	win := p.win
	p.mu.RUnlock()

	if app == nil {
		return "", fmt.Errorf("application not initialized")
	}

	home, _ := os.UserHomeDir()
	defaultDir := filepath.Join(home, "Pictures", "CanonGSeriesDesk")
	if _, err := os.Stat(defaultDir); os.IsNotExist(err) {
		defaultDir = filepath.Join(home, "Documents")
	}

	dialog := app.Dialog.OpenFile().
		SetTitle("Select Document to Print").
		SetMessage("Choose a PDF or image file to send to your printer").
		SetDirectory(defaultDir).
		SetButtonText("Select File").
		AddFilter("Printable Documents", "*.pdf;*.png;*.jpg;*.jpeg").
		CanChooseFiles(true).
		CanChooseDirectories(false)

	if win != nil {
		dialog.AttachToWindow(win)
	}

	return dialog.PromptForSingleSelection()
}

package main

import (
	"embed"
	"log"

	"github.com/wailsapp/wails/v3/pkg/application"
)

//go:embed all:frontend/dist
var assets embed.FS

func init() {
	application.RegisterEvent[ScanProgress]("scan:progress")
}

func main() {
	scannerApp := NewScannerApp()
	pdfApp := NewPdfApp()
	enhanceApp := NewEnhanceApp()
	documentsApp := NewDocumentsApp()
	printerApp := NewPrinterApp()
	settingsApp := NewSettingsApp()

	app := application.New(application.Options{
		Name:        "Canon G-Series Desk",
		Description: "A native macOS desktop utility for scanning, enhancing, organizing, and printing documents with Canon PIXMA G-Series printers using SANE and CUPS.",
		Services: []application.Service{
			application.NewService(&GreetService{}),
			application.NewService(scannerApp),
			application.NewService(pdfApp),
			application.NewService(enhanceApp),
			application.NewService(documentsApp),
			application.NewService(printerApp),
			application.NewService(settingsApp),
		},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(assets),
		},
		Mac: application.MacOptions{
			ApplicationShouldTerminateAfterLastWindowClosed: true,
		},
	})

	scannerApp.setApp(app)

	win := app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:     "Canon G-Series Desk",
		Width:     1120,
		Height:    740,
		MinWidth:  900,
		MinHeight: 620,
		Mac: application.MacWindow{
			InvisibleTitleBarHeight: 44,
			Backdrop:                application.MacBackdropTranslucent,
			TitleBar:                application.MacTitleBarHiddenInset,
		},
		BackgroundColour: application.NewRGB(245, 245, 247),
		URL:              "/",
	})

	pdfApp.setAppAndWindow(app, win)
	printerApp.setAppAndWindow(app, win)
	settingsApp.setAppAndWindow(app, win)

	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}

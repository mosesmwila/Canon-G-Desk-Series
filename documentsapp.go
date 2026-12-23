package main

import "changeme/internal/documents"

// DocumentsApp exposes the local CanonGSeriesDesk workspace service to Wails v3.
type DocumentsApp struct {
	svc *documents.Service
}

func NewDocumentsApp() *DocumentsApp {
	return &DocumentsApp{
		svc: documents.NewService(),
	}
}

// ListItems lists saved scan sessions and exported PDFs under ~/Pictures/CanonGSeriesDesk/.
func (d *DocumentsApp) ListItems(query string) ([]documents.DocumentItem, error) {
	return d.svc.ListItems(query)
}

// RenameItem safely renames a scan session directory or exported PDF.
func (d *DocumentsApp) RenameItem(itemPath, newName string) (string, error) {
	return d.svc.RenameItem(itemPath, newName)
}

// DeleteItem deletes a scan session directory or exported PDF inside the workspace.
func (d *DocumentsApp) DeleteItem(itemPath string) error {
	return d.svc.DeleteItem(itemPath)
}

// RevealInFinder reveals the item in macOS Finder (`open -R`).
func (d *DocumentsApp) RevealInFinder(itemPath string) error {
	return d.svc.RevealInFinder(itemPath)
}

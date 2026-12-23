package documents

import (
	"os"
	"path/filepath"
	"testing"
)

func TestDocumentsListSearchRenameDelete(t *testing.T) {
	root := t.TempDir()
	sessionDir := filepath.Join(root, "sessions", "20261223-140000")
	exportsDir := filepath.Join(root, "exports")
	if err := os.MkdirAll(sessionDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(exportsDir, 0o755); err != nil {
		t.Fatal(err)
	}

	if err := os.WriteFile(filepath.Join(sessionDir, "page_001.png"), []byte("pngdata"), 0o644); err != nil {
		t.Fatal(err)
	}
	pdfPath := filepath.Join(exportsDir, "Invoice-Dec.pdf")
	if err := os.WriteFile(pdfPath, []byte("%PDF-1.4\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	svc := NewServiceWithRoot(root)

	// List all
	all, err := svc.ListItems("")
	if err != nil {
		t.Fatalf("ListItems: %v", err)
	}
	if len(all) != 2 {
		t.Fatalf("expected 2 items, got %d", len(all))
	}

	// Search by name
	found, err := svc.ListItems("invoice")
	if err != nil {
		t.Fatalf("ListItems search: %v", err)
	}
	if len(found) != 1 || found[0].Kind != KindPDF || found[0].Name != "Invoice-Dec.pdf" {
		t.Fatalf("unexpected search result: %+v", found)
	}

	// Rename PDF (auto-preserves .pdf extension)
	renamedPDF, err := svc.RenameItem(pdfPath, "Invoice-Final")
	if err != nil {
		t.Fatalf("RenameItem pdf: %v", err)
	}
	if filepath.Base(renamedPDF) != "Invoice-Final.pdf" {
		t.Fatalf("expected Invoice-Final.pdf, got %s", filepath.Base(renamedPDF))
	}

	// Rename session
	renamedSession, err := svc.RenameItem(sessionDir, "Tax-Receipts")
	if err != nil {
		t.Fatalf("RenameItem session: %v", err)
	}
	if filepath.Base(renamedSession) != "Tax-Receipts" {
		t.Fatalf("expected Tax-Receipts, got %s", filepath.Base(renamedSession))
	}

	// Path traversal protection
	if _, err := svc.RenameItem(renamedPDF, "../evil.pdf"); err == nil {
		t.Fatalf("expected error on path traversal rename")
	}
	if err := svc.DeleteItem(filepath.Join(root, "sessions")); err == nil {
		t.Fatalf("expected error when deleting protected sessions folder")
	}

	// Delete both items
	if err := svc.DeleteItem(renamedPDF); err != nil {
		t.Fatalf("DeleteItem pdf: %v", err)
	}
	if err := svc.DeleteItem(renamedSession); err != nil {
		t.Fatalf("DeleteItem session: %v", err)
	}

	remaining, err := svc.ListItems("")
	if err != nil {
		t.Fatalf("ListItems after delete: %v", err)
	}
	if len(remaining) != 0 {
		t.Fatalf("expected 0 items after delete, got %d", len(remaining))
	}
}

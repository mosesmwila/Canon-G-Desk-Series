package pdf

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"testing"
)

func createSyntheticPNG(t *testing.T, dir, name string, width, height int) string {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, width, height))
	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			img.SetRGBA(x, y, color.RGBA{
				R: uint8((x * 255) / width),
				G: uint8((y * 255) / height),
				B: uint8(((x ^ y) * 7) % 256),
				A: 255,
			})
		}
	}
	p := filepath.Join(dir, name)
	f, err := os.Create(p)
	if err != nil {
		t.Fatalf("create png: %v", err)
	}
	defer f.Close()
	if err := png.Encode(f, img); err != nil {
		t.Fatalf("encode png: %v", err)
	}
	return p
}

func TestExportPDFCompressionPresetsAndOriginalUntouched(t *testing.T) {
	tmpDir := t.TempDir()
	// High-res image (~300 DPI A4-like dimensions) to exercise downsampling
	img1 := createSyntheticPNG(t, tmpDir, "page_001.png", 2480, 3508)
	img2 := createSyntheticPNG(t, tmpDir, "page_002.png", 2480, 3508)

	origInfo1, err := os.Stat(img1)
	if err != nil {
		t.Fatalf("stat img1: %v", err)
	}

	svc := NewService()

	emailOut := filepath.Join(tmpDir, "email.pdf")
	balancedOut := filepath.Join(tmpDir, "balanced.pdf")
	archivalOut := filepath.Join(tmpDir, "archival.pdf")

	pages := []PageSpec{
		{FilePath: img1, Rotation: 0},
		{FilePath: img2, Rotation: 90},
	}

	if _, err := svc.ExportPDF(ExportOptions{
		Pages:           pages,
		PageSize:        "A4",
		Compression:     "email",
		DestinationPath: emailOut,
	}); err != nil {
		t.Fatalf("ExportPDF email failed: %v", err)
	}

	if _, err := svc.ExportPDF(ExportOptions{
		Pages:           pages,
		PageSize:        "Letter",
		Compression:     "balanced",
		DestinationPath: balancedOut,
	}); err != nil {
		t.Fatalf("ExportPDF balanced failed: %v", err)
	}

	if _, err := svc.ExportPDF(ExportOptions{
		Pages:           pages,
		PageSize:        "Original",
		Compression:     "archival",
		DestinationPath: archivalOut,
	}); err != nil {
		t.Fatalf("ExportPDF archival failed: %v", err)
	}

	emailBytes, err := os.ReadFile(emailOut)
	if err != nil {
		t.Fatalf("read email pdf: %v", err)
	}
	if !bytes.HasPrefix(emailBytes, []byte("%PDF-")) {
		t.Fatalf("email output is not a valid PDF")
	}

	balancedInfo, _ := os.Stat(balancedOut)
	archivalInfo, _ := os.Stat(archivalOut)

	if int64(len(emailBytes)) >= archivalInfo.Size() {
		t.Fatalf("expected email PDF (%d bytes) to be smaller than archival PDF (%d bytes)", len(emailBytes), archivalInfo.Size())
	}
	if balancedInfo.Size() >= archivalInfo.Size() {
		t.Fatalf("expected balanced PDF (%d bytes) to be smaller than archival PDF (%d bytes)", balancedInfo.Size(), archivalInfo.Size())
	}

	// Verify original PNG is completely untouched
	afterInfo1, err := os.Stat(img1)
	if err != nil {
		t.Fatalf("stat img1 after export: %v", err)
	}
	if origInfo1.Size() != afterInfo1.Size() || !origInfo1.ModTime().Equal(afterInfo1.ModTime()) {
		t.Fatalf("original PNG was modified during export")
	}
}

func TestMergePDFs(t *testing.T) {
	tmpDir := t.TempDir()
	img1 := createSyntheticPNG(t, tmpDir, "p1.png", 600, 800)
	img2 := createSyntheticPNG(t, tmpDir, "p2.png", 600, 800)

	svc := NewService()
	pdf1 := filepath.Join(tmpDir, "first.pdf")
	pdf2 := filepath.Join(tmpDir, "second.pdf")
	merged := filepath.Join(tmpDir, "merged.pdf")

	if _, err := svc.ExportPDF(ExportOptions{
		Pages:           []PageSpec{{FilePath: img1, Rotation: 0}},
		PageSize:        "A4",
		Compression:     "email",
		DestinationPath: pdf1,
	}); err != nil {
		t.Fatalf("export pdf1: %v", err)
	}

	if _, err := svc.ExportPDF(ExportOptions{
		Pages:           []PageSpec{{FilePath: img2, Rotation: 180}},
		PageSize:        "A4",
		Compression:     "email",
		DestinationPath: pdf2,
	}); err != nil {
		t.Fatalf("export pdf2: %v", err)
	}

	out, err := svc.MergePDFs([]string{pdf1, pdf2}, merged)
	if err != nil {
		t.Fatalf("MergePDFs failed: %v", err)
	}
	data, err := os.ReadFile(out)
	if err != nil {
		t.Fatalf("read merged pdf: %v", err)
	}
	if !bytes.HasPrefix(data, []byte("%PDF-")) {
		t.Fatalf("merged output is not a valid PDF")
	}
}

func TestPageHelpers(t *testing.T) {
	svc := NewService()
	pages := []PageSpec{
		{FilePath: "a.png", Rotation: 0},
		{FilePath: "b.png", Rotation: 90},
		{FilePath: "c.png", Rotation: 180},
	}

	reordered, err := svc.ReorderPages(pages, 2, 0)
	if err != nil {
		t.Fatalf("ReorderPages: %v", err)
	}
	if reordered[0].FilePath != "c.png" || reordered[1].FilePath != "a.png" || reordered[2].FilePath != "b.png" {
		t.Fatalf("unexpected reorder result: %+v", reordered)
	}

	rotated, err := svc.RotatePage(reordered, 0, 90)
	if err != nil {
		t.Fatalf("RotatePage: %v", err)
	}
	if rotated[0].Rotation != 270 {
		t.Fatalf("expected 270, got %d", rotated[0].Rotation)
	}

	deleted, err := svc.DeletePage(rotated, 1)
	if err != nil {
		t.Fatalf("DeletePage: %v", err)
	}
	if len(deleted) != 2 || deleted[0].FilePath != "c.png" || deleted[1].FilePath != "b.png" {
		t.Fatalf("unexpected delete result: %+v", deleted)
	}
}

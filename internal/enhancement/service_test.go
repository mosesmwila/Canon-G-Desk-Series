package enhancement

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"testing"
)

func createDimDocumentPNG(t *testing.T, dir, name string) string {
	t.Helper()
	w, h := 320, 440
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			// Dim shadowed paper gradient (175..210)
			paper := uint8(175 + (x*35)/w)
			c := color.RGBA{R: paper, G: paper, B: paper - 5, A: 255}
			// Dark text stripe
			if y >= 100 && y <= 115 && x >= 40 && x <= 260 {
				c = color.RGBA{R: 45, G: 45, B: 50, A: 255}
			}
			// Red/blue colored stamp block
			if y >= 260 && y <= 310 && x >= 180 && x <= 260 {
				c = color.RGBA{R: 185, G: 40, B: 45, A: 255}
			}
			img.SetRGBA(x, y, c)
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

func TestEnhancePageCleanDocumentAndReversible(t *testing.T) {
	sessionDir := t.TempDir()
	origPath := createDimDocumentPNG(t, sessionDir, "page_001.png")
	origBefore, err := os.ReadFile(origPath)
	if err != nil {
		t.Fatalf("read original: %v", err)
	}

	svc := NewService()

	res, err := svc.EnhancePage(EnhanceOptions{
		SourcePath: origPath,
		Preset:     PresetCleanDocument,
		Brightness: 5,
		Contrast:   10,
		Rotation:   90,
	})
	if err != nil {
		t.Fatalf("EnhancePage clean_document failed: %v", err)
	}

	expectedOut := filepath.Join(sessionDir, "enhanced", "page_001.png")
	if res.EnhancedPath != expectedOut {
		t.Fatalf("expected output %q, got %q", expectedOut, res.EnhancedPath)
	}

	enhImg, err := loadImage(res.EnhancedPath)
	if err != nil {
		t.Fatalf("load enhanced image: %v", err)
	}
	// 90-degree rotation swaps 320x440 -> 440x320
	if enhImg.Bounds().Dx() != 440 || enhImg.Bounds().Dy() != 320 {
		t.Fatalf("expected rotated dimensions 440x320, got %dx%d", enhImg.Bounds().Dx(), enhImg.Bounds().Dy())
	}

	// Verify paper background got brighter than original dim paper (~175..210)
	r, g, b, _ := enhImg.At(20, 20).RGBA()
	avgBright := (float64(r>>8) + float64(g>>8) + float64(b>>8)) / 3.0
	if avgBright < 225 {
		t.Fatalf("expected lifted paper background >= 225, got %.1f", avgBright)
	}

	// Verify original PNG is byte-for-byte untouched
	origAfter, err := os.ReadFile(origPath)
	if err != nil {
		t.Fatalf("read original after: %v", err)
	}
	if !bytes.Equal(origBefore, origAfter) {
		t.Fatalf("original PNG was modified!")
	}

	// Revert should remove enhanced file while preserving original
	if err := svc.RevertPage(origPath); err != nil {
		t.Fatalf("RevertPage failed: %v", err)
	}
	if _, err := os.Stat(expectedOut); !os.IsNotExist(err) {
		t.Fatalf("expected enhanced file to be removed on revert")
	}
	if _, err := os.Stat(origPath); err != nil {
		t.Fatalf("original file should still exist after revert: %v", err)
	}
}

func TestEnhancedColourAndPreview(t *testing.T) {
	sessionDir := t.TempDir()
	origPath := createDimDocumentPNG(t, sessionDir, "page_002.png")

	svc := NewService()
	origPNG, enhPNG, err := svc.PreviewEnhancement(EnhanceOptions{
		SourcePath: origPath,
		Preset:     PresetEnhancedColour,
		Brightness: 0,
		Contrast:   0,
		Rotation:   0,
	}, 600)
	if err != nil {
		t.Fatalf("PreviewEnhancement failed: %v", err)
	}
	if len(origPNG) == 0 || len(enhPNG) == 0 {
		t.Fatalf("expected non-empty preview PNG bytes")
	}

	decoded, err := png.Decode(bytes.NewReader(enhPNG))
	if err != nil {
		t.Fatalf("decode enhanced preview: %v", err)
	}
	// Check red stamp pixel (220, 285) stayed red-dominant (R > G+50 and R > B+50)
	r, g, b, _ := decoded.At(220, 285).RGBA()
	r8, g8, b8 := int(r>>8), int(g>>8), int(b>>8)
	if r8 <= g8+50 || r8 <= b8+50 {
		t.Fatalf("expected colored stamp to stay vivid red, got RGB(%d,%d,%d)", r8, g8, b8)
	}
}

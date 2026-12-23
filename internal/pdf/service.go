package pdf

import (
	"bytes"
	"context"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	_ "image/png"
	"math"
	"os"
	"path/filepath"
	"strings"

	"github.com/go-pdf/fpdf"
	pdfcpuapi "github.com/pdfcpu/pdfcpu/pkg/api"
	xdraw "golang.org/x/image/draw"
)

// PageSpec describes a single image page and its clockwise rotation (0, 90, 180, 270).
type PageSpec struct {
	FilePath string `json:"filePath"`
	Rotation int    `json:"rotation"`
}

// ExportOptions configures a multi-page PDF export from scanned page images.
type ExportOptions struct {
	Pages           []PageSpec `json:"pages"`
	PageSize        string     `json:"pageSize"`        // "A4", "Letter", "Original"
	Compression     string     `json:"compression"`     // "email", "balanced", "archival"
	DestinationPath string     `json:"destinationPath"` // Full output .pdf path
}

type presetConfig struct {
	maxLongEdge int     // 0 means keep original dimensions
	jpegQuality int     // 1-100
	targetDPI   float64 // Used for Original page physical sizing & estimation
	bppEstimate float64 // Approximate bytes per pixel for JPEG estimation
}

var compressionPresets = map[string]presetConfig{
	"email": {
		maxLongEdge: 1755, // ~150 DPI on A4/Letter (11.7 in)
		jpegQuality: 74,
		targetDPI:   150,
		bppEstimate: 0.14,
	},
	"balanced": {
		maxLongEdge: 2340, // ~200 DPI on A4/Letter
		jpegQuality: 82,
		targetDPI:   200,
		bppEstimate: 0.22,
	},
	"archival": {
		maxLongEdge: 0, // Keep original 300+ DPI dimensions
		jpegQuality: 92,
		targetDPI:   300,
		bppEstimate: 0.42,
	},
}

// Service provides pure-Go PDF generation, compression, merging, and page helpers.
type Service struct{}

func NewService() *Service {
	return &Service{}
}

// ExportPDF creates a compressed PDF at opts.DestinationPath from the ordered page images.
// Original source PNG files are opened read-only and never modified.
func (s *Service) ExportPDF(opts ExportOptions) (string, error) {
	if len(opts.Pages) == 0 {
		return "", fmt.Errorf("at least one page is required to export a PDF")
	}
	destPath := strings.TrimSpace(opts.DestinationPath)
	if destPath == "" {
		return "", fmt.Errorf("destination path is required")
	}
	if !strings.EqualFold(filepath.Ext(destPath), ".pdf") {
		destPath += ".pdf"
	}

	presetKey := strings.ToLower(strings.TrimSpace(opts.Compression))
	if presetKey == "" {
		presetKey = "balanced"
	}
	preset, ok := compressionPresets[presetKey]
	if !ok {
		return "", fmt.Errorf("unsupported compression preset %q (use email, balanced, or archival)", opts.Compression)
	}

	pageSize := strings.TrimSpace(opts.PageSize)
	if pageSize == "" {
		pageSize = "A4"
	}

	if err := os.MkdirAll(filepath.Dir(destPath), 0o755); err != nil {
		return "", fmt.Errorf("failed to create output directory: %w", err)
	}

	doc := fpdf.New("P", "mm", "A4", "")
	doc.SetMargins(0, 0, 0)
	doc.SetAutoPageBreak(false, 0)
	doc.SetCompression(true)
	doc.SetCreator("Canon G-Desk", true)

	for i, page := range opts.Pages {
		img, err := loadImage(page.FilePath)
		if err != nil {
			return "", fmt.Errorf("page %d (%s): %w", i+1, filepath.Base(page.FilePath), err)
		}

		rot := normalizeRotation(page.Rotation)
		if rot != 0 {
			img = rotateImage(img, rot)
		}

		processed := prepareForJPEG(img, preset.maxLongEdge)

		var jpegBuf bytes.Buffer
		if err := jpeg.Encode(&jpegBuf, processed, &jpeg.Options{Quality: preset.jpegQuality}); err != nil {
			return "", fmt.Errorf("page %d: failed to encode JPEG: %w", i+1, err)
		}

		b := processed.Bounds()
		imgW := float64(b.Dx())
		imgH := float64(b.Dy())

		pageW, pageH, orientation := resolvePageGeometry(pageSize, imgW, imgH, preset.targetDPI)
		doc.AddPageFormat(orientation, fpdf.SizeType{Wd: pageW, Ht: pageH})

		imgName := fmt.Sprintf("page_%d.jpg", i+1)
		doc.RegisterImageOptionsReader(
			imgName,
			fpdf.ImageOptions{ImageType: "JPG", ReadDpi: false},
			bytes.NewReader(jpegBuf.Bytes()),
		)
		if doc.Err() {
			return "", fmt.Errorf("page %d: failed to register image in PDF: %w", i+1, doc.Error())
		}

		// Fit proportionally and center on the page.
		actualW, actualH := doc.GetPageSize()
		drawW, drawH, offsetX, offsetY := fitCentered(imgW, imgH, actualW, actualH)
		doc.ImageOptions(imgName, offsetX, offsetY, drawW, drawH, false, fpdf.ImageOptions{ImageType: "JPG"}, 0, "")
		if doc.Err() {
			return "", fmt.Errorf("page %d: failed to draw image in PDF: %w", i+1, doc.Error())
		}
	}

	if err := doc.OutputFileAndClose(destPath); err != nil {
		return "", fmt.Errorf("failed to write PDF: %w", err)
	}

	return destPath, nil
}

// MergePDFs merges two or more existing PDF files into outputPath using pure Go (pdfcpu).
func (s *Service) MergePDFs(inputPaths []string, outputPath string) (string, error) {
	if len(inputPaths) < 2 {
		return "", fmt.Errorf("at least two PDF files are required to merge")
	}
	dest := strings.TrimSpace(outputPath)
	if dest == "" {
		return "", fmt.Errorf("output path is required")
	}
	if !strings.EqualFold(filepath.Ext(dest), ".pdf") {
		dest += ".pdf"
	}

	for _, p := range inputPaths {
		if _, err := os.Stat(p); err != nil {
			return "", fmt.Errorf("input PDF %q is not accessible: %w", p, err)
		}
	}

	if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
		return "", fmt.Errorf("failed to create output directory: %w", err)
	}

	if err := pdfcpuapi.MergeCreateFile(context.Background(), inputPaths, dest, false, nil); err != nil {
		return "", fmt.Errorf("failed to merge PDFs: %w", err)
	}
	return dest, nil
}

// ReorderPages moves a page from fromIndex to toIndex and returns a new slice.
func (s *Service) ReorderPages(pages []PageSpec, fromIndex, toIndex int) ([]PageSpec, error) {
	n := len(pages)
	if fromIndex < 0 || fromIndex >= n || toIndex < 0 || toIndex >= n {
		return nil, fmt.Errorf("index out of range (from=%d, to=%d, len=%d)", fromIndex, toIndex, n)
	}
	out := make([]PageSpec, n)
	copy(out, pages)
	item := out[fromIndex]
	out = append(out[:fromIndex], out[fromIndex+1:]...)
	out = append(out[:toIndex], append([]PageSpec{item}, out[toIndex:]...)...)
	return out, nil
}

// DeletePage removes the page at index from the export list (without touching files on disk).
func (s *Service) DeletePage(pages []PageSpec, index int) ([]PageSpec, error) {
	if index < 0 || index >= len(pages) {
		return nil, fmt.Errorf("page index %d out of range (len=%d)", index, len(pages))
	}
	out := make([]PageSpec, 0, len(pages)-1)
	out = append(out, pages[:index]...)
	out = append(out, pages[index+1:]...)
	return out, nil
}

// RotatePage updates the rotation of the page at index by deltaDegrees (normalized to 0/90/180/270).
func (s *Service) RotatePage(pages []PageSpec, index, deltaDegrees int) ([]PageSpec, error) {
	if index < 0 || index >= len(pages) {
		return nil, fmt.Errorf("page index %d out of range (len=%d)", index, len(pages))
	}
	out := make([]PageSpec, len(pages))
	copy(out, pages)
	out[index].Rotation = normalizeRotation(out[index].Rotation + deltaDegrees)
	return out, nil
}

// EstimateExportSize quickly estimates the resulting PDF size in bytes by reading only image headers.
func (s *Service) EstimateExportSize(imagePaths []string, compression string) (int64, error) {
	presetKey := strings.ToLower(strings.TrimSpace(compression))
	preset, ok := compressionPresets[presetKey]
	if !ok {
		preset = compressionPresets["balanced"]
	}

	var totalBytes int64 = 4096 // PDF container overhead
	for _, p := range imagePaths {
		f, err := os.Open(p)
		if err != nil {
			continue
		}
		cfg, _, err := image.DecodeConfig(f)
		_ = f.Close()
		if err != nil {
			continue
		}

		w, h := cfg.Width, cfg.Height
		if preset.maxLongEdge > 0 {
			longEdge := w
			if h > longEdge {
				longEdge = h
			}
			if longEdge > preset.maxLongEdge {
				scale := float64(preset.maxLongEdge) / float64(longEdge)
				w = int(math.Round(float64(w) * scale))
				h = int(math.Round(float64(h) * scale))
			}
		}
		totalBytes += int64(float64(w*h)*preset.bppEstimate) + 2048
	}

	return totalBytes, nil
}

func loadImage(path string) (image.Image, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, fmt.Errorf("failed to open image: %w", err)
	}
	defer f.Close()

	img, _, err := image.Decode(f)
	if err != nil {
		return nil, fmt.Errorf("failed to decode image: %w", err)
	}
	return img, nil
}

func normalizeRotation(deg int) int {
	r := ((deg % 360) + 360) % 360
	switch r {
	case 90, 180, 270:
		return r
	default:
		return 0
	}
}

// rotateImage rotates img clockwise by 90, 180, or 270 degrees in pure Go.
func rotateImage(src image.Image, degrees int) image.Image {
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	switch degrees {
	case 90:
		dst := image.NewRGBA(image.Rect(0, 0, h, w))
		for y := 0; y < h; y++ {
			for x := 0; x < w; x++ {
				dst.Set(h-1-y, x, src.At(b.Min.X+x, b.Min.Y+y))
			}
		}
		return dst
	case 180:
		dst := image.NewRGBA(image.Rect(0, 0, w, h))
		for y := 0; y < h; y++ {
			for x := 0; x < w; x++ {
				dst.Set(w-1-x, h-1-y, src.At(b.Min.X+x, b.Min.Y+y))
			}
		}
		return dst
	case 270:
		dst := image.NewRGBA(image.Rect(0, 0, h, w))
		for y := 0; y < h; y++ {
			for x := 0; x < w; x++ {
				dst.Set(y, w-1-x, src.At(b.Min.X+x, b.Min.Y+y))
			}
		}
		return dst
	default:
		return src
	}
}

// prepareForJPEG downsamples if larger than maxLongEdge and composites onto white background.
func prepareForJPEG(src image.Image, maxLongEdge int) *image.RGBA {
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	dstW, dstH := w, h

	if maxLongEdge > 0 {
		longEdge := w
		if h > longEdge {
			longEdge = h
		}
		if longEdge > maxLongEdge {
			scale := float64(maxLongEdge) / float64(longEdge)
			dstW = int(math.Max(1, math.Round(float64(w)*scale)))
			dstH = int(math.Max(1, math.Round(float64(h)*scale)))
		}
	}

	dst := image.NewRGBA(image.Rect(0, 0, dstW, dstH))
	draw.Draw(dst, dst.Bounds(), &image.Uniform{C: color.White}, image.Point{}, draw.Src)

	if dstW != w || dstH != h {
		xdraw.BiLinear.Scale(dst, dst.Bounds(), src, b, draw.Over, nil)
	} else {
		draw.Draw(dst, dst.Bounds(), src, b.Min, draw.Over)
	}
	return dst
}

// resolvePageGeometry returns (widthMM, heightMM, orientation) for fpdf.AddPageFormat.
// Note: fpdf expects SizeType{Wd, Ht} in portrait orientation (Wd <= Ht) and swaps them when orientation == "L".
func resolvePageGeometry(pageSize string, imgW, imgH, targetDPI float64) (float64, float64, string) {
	orientation := "P"
	if imgW > imgH {
		orientation = "L"
	}

	switch strings.ToLower(pageSize) {
	case "letter":
		return 215.9, 279.4, orientation
	case "original":
		if targetDPI <= 0 {
			targetDPI = 300
		}
		mmW := (imgW / targetDPI) * 25.4
		mmH := (imgH / targetDPI) * 25.4
		if mmW > mmH {
			// Pass portrait base dimensions; fpdf swaps for "L".
			return mmH, mmW, "L"
		}
		return mmW, mmH, "P"
	default: // "A4"
		return 210.0, 297.0, orientation
	}
}

func fitCentered(imgW, imgH, pageW, pageH float64) (drawW, drawH, offsetX, offsetY float64) {
	scale := math.Min(pageW/imgW, pageH/imgH)
	drawW = imgW * scale
	drawH = imgH * scale
	offsetX = (pageW - drawW) / 2.0
	offsetY = (pageH - drawH) / 2.0
	return drawW, drawH, offsetX, offsetY
}

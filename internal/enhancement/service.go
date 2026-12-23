package enhancement

import (
	"bytes"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"math"
	"os"
	"path/filepath"
	"strings"

	xdraw "golang.org/x/image/draw"
)

const (
	PresetOriginal       = "original"
	PresetCleanDocument  = "clean_document"
	PresetEnhancedColour = "enhanced_colour"
)

// EnhanceOptions controls pure-Go document enhancement.
type EnhanceOptions struct {
	SourcePath string  `json:"sourcePath"`
	Preset     string  `json:"preset"`     // "original", "clean_document", "enhanced_colour"
	Brightness float64 `json:"brightness"` // -50 to +50
	Contrast   float64 `json:"contrast"`   // -50 to +50
	Rotation   int     `json:"rotation"`   // 0, 90, 180, 270
}

// EnhanceResult describes the saved output of an enhancement operation.
type EnhanceResult struct {
	OriginalPath string  `json:"originalPath"`
	EnhancedPath string  `json:"enhancedPath"`
	Preset       string  `json:"preset"`
	Brightness   float64 `json:"brightness"`
	Contrast     float64 `json:"contrast"`
	Rotation     int     `json:"rotation"`
}

// Service performs pure-Go, non-destructive document enhancement.
type Service struct{}

func NewService() *Service {
	return &Service{}
}

// EnhancedPathFor returns the non-destructive output path inside the session's `enhanced/` subfolder.
func EnhancedPathFor(originalPath string) string {
	clean := filepath.Clean(originalPath)
	return filepath.Join(filepath.Dir(clean), "enhanced", filepath.Base(clean))
}

// EnhancePage reads the lossless original PNG, applies preset + manual adjustments + rotation,
// and writes the result to `<sessionDir>/enhanced/<filename>.png` without touching the original.
func (s *Service) EnhancePage(opts EnhanceOptions) (*EnhanceResult, error) {
	if strings.TrimSpace(opts.SourcePath) == "" {
		return nil, fmt.Errorf("source path is required")
	}

	preset := normalizePreset(opts.Preset)
	brightness := clamp(opts.Brightness, -50, 50)
	contrast := clamp(opts.Contrast, -50, 50)
	rotation := normalizeRotation(opts.Rotation)

	// If completely unmodified original, remove any stale enhanced file and return original path.
	if preset == PresetOriginal && brightness == 0 && contrast == 0 && rotation == 0 {
		outPath := EnhancedPathFor(opts.SourcePath)
		_ = os.Remove(outPath)
		return &EnhanceResult{
			OriginalPath: opts.SourcePath,
			EnhancedPath: opts.SourcePath,
			Preset:       preset,
			Brightness:   0,
			Contrast:     0,
			Rotation:     0,
		}, nil
	}

	src, err := loadImage(opts.SourcePath)
	if err != nil {
		return nil, err
	}

	processed := processImage(src, preset, brightness, contrast, rotation)

	outPath := EnhancedPathFor(opts.SourcePath)
	if err := os.MkdirAll(filepath.Dir(outPath), 0o755); err != nil {
		return nil, fmt.Errorf("failed to create enhanced directory: %w", err)
	}

	var buf bytes.Buffer
	enc := png.Encoder{CompressionLevel: png.BestSpeed}
	if err := enc.Encode(&buf, processed); err != nil {
		return nil, fmt.Errorf("failed to encode enhanced PNG: %w", err)
	}

	if err := os.WriteFile(outPath, buf.Bytes(), 0o644); err != nil {
		return nil, fmt.Errorf("failed to save enhanced PNG: %w", err)
	}

	return &EnhanceResult{
		OriginalPath: opts.SourcePath,
		EnhancedPath: outPath,
		Preset:       preset,
		Brightness:   brightness,
		Contrast:     contrast,
		Rotation:     rotation,
	}, nil
}

// PreviewEnhancement renders a fast in-memory preview (downsampled to maxDimension if larger)
// and returns both the original preview PNG bytes and the enhanced preview PNG bytes.
func (s *Service) PreviewEnhancement(opts EnhanceOptions, maxDimension int) (origPNG []byte, enhancedPNG []byte, err error) {
	if strings.TrimSpace(opts.SourcePath) == "" {
		return nil, nil, fmt.Errorf("source path is required")
	}
	if maxDimension <= 0 {
		maxDimension = 1200
	}

	src, err := loadImage(opts.SourcePath)
	if err != nil {
		return nil, nil, err
	}

	working := downsampleIfNeeded(src, maxDimension)
	preset := normalizePreset(opts.Preset)
	brightness := clamp(opts.Brightness, -50, 50)
	contrast := clamp(opts.Contrast, -50, 50)
	rotation := normalizeRotation(opts.Rotation)

	// Rotate the original preview too so Before/After comparison aligns when rotated.
	origForCompare := working
	if rotation != 0 {
		origForCompare = rotateImage(working, rotation)
	}

	enhanced := processImage(working, preset, brightness, contrast, rotation)

	enc := png.Encoder{CompressionLevel: png.BestSpeed}
	var origBuf, enhBuf bytes.Buffer
	if err := enc.Encode(&origBuf, origForCompare); err != nil {
		return nil, nil, fmt.Errorf("failed to encode original preview: %w", err)
	}
	if err := enc.Encode(&enhBuf, enhanced); err != nil {
		return nil, nil, fmt.Errorf("failed to encode enhanced preview: %w", err)
	}

	return origBuf.Bytes(), enhBuf.Bytes(), nil
}

// RevertPage removes any saved enhanced file for originalPath without modifying the original PNG.
func (s *Service) RevertPage(originalPath string) error {
	if strings.TrimSpace(originalPath) == "" {
		return fmt.Errorf("original path is required")
	}
	outPath := EnhancedPathFor(originalPath)
	if err := os.Remove(outPath); err != nil && !os.IsNotExist(err) {
		return fmt.Errorf("failed to revert enhanced image: %w", err)
	}
	return nil
}

func processImage(src image.Image, preset string, brightness, contrast float64, rotation int) *image.RGBA {
	rgba := toOpaqueRGBA(src)

	if rotation != 0 {
		rgba = rotateImage(rgba, rotation)
	}

	switch preset {
	case PresetCleanDocument:
		applyCleanDocument(rgba)
	case PresetEnhancedColour:
		applyEnhancedColour(rgba)
	}

	if brightness != 0 || contrast != 0 {
		applyBrightnessContrast(rgba, brightness, contrast)
	}

	return rgba
}

// applyCleanDocument performs gentle background illumination leveling, mild white-point lift,
// and balanced contrast while preserving faint handwriting, signatures, and colored stamps.
func applyCleanDocument(img *image.RGBA) {
	bg := estimateIlluminationMap(img, 88)
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()

	const (
		levelStrength = 0.62 // Gentle illumination leveling so shadows lift without harshness
		whitePoint    = 236.0
		contrastBoost = 1.12
		brightLift    = 6.0
	)

	for y := 0; y < h; y++ {
		rowOff := y * img.Stride
		bgOff := y * bg.Stride
		for x := 0; x < w; x++ {
			i := rowOff + x*4
			bi := bgOff + x*4

			r := float64(img.Pix[i])
			g := float64(img.Pix[i+1])
			bl := float64(img.Pix[i+2])

			// Use luminance of the smooth local background so colored stamps keep their hue.
			bgLum := 0.299*float64(bg.Pix[bi]) + 0.587*float64(bg.Pix[bi+1]) + 0.114*float64(bg.Pix[bi+2])
			if bgLum < 60 {
				bgLum = 60
			}

			// Target paper luminance is ~248; compute gentle multiplicative gain.
			rawGain := 248.0 / bgLum
			if rawGain > 1.45 {
				rawGain = 1.45
			}
			if rawGain < 0.95 {
				rawGain = 0.95
			}
			gain := 1.0 + (rawGain-1.0)*levelStrength

			r *= gain
			g *= gain
			bl *= gain

			// Mild white-point stretch + subtle brightness & contrast around mid-gray.
			r = softWhiteLift(r, whitePoint)
			g = softWhiteLift(g, whitePoint)
			bl = softWhiteLift(bl, whitePoint)

			r = (r-128.0)*contrastBoost + 128.0 + brightLift
			g = (g-128.0)*contrastBoost + 128.0 + brightLift
			bl = (bl-128.0)*contrastBoost + 128.0 + brightLift

			img.Pix[i] = clampByte(r)
			img.Pix[i+1] = clampByte(g)
			img.Pix[i+2] = clampByte(bl)
			img.Pix[i+3] = 255
		}
	}
}

// applyEnhancedColour brightens the paper background while preserving and gently enriching
// colored stamps, highlighter marks, and ink.
func applyEnhancedColour(img *image.RGBA) {
	bg := estimateIlluminationMap(img, 88)
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()

	const (
		levelStrength = 0.50
		satBoost      = 1.18
		contrastBoost = 1.08
		brightLift    = 4.0
	)

	for y := 0; y < h; y++ {
		rowOff := y * img.Stride
		bgOff := y * bg.Stride
		for x := 0; x < w; x++ {
			i := rowOff + x*4
			bi := bgOff + x*4

			r := float64(img.Pix[i])
			g := float64(img.Pix[i+1])
			bl := float64(img.Pix[i+2])

			// Measure pixel chroma (saturation proxy) so paper gets whitened while colored ink stays rich.
			maxC := math.Max(r, math.Max(g, bl))
			minC := math.Min(r, math.Min(g, bl))
			chroma := maxC - minC

			bgLum := 0.299*float64(bg.Pix[bi]) + 0.587*float64(bg.Pix[bi+1]) + 0.114*float64(bg.Pix[bi+2])
			if bgLum < 65 {
				bgLum = 65
			}
			rawGain := 250.0 / bgLum
			if rawGain > 1.38 {
				rawGain = 1.38
			}
			if rawGain < 0.96 {
				rawGain = 0.96
			}
			gain := 1.0 + (rawGain-1.0)*levelStrength

			r *= gain
			g *= gain
			bl *= gain

			// Whiten neutral bright paper pixels more strongly than saturated colored ink.
			if chroma < 24 && maxC > 195 {
				neutralFactor := 1.0 - (chroma / 24.0)
				r = r + (softWhiteLift(r, 232.0)-r)*neutralFactor
				g = g + (softWhiteLift(g, 232.0)-g)*neutralFactor
				bl = bl + (softWhiteLift(bl, 232.0)-bl)*neutralFactor
			}

			// Gentle saturation boost around luminance for vivid stamps & ink.
			lum := 0.299*r + 0.587*g + 0.114*bl
			r = lum + (r-lum)*satBoost
			g = lum + (g-lum)*satBoost
			bl = lum + (bl-lum)*satBoost

			// Subtle contrast + brightness polish.
			r = (r-128.0)*contrastBoost + 128.0 + brightLift
			g = (g-128.0)*contrastBoost + 128.0 + brightLift
			bl = (bl-128.0)*contrastBoost + 128.0 + brightLift

			img.Pix[i] = clampByte(r)
			img.Pix[i+1] = clampByte(g)
			img.Pix[i+2] = clampByte(bl)
			img.Pix[i+3] = 255
		}
	}
}

// applyBrightnessContrast applies manual user brightness (-50..+50) and contrast (-50..+50).
func applyBrightnessContrast(img *image.RGBA, brightness, contrast float64) {
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()

	// Map brightness [-50, 50] -> [-64, +64] pixel shift.
	bShift := brightness * 1.28
	// Map contrast [-50, 50] -> smooth factor ~[0.55, 1.85].
	cFactor := math.Pow(1.0125, contrast)

	for y := 0; y < h; y++ {
		rowOff := y * img.Stride
		for x := 0; x < w; x++ {
			i := rowOff + x*4
			r := (float64(img.Pix[i])-128.0)*cFactor + 128.0 + bShift
			g := (float64(img.Pix[i+1])-128.0)*cFactor + 128.0 + bShift
			bl := (float64(img.Pix[i+2])-128.0)*cFactor + 128.0 + bShift

			img.Pix[i] = clampByte(r)
			img.Pix[i+1] = clampByte(g)
			img.Pix[i+2] = clampByte(bl)
		}
	}
}

// softWhiteLift gently lifts values approaching whitePoint toward 255 without harsh clipping.
func softWhiteLift(v, whitePoint float64) float64 {
	if v <= 0 {
		return 0
	}
	if v >= whitePoint {
		return 255.0
	}
	return (v / whitePoint) * 255.0
}

// estimateIlluminationMap builds a smooth local background brightness map by downscaling,
// applying a 3x3 max filter (to ignore dark text/ink), box-blurring twice, and upscaling back.
func estimateIlluminationMap(src *image.RGBA, gridMax int) *image.RGBA {
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()

	smallW, smallH := w, h
	if w > gridMax || h > gridMax {
		if w >= h {
			smallW = gridMax
			smallH = int(math.Max(4, math.Round(float64(h)*float64(gridMax)/float64(w))))
		} else {
			smallH = gridMax
			smallW = int(math.Max(4, math.Round(float64(w)*float64(gridMax)/float64(h))))
		}
	}

	small := image.NewRGBA(image.Rect(0, 0, smallW, smallH))
	xdraw.BiLinear.Scale(small, small.Bounds(), src, b, draw.Src, nil)

	// 3x3 morphological dilation pushes dark text out of the background estimate.
	dilated := maxFilter3x3(small)
	// Two box-blur passes yield a smooth Gaussian-like illumination field.
	smooth := boxBlur(boxBlur(dilated, 3), 3)

	full := image.NewRGBA(image.Rect(0, 0, w, h))
	xdraw.BiLinear.Scale(full, full.Bounds(), smooth, smooth.Bounds(), draw.Src, nil)
	return full
}

func maxFilter3x3(src *image.RGBA) *image.RGBA {
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	dst := image.NewRGBA(image.Rect(0, 0, w, h))

	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			var maxR, maxG, maxB uint8
			for dy := -1; dy <= 1; dy++ {
				ny := y + dy
				if ny < 0 {
					ny = 0
				} else if ny >= h {
					ny = h - 1
				}
				for dx := -1; dx <= 1; dx++ {
					nx := x + dx
					if nx < 0 {
						nx = 0
					} else if nx >= w {
						nx = w - 1
					}
					si := ny*src.Stride + nx*4
					if src.Pix[si] > maxR {
						maxR = src.Pix[si]
					}
					if src.Pix[si+1] > maxG {
						maxG = src.Pix[si+1]
					}
					if src.Pix[si+2] > maxB {
						maxB = src.Pix[si+2]
					}
				}
			}
			di := y*dst.Stride + x*4
			dst.Pix[di] = maxR
			dst.Pix[di+1] = maxG
			dst.Pix[di+2] = maxB
			dst.Pix[di+3] = 255
		}
	}
	return dst
}

func boxBlur(src *image.RGBA, radius int) *image.RGBA {
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	tmp := image.NewRGBA(image.Rect(0, 0, w, h))
	dst := image.NewRGBA(image.Rect(0, 0, w, h))

	// Horizontal pass
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			var sumR, sumG, sumB, count int
			for dx := -radius; dx <= radius; dx++ {
				nx := x + dx
				if nx < 0 {
					nx = 0
				} else if nx >= w {
					nx = w - 1
				}
				si := y*src.Stride + nx*4
				sumR += int(src.Pix[si])
				sumG += int(src.Pix[si+1])
				sumB += int(src.Pix[si+2])
				count++
			}
			di := y*tmp.Stride + x*4
			tmp.Pix[di] = uint8(sumR / count)
			tmp.Pix[di+1] = uint8(sumG / count)
			tmp.Pix[di+2] = uint8(sumB / count)
			tmp.Pix[di+3] = 255
		}
	}

	// Vertical pass
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			var sumR, sumG, sumB, count int
			for dy := -radius; dy <= radius; dy++ {
				ny := y + dy
				if ny < 0 {
					ny = 0
				} else if ny >= h {
					ny = h - 1
				}
				si := ny*tmp.Stride + x*4
				sumR += int(tmp.Pix[si])
				sumG += int(tmp.Pix[si+1])
				sumB += int(tmp.Pix[si+2])
				count++
			}
			di := y*dst.Stride + x*4
			dst.Pix[di] = uint8(sumR / count)
			dst.Pix[di+1] = uint8(sumG / count)
			dst.Pix[di+2] = uint8(sumB / count)
			dst.Pix[di+3] = 255
		}
	}

	return dst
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

func toOpaqueRGBA(src image.Image) *image.RGBA {
	b := src.Bounds()
	dst := image.NewRGBA(image.Rect(0, 0, b.Dx(), b.Dy()))
	draw.Draw(dst, dst.Bounds(), &image.Uniform{C: color.White}, image.Point{}, draw.Src)
	draw.Draw(dst, dst.Bounds(), src, b.Min, draw.Over)
	return dst
}

func downsampleIfNeeded(src image.Image, maxDim int) *image.RGBA {
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	if w <= maxDim && h <= maxDim {
		return toOpaqueRGBA(src)
	}
	scale := float64(maxDim) / math.Max(float64(w), float64(h))
	dstW := int(math.Max(1, math.Round(float64(w)*scale)))
	dstH := int(math.Max(1, math.Round(float64(h)*scale)))
	dst := image.NewRGBA(image.Rect(0, 0, dstW, dstH))
	draw.Draw(dst, dst.Bounds(), &image.Uniform{C: color.White}, image.Point{}, draw.Src)
	xdraw.BiLinear.Scale(dst, dst.Bounds(), src, b, draw.Over, nil)
	return dst
}

func rotateImage(src *image.RGBA, degrees int) *image.RGBA {
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	switch degrees {
	case 90:
		dst := image.NewRGBA(image.Rect(0, 0, h, w))
		for y := 0; y < h; y++ {
			for x := 0; x < w; x++ {
				si := y*src.Stride + x*4
				di := x*dst.Stride + (h-1-y)*4
				copy(dst.Pix[di:di+4], src.Pix[si:si+4])
			}
		}
		return dst
	case 180:
		dst := image.NewRGBA(image.Rect(0, 0, w, h))
		for y := 0; y < h; y++ {
			for x := 0; x < w; x++ {
				si := y*src.Stride + x*4
				di := (h-1-y)*dst.Stride + (w-1-x)*4
				copy(dst.Pix[di:di+4], src.Pix[si:si+4])
			}
		}
		return dst
	case 270:
		dst := image.NewRGBA(image.Rect(0, 0, h, w))
		for y := 0; y < h; y++ {
			for x := 0; x < w; x++ {
				si := y*src.Stride + x*4
				di := (w-1-x)*dst.Stride + y*4
				copy(dst.Pix[di:di+4], src.Pix[si:si+4])
			}
		}
		return dst
	default:
		return src
	}
}

func normalizePreset(p string) string {
	switch strings.ToLower(strings.TrimSpace(p)) {
	case PresetCleanDocument:
		return PresetCleanDocument
	case PresetEnhancedColour, "enhanced_color":
		return PresetEnhancedColour
	default:
		return PresetOriginal
	}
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

func clamp(v, lo, hi float64) float64 {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

func clampByte(v float64) uint8 {
	if v <= 0 {
		return 0
	}
	if v >= 255 {
		return 255
	}
	return uint8(math.Round(v))
}

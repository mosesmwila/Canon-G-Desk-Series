package printer

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

// ColorModeOption represents a real CUPS color/grayscale option advertised by `lpoptions -p <queue> -l`.
type ColorModeOption struct {
	OptionKey string `json:"optionKey"` // e.g. "ColorModel" or "print-color-mode"
	Value     string `json:"value"`     // e.g. "Gray", "RGB", "monochrome", "color"
	Label     string `json:"label"`     // Human-readable label
	IsDefault bool   `json:"isDefault"`
}

// Printer represents a discovered CUPS print queue (read-only).
type Printer struct {
	Name         string            `json:"name"`
	Status       string            `json:"status"` // "idle", "printing", "disabled", "unknown"
	StatusDetail string            `json:"statusDetail"`
	DeviceURI    string            `json:"deviceUri"`
	IsDefault    bool              `json:"isDefault"`
	ColorModes   []ColorModeOption `json:"colorModes"`
}

// PrintJob represents an active CUPS print queue entry from `lpstat -o`.
type PrintJob struct {
	ID        string `json:"id"`
	Queue     string `json:"queue"`
	Owner     string `json:"owner"`
	SizeBytes int64  `json:"sizeBytes"`
	Submitted string `json:"submitted"`
}

// PrintOptions configures a standard CUPS `lp` print job submission.
type PrintOptions struct {
	Queue            string `json:"queue"`
	FilePath         string `json:"filePath"`
	Copies           int    `json:"copies"`
	Media            string `json:"media"`            // "A4" or "Letter"
	ColorOptionKey   string `json:"colorOptionKey"`   // optional, from advertised ColorModes
	ColorOptionValue string `json:"colorOptionValue"` // optional, from advertised ColorModes
}

// PrintJobResult captures the CUPS job ID returned by `lp`.
type PrintJobResult struct {
	JobID     string `json:"jobId"`
	Queue     string `json:"queue"`
	RawOutput string `json:"rawOutput"`
}

// Service provides read-only CUPS discovery/status and standard `lp` job submission.
// It NEVER modifies CUPS queues, PPDs, or local IPP bridges.
type Service struct{}

func NewService() *Service {
	return &Service{}
}

// DiscoverPrinters queries CUPS via `lpstat -p -d -v` and `lpoptions -p <queue> -l` (read-only).
func (s *Service) DiscoverPrinters() ([]Printer, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	cmd := exec.CommandContext(ctx, "lpstat", "-p", "-d", "-v")
	out, err := cmd.CombinedOutput()
	if err != nil && len(out) == 0 {
		return nil, fmt.Errorf("failed to query CUPS printers: %w", err)
	}

	printers := parseLpstatPDV(string(out))

	// Query advertised color/grayscale options per queue (read-only `lpoptions -p <queue> -l`)
	for i := range printers {
		optCtx, optCancel := context.WithTimeout(context.Background(), 5*time.Second)
		optCmd := exec.CommandContext(optCtx, "lpoptions", "-p", printers[i].Name, "-l")
		optOut, optErr := optCmd.Output()
		optCancel()
		if optErr == nil {
			printers[i].ColorModes = parseLpoptionsColorModes(string(optOut))
		}
		if printers[i].ColorModes == nil {
			printers[i].ColorModes = []ColorModeOption{}
		}
	}

	return printers, nil
}

// GetActiveJobs queries active CUPS jobs via `lpstat -o`.
func (s *Service) GetActiveJobs() ([]PrintJob, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	cmd := exec.CommandContext(ctx, "lpstat", "-o")
	out, err := cmd.CombinedOutput()
	// `lpstat -o` exits 0 with empty output when there are no active jobs.
	if err != nil && len(out) == 0 {
		return []PrintJob{}, nil
	}
	return parseLpstatJobs(string(out)), nil
}

// SubmitPrintJob submits a file to CUPS via `lp -d <queue> -n <copies> -o media=<A4|Letter> [color] <file>`.
func (s *Service) SubmitPrintJob(opts PrintOptions) (*PrintJobResult, error) {
	queue := strings.TrimSpace(opts.Queue)
	if queue == "" {
		return nil, fmt.Errorf("printer queue is required")
	}
	filePath := strings.TrimSpace(opts.FilePath)
	if filePath == "" {
		return nil, fmt.Errorf("file path is required")
	}
	if _, err := os.Stat(filePath); err != nil {
		return nil, fmt.Errorf("file cannot be accessed: %w", err)
	}

	copies := opts.Copies
	if copies <= 0 {
		copies = 1
	}
	if copies > 99 {
		copies = 99
	}

	media := strings.TrimSpace(opts.Media)
	switch strings.ToLower(media) {
	case "letter":
		media = "Letter"
	default:
		media = "A4"
	}

	args := []string{
		"-d", queue,
		"-n", strconv.Itoa(copies),
		"-o", "media=" + media,
	}

	optKey := strings.TrimSpace(opts.ColorOptionKey)
	optVal := strings.TrimSpace(opts.ColorOptionValue)
	if optKey != "" && optVal != "" {
		// Allow only safe CUPS option tokens (alphanumeric, dash, underscore)
		if isSafeOptionToken(optKey) && isSafeOptionToken(optVal) {
			args = append(args, "-o", fmt.Sprintf("%s=%s", optKey, optVal))
		}
	}

	args = append(args, "--", filePath)

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	cmd := exec.CommandContext(ctx, "lp", args...)
	out, err := cmd.CombinedOutput()
	raw := strings.TrimSpace(string(out))
	if err != nil {
		return nil, fmt.Errorf("lp failed: %s (%w)", raw, err)
	}

	return &PrintJobResult{
		JobID:     parseLpJobID(raw),
		Queue:     queue,
		RawOutput: raw,
	}, nil
}

var (
	rePrinterLine = regexp.MustCompile(`^printer\s+(\S+)\s+(.*)$`)
	reDefaultLine = regexp.MustCompile(`^system default destination:\s*(\S+)`)
	reDeviceLine  = regexp.MustCompile(`^device for\s+([^:]+):\s*(.+)$`)
	reLpJobID     = regexp.MustCompile(`request id is\s+(\S+)`)
	reSafeToken   = regexp.MustCompile(`^[A-Za-z0-9._-]+$`)
)

func isSafeOptionToken(s string) bool {
	return reSafeToken.MatchString(s)
}

func parseLpstatPDV(output string) []Printer {
	byName := make(map[string]*Printer)
	var order []string
	defaultQueue := ""

	ensure := func(name string) *Printer {
		if p, ok := byName[name]; ok {
			return p
		}
		p := &Printer{
			Name:       name,
			Status:     "unknown",
			ColorModes: []ColorModeOption{},
		}
		byName[name] = p
		order = append(order, name)
		return p
	}

	for _, rawLine := range strings.Split(output, "\n") {
		line := strings.TrimSpace(rawLine)
		if line == "" {
			continue
		}

		if m := reDefaultLine.FindStringSubmatch(line); len(m) == 2 {
			defaultQueue = strings.TrimSpace(m[1])
			continue
		}

		if m := reDeviceLine.FindStringSubmatch(line); len(m) == 3 {
			name := strings.TrimSpace(m[1])
			uri := strings.TrimSpace(m[2])
			p := ensure(name)
			p.DeviceURI = uri
			continue
		}

		if m := rePrinterLine.FindStringSubmatch(line); len(m) == 3 {
			name := strings.TrimSpace(m[1])
			rest := strings.TrimSpace(m[2])
			p := ensure(name)
			p.StatusDetail = rest
			lower := strings.ToLower(rest)
			switch {
			case strings.Contains(lower, "disabled"):
				p.Status = "disabled"
			case strings.Contains(lower, "now printing"):
				p.Status = "printing"
			case strings.Contains(lower, "is idle"):
				p.Status = "idle"
			default:
				p.Status = "unknown"
			}
		}
	}

	res := make([]Printer, 0, len(order))
	for _, name := range order {
		p := byName[name]
		p.IsDefault = (name == defaultQueue)
		res = append(res, *p)
	}

	// Put default printer first for convenience.
	sort.SliceStable(res, func(i, j int) bool {
		if res[i].IsDefault != res[j].IsDefault {
			return res[i].IsDefault
		}
		return res[i].Name < res[j].Name
	})
	return res
}

func parseLpoptionsColorModes(output string) []ColorModeOption {
	var modes []ColorModeOption
	for _, rawLine := range strings.Split(output, "\n") {
		line := strings.TrimSpace(rawLine)
		if line == "" {
			continue
		}
		colonIdx := strings.Index(line, ":")
		if colonIdx < 0 {
			continue
		}
		keyPart := strings.TrimSpace(line[:colonIdx])
		valPart := strings.TrimSpace(line[colonIdx+1:])

		optKey := keyPart
		if slashIdx := strings.Index(keyPart, "/"); slashIdx >= 0 {
			optKey = strings.TrimSpace(keyPart[:slashIdx])
		}

		lowerKey := strings.ToLower(optKey)
		if lowerKey != "colormodel" && lowerKey != "print-color-mode" && lowerKey != "cnijgrayscale" {
			continue
		}

		for _, token := range strings.Fields(valPart) {
			isDef := strings.HasPrefix(token, "*")
			val := strings.TrimPrefix(token, "*")
			if val == "" {
				continue
			}
			modes = append(modes, ColorModeOption{
				OptionKey: optKey,
				Value:     val,
				Label:     friendlyColorLabel(val),
				IsDefault: isDef,
			})
		}
		// Prefer the first matching color option key advertised by the queue.
		if len(modes) > 0 {
			break
		}
	}
	return modes
}

func friendlyColorLabel(val string) string {
	switch strings.ToLower(val) {
	case "gray", "grayscale", "monochrome", "kgray", "black":
		return "Grayscale"
	case "rgb", "color", "colour", "cmyk", "srgb":
		return "Color"
	case "auto":
		return "Auto"
	default:
		return val
	}
}

func parseLpstatJobs(output string) []PrintJob {
	var jobs []PrintJob
	for _, rawLine := range strings.Split(output, "\n") {
		line := strings.TrimSpace(rawLine)
		if line == "" {
			continue
		}
		// Standard CUPS `lpstat -o` format:
		// G2010IPP-42  mosesmwila  102400  Tue Dec 23 14:30:00 2026
		fields := strings.Fields(line)
		if len(fields) < 4 {
			continue
		}
		id := fields[0]
		queue := id
		if dash := strings.LastIndex(id, "-"); dash > 0 {
			queue = id[:dash]
		}
		sizeBytes, _ := strconv.ParseInt(fields[2], 10, 64)
		submitted := strings.Join(fields[3:], " ")
		jobs = append(jobs, PrintJob{
			ID:        id,
			Queue:     queue,
			Owner:     fields[1],
			SizeBytes: sizeBytes,
			Submitted: submitted,
		})
	}
	if jobs == nil {
		return []PrintJob{}
	}
	return jobs
}

func parseLpJobID(raw string) string {
	if m := reLpJobID.FindStringSubmatch(raw); len(m) == 2 {
		return m[1]
	}
	return ""
}

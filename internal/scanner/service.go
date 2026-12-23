package scanner

import (
	"bufio"
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

type Device struct {
	ID     string `json:"id"`
	Vendor string `json:"vendor"`
	Model  string `json:"model"`
}

type ScanOptions struct {
	DeviceID   string `json:"deviceId"`
	SessionID  string `json:"sessionId"`
	PageNumber int    `json:"pageNumber"`
	Mode       string `json:"mode"`       // Color, Gray, Lineart
	Resolution int    `json:"resolution"` // 75, 150, 300, 600
	WidthMM    string `json:"widthMm"`    // e.g. "210" for A4, "215.9" for Letter
	HeightMM   string `json:"heightMm"`   // e.g. "297" for A4, "279.4" for Letter
}

type ScanResult struct {
	SessionID  string `json:"sessionId"`
	PageNumber int    `json:"pageNumber"`
	FilePath   string `json:"filePath"`
	Timestamp  string `json:"timestamp"`
}

type ProgressCallback func(percent float64, status string)

type Service struct {
	scanimagePath string
	mu            sync.Mutex
	cancelFunc    context.CancelFunc
	isScanning    bool
}

var progressRegex = regexp.MustCompile(`Progress:\s*([0-9]+(?:\.[0-9]+)?)%`)

func NewService() *Service {
	path, err := exec.LookPath("scanimage")
	if err != nil {
		// Homebrew default on Apple Silicon
		path = "/opt/homebrew/bin/scanimage"
	}
	return &Service{scanimagePath: path}
}

// DiscoverScanners runs `scanimage -f` to dynamically find connected SANE scanners.
func (s *Service) DiscoverScanners() ([]Device, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	cmd := exec.CommandContext(ctx, s.scanimagePath, "-f", "%d|%v|%m%n")
	out, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("failed to list scanners: %w", err)
	}

	var devices []Device
	lines := strings.Split(strings.TrimSpace(string(out)), "\n")
	for _, line := range lines {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		parts := strings.SplitN(line, "|", 3)
		if len(parts) < 3 {
			continue
		}
		devices = append(devices, Device{
			ID:     strings.TrimSpace(parts[0]),
			Vendor: strings.TrimSpace(parts[1]),
			Model:  strings.TrimSpace(parts[2]),
		})
	}
	return devices, nil
}

// ScanPage runs a single flatbed scan to a lossless PNG inside the session folder.
func (s *Service) ScanPage(opts ScanOptions, onProgress ProgressCallback) (*ScanResult, error) {
	s.mu.Lock()
	if s.isScanning {
		s.mu.Unlock()
		return nil, fmt.Errorf("a scan is already in progress")
	}
	ctx, cancel := context.WithCancel(context.Background())
	s.cancelFunc = cancel
	s.isScanning = true
	s.mu.Unlock()

	defer func() {
		s.mu.Lock()
		s.isScanning = false
		s.cancelFunc = nil
		s.mu.Unlock()
	}()

	if opts.SessionID == "" {
		opts.SessionID = time.Now().Format("20060102-150405")
	}
	if opts.PageNumber <= 0 {
		opts.PageNumber = 1
	}
	if opts.Mode == "" {
		opts.Mode = "Color"
	}
	if opts.Resolution == 0 {
		opts.Resolution = 300
	}

	home, err := os.UserHomeDir()
	if err != nil {
		return nil, fmt.Errorf("could not resolve home directory: %w", err)
	}
	sessionDir := filepath.Join(home, "Pictures", "CanonGSeriesDesk", "sessions", opts.SessionID)
	if err := os.MkdirAll(sessionDir, 0o755); err != nil {
		return nil, fmt.Errorf("could not create session directory: %w", err)
	}

	outPath := filepath.Join(sessionDir, fmt.Sprintf("page_%03d.png", opts.PageNumber))

	args := []string{
		"-d", opts.DeviceID,
		"--format=png",
		"--source", "Flatbed",
		"--mode", opts.Mode,
		"--resolution", strconv.Itoa(opts.Resolution),
		"-p",
		"-o", outPath,
	}
	if opts.WidthMM != "" {
		args = append(args, "-x", opts.WidthMM)
	}
	if opts.HeightMM != "" {
		args = append(args, "-y", opts.HeightMM)
	}

	cmd := exec.CommandContext(ctx, s.scanimagePath, args...)
	stderr, err := cmd.StderrPipe()
	if err != nil {
		return nil, fmt.Errorf("failed to attach progress pipe: %w", err)
	}

	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("failed to start scanimage: %w", err)
	}

	if onProgress != nil {
		onProgress(0, "Starting scan...")
	}

	scanner := bufio.NewScanner(stderr)
	for scanner.Scan() {
		line := scanner.Text()
		if matches := progressRegex.FindStringSubmatch(line); len(matches) == 2 {
			if pct, parseErr := strconv.ParseFloat(matches[1], 64); parseErr == nil && onProgress != nil {
				onProgress(pct, fmt.Sprintf("Scanning... %.0f%%", pct))
			}
		}
	}

	if err := cmd.Wait(); err != nil {
		_ = os.Remove(outPath) // Clean up partial file on cancel/error
		if ctx.Err() == context.Canceled {
			return nil, fmt.Errorf("scan cancelled by user")
		}
		return nil, fmt.Errorf("scan failed: %w", err)
	}

	if onProgress != nil {
		onProgress(100, "Scan complete")
	}

	return &ScanResult{
		SessionID:  opts.SessionID,
		PageNumber: opts.PageNumber,
		FilePath:   outPath,
		Timestamp:  time.Now().Format(time.RFC3339),
	}, nil
}

// CancelScan stops the currently active scanimage process if one is running.
func (s *Service) CancelScan() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.cancelFunc != nil {
		s.cancelFunc()
	}
}
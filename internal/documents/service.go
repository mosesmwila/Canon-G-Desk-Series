package documents

import (
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

const (
	KindSession = "session"
	KindPDF     = "pdf"
)

// DocumentItem represents either a saved scan session folder or an exported PDF under ~/Pictures/CanonGSeriesDesk/.
type DocumentItem struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	Kind          string `json:"kind"` // "session" or "pdf"
	Path          string `json:"path"`
	PageCount     int    `json:"pageCount"`
	SizeBytes     int64  `json:"sizeBytes"`
	ModifiedAt    string `json:"modifiedAt"`
	ThumbnailPath string `json:"thumbnailPath"`
}

// Service manages local scan sessions and exported PDFs under ~/Pictures/CanonGSeriesDesk/.
type Service struct {
	rootDir string
}

func NewService() *Service {
	home, err := os.UserHomeDir()
	if err != nil {
		return &Service{rootDir: ""}
	}
	return &Service{
		rootDir: filepath.Join(home, "Pictures", "CanonGSeriesDesk"),
	}
}

// NewServiceWithRoot creates a Service scoped to a custom root directory (useful for tests).
func NewServiceWithRoot(rootDir string) *Service {
	return &Service{rootDir: filepath.Clean(rootDir)}
}

func (s *Service) RootDir() string {
	return s.rootDir
}

// ListItems lists saved scan sessions and exported PDFs under the workspace root,
// optionally filtered case-insensitively by query, sorted newest first.
func (s *Service) ListItems(query string) ([]DocumentItem, error) {
	if s.rootDir == "" {
		return nil, fmt.Errorf("workspace root directory is not configured")
	}
	if _, err := os.Stat(s.rootDir); os.IsNotExist(err) {
		return []DocumentItem{}, nil
	}

	q := strings.ToLower(strings.TrimSpace(query))
	var items []DocumentItem

	// 1. Scan sessions under <root>/sessions/<sessionDir>
	sessionsDir := filepath.Join(s.rootDir, "sessions")
	if entries, err := os.ReadDir(sessionsDir); err == nil {
		for _, entry := range entries {
			if !entry.IsDir() || strings.HasPrefix(entry.Name(), ".") {
				continue
			}
			sessionPath := filepath.Join(sessionsDir, entry.Name())
			item, ok := inspectSessionDir(sessionPath, entry.Name())
			if !ok {
				continue
			}
			if q == "" || strings.Contains(strings.ToLower(item.Name), q) {
				items = append(items, item)
			}
		}
	}

	// 2. Exported PDFs anywhere under <root>
	_ = filepath.WalkDir(s.rootDir, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if d.IsDir() {
			if strings.HasPrefix(d.Name(), ".") && path != s.rootDir {
				return filepath.SkipDir
			}
			return nil
		}
		if !strings.EqualFold(filepath.Ext(d.Name()), ".pdf") {
			return nil
		}
		info, statErr := d.Info()
		if statErr != nil {
			return nil
		}
		name := d.Name()
		if q != "" && !strings.Contains(strings.ToLower(name), q) {
			return nil
		}
		items = append(items, DocumentItem{
			ID:         "pdf:" + path,
			Name:       name,
			Kind:       KindPDF,
			Path:       path,
			PageCount:  0,
			SizeBytes:  info.Size(),
			ModifiedAt: info.ModTime().Format(time.RFC3339),
		})
		return nil
	})

	sort.Slice(items, func(i, j int) bool {
		return items[i].ModifiedAt > items[j].ModifiedAt
	})

	if items == nil {
		return []DocumentItem{}, nil
	}
	return items, nil
}

func inspectSessionDir(dirPath, name string) (DocumentItem, bool) {
	entries, err := os.ReadDir(dirPath)
	if err != nil {
		return DocumentItem{}, false
	}

	var pngPaths []string
	var totalBytes int64
	var latestMod time.Time

	if dirInfo, err := os.Stat(dirPath); err == nil {
		latestMod = dirInfo.ModTime()
	}

	for _, f := range entries {
		if f.IsDir() || !strings.EqualFold(filepath.Ext(f.Name()), ".png") {
			continue
		}
		full := filepath.Join(dirPath, f.Name())
		pngPaths = append(pngPaths, full)
		if info, err := f.Info(); err == nil {
			totalBytes += info.Size()
			if info.ModTime().After(latestMod) {
				latestMod = info.ModTime()
			}
		}
	}

	if len(pngPaths) == 0 {
		return DocumentItem{}, false
	}
	sort.Strings(pngPaths)

	thumb := pngPaths[0]
	enhThumb := filepath.Join(dirPath, "enhanced", filepath.Base(thumb))
	if _, err := os.Stat(enhThumb); err == nil {
		thumb = enhThumb
	}

	return DocumentItem{
		ID:            "session:" + dirPath,
		Name:          name,
		Kind:          KindSession,
		Path:          dirPath,
		PageCount:     len(pngPaths),
		SizeBytes:     totalBytes,
		ModifiedAt:    latestMod.Format(time.RFC3339),
		ThumbnailPath: thumb,
	}, true
}

func (s *Service) validateManagedPath(itemPath string) (string, error) {
	if s.rootDir == "" {
		return "", fmt.Errorf("workspace root directory is not configured")
	}
	cleanRoot := filepath.Clean(s.rootDir)
	cleanTarget := filepath.Clean(strings.TrimSpace(itemPath))
	if cleanTarget == "" || cleanTarget == "." {
		return "", fmt.Errorf("path is required")
	}

	rel, err := filepath.Rel(cleanRoot, cleanTarget)
	if err != nil || rel == "." || strings.HasPrefix(rel, "..") || filepath.IsAbs(rel) {
		return "", fmt.Errorf("access denied: path outside CanonGSeriesDesk workspace")
	}

	// Protect top-level structural folders from being deleted or renamed directly.
	if rel == "sessions" || rel == "exports" {
		return "", fmt.Errorf("cannot modify protected workspace folder %q", rel)
	}

	return cleanTarget, nil
}

// RenameItem safely renames a scan session directory or exported PDF inside ~/Pictures/CanonGSeriesDesk/.
func (s *Service) RenameItem(itemPath, newName string) (string, error) {
	src, err := s.validateManagedPath(itemPath)
	if err != nil {
		return "", err
	}

	trimmed := strings.TrimSpace(newName)
	if trimmed == "" {
		return "", fmt.Errorf("new name cannot be empty")
	}
	if strings.ContainsAny(trimmed, `/\`) || trimmed == "." || trimmed == ".." || strings.Contains(trimmed, "..") {
		return "", fmt.Errorf("invalid name %q: must not contain path separators", newName)
	}

	info, err := os.Stat(src)
	if err != nil {
		return "", fmt.Errorf("item not found: %w", err)
	}

	if !info.IsDir() && strings.EqualFold(filepath.Ext(src), ".pdf") && !strings.EqualFold(filepath.Ext(trimmed), ".pdf") {
		trimmed += ".pdf"
	}

	dst := filepath.Join(filepath.Dir(src), trimmed)
	if dst == src {
		return src, nil
	}
	if _, err := os.Stat(dst); err == nil {
		return "", fmt.Errorf("an item named %q already exists", trimmed)
	}

	if err := os.Rename(src, dst); err != nil {
		return "", fmt.Errorf("failed to rename item: %w", err)
	}
	return dst, nil
}

// DeleteItem deletes a scan session folder or exported PDF inside ~/Pictures/CanonGSeriesDesk/.
func (s *Service) DeleteItem(itemPath string) error {
	target, err := s.validateManagedPath(itemPath)
	if err != nil {
		return err
	}

	info, err := os.Stat(target)
	if err != nil {
		return fmt.Errorf("item not found: %w", err)
	}

	if info.IsDir() {
		if err := os.RemoveAll(target); err != nil {
			return fmt.Errorf("failed to delete session folder: %w", err)
		}
		return nil
	}

	if err := os.Remove(target); err != nil {
		return fmt.Errorf("failed to delete file: %w", err)
	}
	return nil
}

// RevealInFinder reveals the session folder or PDF in macOS Finder (`open -R`).
func (s *Service) RevealInFinder(itemPath string) error {
	target, err := s.validateManagedPath(itemPath)
	if err != nil {
		return err
	}
	if _, err := os.Stat(target); err != nil {
		return fmt.Errorf("item not found: %w", err)
	}
	return exec.Command("open", "-R", target).Run()
}

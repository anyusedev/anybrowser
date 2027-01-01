package versions

import (
	"cmp"
	"errors"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/anyusedev/anybrowser/server/internal/version"
)

const (
	tooManyStops = 2
	badFor       = 24 * time.Hour
	stopsFile    = "stops"
)

type Store struct {
	Dir         string
	StableAfter time.Duration
}

func executableName() string {
	if runtime.GOOS == "windows" {
		return "anybrowser.exe"
	}
	return "anybrowser"
}

func (s Store) Path(release string) string { return filepath.Join(s.Dir, release, executableName()) }

func (s Store) has(release string) bool {
	info, err := os.Stat(s.Path(release))
	return err == nil && info.Mode().IsRegular()
}

func newestFirst(a, b string) int {
	switch {
	case version.IsNewer(a, b):
		return -1
	case version.IsNewer(b, a):
		return 1
	}
	return 0
}

func (s Store) installed() []string {
	entries, err := os.ReadDir(s.Dir)
	if err != nil {
		return nil
	}
	var found []string
	for _, entry := range entries {
		if version.IsRelease(entry.Name()) && s.has(entry.Name()) {
			found = append(found, entry.Name())
		}
	}
	slices.SortFunc(found, newestFirst)
	return found
}

func (s Store) install(release string, write func(io.Writer) error) (string, error) {
	folder := filepath.Dir(s.Path(release))
	if err := os.MkdirAll(folder, 0o700); err != nil {
		return "", err
	}
	partial, err := os.CreateTemp(folder, "partial-*")
	if err != nil {
		return "", err
	}
	defer os.Remove(partial.Name())
	err = errors.Join(write(partial), partial.Close())
	if err != nil {
		return "", err
	}
	if err := os.Chmod(partial.Name(), 0o700); err != nil {
		return "", err
	}
	return s.Path(release), os.Rename(partial.Name(), s.Path(release))
}

func (s Store) isCopyOf(release, executable string) bool {
	source, err := os.Stat(executable)
	if err != nil {
		return false
	}
	copied, err := os.Stat(s.Path(release))
	return err == nil && (os.SameFile(source, copied) || copied.Size() == source.Size() && !source.ModTime().After(copied.ModTime()))
}

func (s Store) Keep(release, executable string) string {
	if !version.IsRelease(release) {
		return executable
	}
	if s.isCopyOf(release, executable) {
		return s.Path(release)
	}
	kept, err := s.install(release, func(target io.Writer) error {
		source, err := os.Open(executable)
		if err != nil {
			return err
		}
		defer source.Close()
		_, err = io.Copy(target, source)
		return err
	})
	if err != nil {
		return executable
	}
	return kept
}

func (s Store) NewestFrom(release, executable string) string {
	for _, candidate := range s.installed() {
		if version.IsNewer(candidate, release) && !s.IsBad(candidate) {
			return s.Path(candidate)
		}
	}
	return executable
}

func (s Store) stopsPath(release string) string { return filepath.Join(s.Dir, release, stopsFile) }

func (s Store) stops(release string) int {
	info, err := os.Stat(s.stopsPath(release))
	if err != nil || time.Since(info.ModTime()) > badFor {
		return 0
	}
	source, err := os.ReadFile(s.stopsPath(release))
	if err != nil {
		return 0
	}
	count, _ := strconv.Atoi(strings.TrimSpace(string(source)))
	return count
}

func (s Store) setStops(release string, count int) {
	if count == 0 {
		_ = os.Remove(s.stopsPath(release))
		return
	}
	_ = os.WriteFile(s.stopsPath(release), []byte(strconv.Itoa(count)), 0o600)
}

func (s Store) IsBad(release string) bool { return s.stops(release) >= tooManyStops }

func (s Store) Reject(release string) { s.setStops(release, tooManyStops) }

func (s Store) Running(release string) (stopped func()) {
	if !version.IsRelease(release) || !s.has(release) {
		return func() {}
	}
	before := s.stops(release)
	s.setStops(release, before+1)
	stable := time.AfterFunc(cmp.Or(s.StableAfter, time.Minute), func() {
		s.setStops(release, 0)
		s.prune(release)
	})
	return func() {
		if stable.Stop() {
			s.setStops(release, before)
		}
	}
}

func (s Store) prune(current string) {
	older := slices.DeleteFunc(s.installed(), func(release string) bool { return !version.IsNewer(current, release) })
	for _, release := range older[min(1, len(older)):] {
		_ = os.RemoveAll(filepath.Join(s.Dir, release))
	}
}

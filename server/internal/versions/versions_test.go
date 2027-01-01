package versions_test

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/anyusedev/anybrowser/server/internal/versions"
	"github.com/anyusedev/anybrowser/server/internal/versions/versionstest"
)

const name = "@example/program"

func program(t *testing.T, content string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "program")
	if err := os.WriteFile(path, []byte(content), 0o700); err != nil {
		t.Fatal(err)
	}
	return path
}

func holds(t *testing.T, path, content string) {
	t.Helper()
	if got, err := os.ReadFile(path); err != nil || string(got) != content {
		t.Errorf("%s holds %q, %v; want %q", path, got, err, content)
	}
}

func listed(t *testing.T, dir string) []string {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, entry := range entries {
		names = append(names, entry.Name())
	}
	return names
}

func TestKeepsACopyOfTheProgram(t *testing.T) {
	store := versions.Store{Dir: t.TempDir()}
	own := program(t, "first")
	kept := store.Keep("0.9.0", own)
	if kept == own || !strings.HasPrefix(kept, filepath.Join(store.Dir, "0.9.0")) {
		t.Errorf("kept at %s", kept)
	}
	holds(t, kept, "first")
	if again := store.Keep("0.9.0", kept); again != kept {
		t.Errorf("copied itself to %s", again)
	}
	if names := listed(t, filepath.Dir(kept)); len(names) != 1 {
		t.Errorf("left %v", names)
	}
	holds(t, store.Keep("0.9.0", program(t, "rebuilt")), "rebuilt")
}

func TestRunsTheProgramItselfWhenItCannotKeepACopy(t *testing.T) {
	own := program(t, "first")
	if got := (versions.Store{Dir: filepath.Join(own, "versions")}).Keep("0.9.0", own); got != own {
		t.Errorf("got %s", got)
	}
	if got := (versions.Store{Dir: t.TempDir()}).Keep("../0.9.0", own); got != own {
		t.Errorf("got %s", got)
	}
}

func TestStartsTheNewestGoodVersion(t *testing.T) {
	store := versions.Store{Dir: t.TempDir()}
	own := store.Keep("0.9.0", program(t, "own"))
	if got := store.NewestFrom("0.9.0", own); got != own {
		t.Errorf("got %s", got)
	}
	newer := store.Keep("0.10.0", program(t, "newer"))
	newest := store.Keep("0.11.0", program(t, "newest"))
	for _, step := range []struct {
		from, want string
	}{{"0.9.0", newest}, {"0.9.0", newest}, {"0.9.0", newer}, {"0.12.0", "itself"}} {
		if got := store.NewestFrom(step.from, map[string]string{"0.9.0": own, "0.12.0": "itself"}[step.from]); got != step.want {
			t.Errorf("from %s got %s, want %s", step.from, got, step.want)
		}
		store.Running("0.11.0")
	}
	yesterday := time.Now().Add(-25 * time.Hour)
	if err := os.Chtimes(filepath.Join(store.Dir, "0.11.0", "stops"), yesterday, yesterday); err != nil {
		t.Fatal(err)
	}
	if got := store.NewestFrom("0.9.0", own); got != newest {
		t.Errorf("a day later got %s", got)
	}
}

func TestStoppingOnPurposeDoesNotCount(t *testing.T) {
	store := versions.Store{Dir: t.TempDir()}
	store.Keep("0.9.0", program(t, "own"))
	for range 3 {
		store.Running("0.9.0")()
	}
	if store.IsBad("0.9.0") {
		t.Error("counted")
	}
	store.Running("0.9.0")
	store.Running("0.9.0")()
	store.Running("0.9.0")
	if !store.IsBad("0.9.0") {
		t.Error("forgot two crashes")
	}
	store.Running("0.10.0")()
	if names := listed(t, store.Dir); !slices.Equal(names, []string{"0.9.0"}) {
		t.Errorf("made %v", names)
	}
}

func TestAStableVersionIsGoodAndReplacesOldOnes(t *testing.T) {
	store := versions.Store{Dir: t.TempDir(), StableAfter: time.Millisecond}
	for _, release := range []string{"0.8.0", "0.9.0", "0.10.0", "0.11.0", "0.12.0"} {
		store.Keep(release, program(t, release))
	}
	stopped := store.Running("0.11.0")
	want := []string{"0.10.0", "0.11.0", "0.12.0"}
	deadline := time.Now().Add(10 * time.Second)
	for !slices.Equal(listed(t, store.Dir), want) {
		if time.Now().After(deadline) {
			t.Fatalf("kept %v, want %v", listed(t, store.Dir), want)
		}
		time.Sleep(5 * time.Millisecond)
	}
	stopped()
	if names := listed(t, filepath.Join(store.Dir, "0.11.0")); len(names) != 1 {
		t.Errorf("left %v", names)
	}
}

func TestDownloadsANewerVersion(t *testing.T) {
	store := versions.Store{Dir: t.TempDir()}
	registry := versionstest.Serve(t, name, versionstest.Release{Version: "0.10.0", Program: []byte("newer")})
	for range 2 {
		newer, err := registry.Update(t.Context(), store, "0.9.0")
		if err != nil || newer != "0.10.0" {
			t.Fatalf("got %s, %v", newer, err)
		}
		holds(t, store.Path(newer), "newer")
	}
	if path, err := registry.Update(t.Context(), store, "0.10.0"); path != "" || err != nil {
		t.Errorf("updated to itself: %s, %v", path, err)
	}
	store.Reject("0.10.0")
	if path, err := registry.Update(t.Context(), store, "0.9.0"); path != "" || err != nil {
		t.Errorf("went back to a bad version: %s, %v", path, err)
	}
}

func TestRefusesWhatItCannotTrust(t *testing.T) {
	for _, test := range []struct {
		name, want string
		release    versionstest.Release
	}{
		{"wrong checksum", "does not match the checksum", versionstest.Release{Version: "0.10.0", Program: []byte("other"), Integrity: "sha512-AAAA"}},
		{"weak checksum", "does not match the checksum", versionstest.Release{Version: "0.10.0", Program: []byte("other"), Integrity: "sha1-AAAA"}},
		{"odd version", "the registry lists", versionstest.Release{Version: "0.10.0/../../other"}},
	} {
		store := versions.Store{Dir: t.TempDir()}
		path, err := versionstest.Serve(t, name, test.release).Update(t.Context(), store, "0.9.0")
		if path != "" || err == nil || !strings.Contains(err.Error(), test.want) {
			t.Errorf("%s: got %q, %v", test.name, path, err)
		}
		if path := store.NewestFrom("0.9.0", "own"); path != "own" {
			t.Errorf("%s: kept %s", test.name, path)
		}
	}
	registry := versionstest.Serve(t, name, versionstest.Release{Version: "0.10.0"})
	registry.Package = "@example/missing"
	if _, err := registry.Update(t.Context(), versions.Store{Dir: t.TempDir()}, "0.9.0"); err == nil || !strings.Contains(err.Error(), "404") {
		t.Errorf("got %v", err)
	}
}

func TestReadsTheRegistryOfNpm(t *testing.T) {
	t.Setenv("npm_config_registry", "")
	t.Setenv("NPM_CONFIG_REGISTRY", "")
	if got := versions.RegistryURL(); got != "https://registry.npmjs.org/" {
		t.Errorf("got %s", got)
	}
	t.Setenv("npm_config_registry", "https://npm.example.com/all")
	if got := versions.RegistryURL(); got != "https://npm.example.com/all/" {
		t.Errorf("got %s", got)
	}
}

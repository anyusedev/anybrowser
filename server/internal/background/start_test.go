package background

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

const helper = "AGENT_BROWSER_BRIDGE_TEST_HELPER"

func TestMain(m *testing.M) {
	if os.Getenv(helper) != "" {
		_, _ = os.Stdout.WriteString("secret=" + os.Getenv("OPENAI_API_KEY") + " helper=" + os.Getenv(helper) + "\n")
		return
	}
	os.Exit(m.Run())
}

func TestPassesOnOnlyWhatTheServerNeeds(t *testing.T) {
	got := Environment([]string{"PATH=/bin", "Path=C:\\", "https_proxy=http://proxy", "npm_config_registry=https://npm.example", "AGENT_BROWSER_BRIDGE_PORT=1", "OPENAI_API_KEY=x", "GITHUB_TOKEN=y", "HOMEBREW=z"})
	want := []string{"PATH=/bin", "Path=C:\\", "https_proxy=http://proxy", "npm_config_registry=https://npm.example", "AGENT_BROWSER_BRIDGE_PORT=1"}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got %v", got)
	}
}

func TestStartsInTheBackgroundAndLogs(t *testing.T) {
	t.Setenv(helper, "yes")
	t.Setenv("OPENAI_API_KEY", "hidden")
	log := filepath.Join(t.TempDir(), "server.log")
	if err := os.WriteFile(log, []byte(strings.Repeat("x", maxLogSize+1)), 0o600); err != nil {
		t.Fatal(err)
	}
	exited, err := Start(log, os.Args[0])
	if err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-exited:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(20 * time.Second):
		t.Fatal("did not finish")
	}
	written, err := os.ReadFile(log)
	if err != nil || !strings.HasPrefix(string(written), "secret= helper=yes\n") {
		t.Errorf("got %.80q, %v", written, err)
	}
}

func TestReportsACommandThatCannotStart(t *testing.T) {
	dir := t.TempDir()
	if _, err := Start(filepath.Join(dir, "missing", "server.log"), os.Args[0]); err == nil {
		t.Error("started without a log")
	}
	exited, err := Start(filepath.Join(dir, "server.log"), filepath.Join(dir, "nothing"))
	if err != nil {
		t.Fatal(err)
	}
	if err := <-exited; err == nil {
		t.Error("ran a missing program")
	}
}

func TestTriesTheNextWayOnlyWhenRefusedAtOnce(t *testing.T) {
	refused := errors.New("refused")
	two := []*exec.Cmd{exec.Command("one"), exec.Command("two")}
	var tried []string
	err := firstLasting(two, func(attempt *exec.Cmd) error {
		tried = append(tried, attempt.Args[0])
		if attempt.Args[0] == "one" {
			return refused
		}
		return nil
	})
	if err != nil || !reflect.DeepEqual(tried, []string{"one", "two"}) {
		t.Errorf("got %v, %v", tried, err)
	}
	if err := firstLasting(two, func(*exec.Cmd) error { return refused }); !errors.Is(err, refused) {
		t.Errorf("got %v", err)
	}
}

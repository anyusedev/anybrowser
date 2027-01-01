package main

import (
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/anyusedev/anybrowser/server/internal/schema"
	"github.com/anyusedev/anybrowser/server/internal/version"
	"github.com/anyusedev/anybrowser/server/internal/versions/versionstest"
)

const (
	versionVariable = "AGENT_BROWSER_BRIDGE_TEST_VERSION"
	crashVariable   = "AGENT_BROWSER_BRIDGE_TEST_CRASH"
	checkVariable   = "AGENT_BROWSER_BRIDGE_TEST_CHECK"
	patience        = 30 * time.Second
)

var serverProcess = regexp.MustCompile(`anybrowser server (\S+) is running in process (\d+)`)

func TestMain(m *testing.M) {
	if release = os.Getenv(versionVariable); release != "" {
		behaveLikeARelease()
		main()
		return
	}
	os.Exit(m.Run())
}

func behaveLikeARelease() {
	if executable, err := os.Executable(); err == nil {
		if folder := filepath.Base(filepath.Dir(executable)); version.IsRelease(folder) {
			release = folder
		}
	}
	firstCheck, _ = time.ParseDuration(os.Getenv(checkVariable))
	if crashing, after, found := strings.Cut(os.Getenv(crashVariable), "="); found && crashing == release {
		delay, _ := time.ParseDuration(after)
		switch {
		case delay == 0:
			os.Exit(3)
		case slices.Contains(os.Args, serveCommand):
			time.AfterFunc(delay, func() { os.Exit(3) })
		}
	}
}

type setup struct {
	t    *testing.T
	env  []string
	dir  string
	port int
}

func prepare(t *testing.T) setup {
	t.Helper()
	dir, err := os.MkdirTemp("", "ab")
	if err != nil {
		t.Fatal(err)
	}
	free, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer free.Close()
	s := setup{t, nil, dir, free.Addr().(*net.TCPAddr).Port}
	t.Cleanup(func() {
		for _, started := range s.started() {
			if process, err := os.FindProcess(started.pid); err == nil {
				_ = process.Kill()
			}
		}
		s.eventually("the folder to be free", func() bool { return os.RemoveAll(dir) == nil })
	})
	return s
}

func (s setup) command(version string, arguments ...string) *exec.Cmd {
	command := exec.Command(os.Args[0], arguments...)
	command.Env = append(os.Environ(),
		versionVariable+"="+version, dirVariable+"="+s.dir, portVariable+"="+strconv.Itoa(s.port), idleVariable+"=2", "XDG_RUNTIME_DIR=")
	command.Env = append(command.Env, s.env...)
	return command
}

type startedServer struct {
	version string
	pid     int
}

func (s setup) log() string {
	log, _ := os.ReadFile(filepath.Join(s.dir, fmt.Sprintf("server-%d.log", s.port)))
	return string(log)
}

func (s setup) kill(server startedServer) {
	s.t.Helper()
	process, err := os.FindProcess(server.pid)
	if err == nil {
		err = process.Kill()
	}
	if err != nil {
		s.t.Fatal(err)
	}
}

func (s setup) started() []startedServer {
	var servers []startedServer
	for _, match := range serverProcess.FindAllStringSubmatch(s.log(), -1) {
		pid, _ := strconv.Atoi(match[2])
		servers = append(servers, startedServer{match[1], pid})
	}
	return servers
}

func (s setup) eventually(what string, holds func() bool) {
	s.t.Helper()
	deadline := time.Now().Add(patience)
	for !holds() {
		if time.Now().After(deadline) {
			s.t.Fatalf("still waiting: %s\n%s", what, s.log())
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func (s setup) agent(version string) *mcp.ClientSession {
	s.t.Helper()
	client := mcp.NewClient(&mcp.Implementation{Name: "test", Version: "1"}, nil)
	connected, err := client.Connect(s.t.Context(), &mcp.CommandTransport{Command: s.command(version)}, nil)
	if err != nil {
		s.t.Fatal(err)
	}
	s.t.Cleanup(func() { _ = connected.Close() })
	return connected
}

func (s setup) works(agent *mcp.ClientSession) {
	s.t.Helper()
	result, err := agent.CallTool(s.t.Context(), &mcp.CallToolParams{Name: "browser_status"})
	if err != nil || result.IsError {
		s.t.Errorf("got %v, %v", result, err)
		return
	}
	if text := result.Content[0].(*mcp.TextContent).Text; !strings.Contains(text, `"role": "host"`) {
		s.t.Errorf("got %s", text)
	}
}

func TestAgentsStartedTogetherShareOneServer(t *testing.T) {
	s := prepare(t)
	agents := make([]*mcp.ClientSession, 5)
	var starting sync.WaitGroup
	for i := range agents {
		starting.Go(func() { agents[i] = s.agent("0.9.0") })
	}
	starting.Wait()
	for _, agent := range agents {
		s.works(agent)
	}
	if servers := s.started(); len(servers) != 1 {
		t.Errorf("started %v", servers)
	}
	_ = agents[0].Close()
	s.works(agents[1])
}

func TestTheServerOutlivesAgentsAndThenStops(t *testing.T) {
	s := prepare(t)
	first := s.agent("0.9.0")
	_ = first.Close()
	s.works(s.agent("0.9.0"))
	if servers := s.started(); len(servers) != 1 {
		t.Errorf("started %v", servers)
	}
}

func TestTheServerStopsWhenNobodyUsesIt(t *testing.T) {
	s := prepare(t)
	_ = s.agent("0.9.0").Close()
	s.eventually("the server to stop", func() bool { return strings.Contains(s.log(), "so it stops") })
	s.works(s.agent("0.9.0"))
	if servers := s.started(); len(servers) != 2 {
		t.Errorf("started %v", servers)
	}
}

func TestAgentsRecoverWhenTheServerIsKilled(t *testing.T) {
	s := prepare(t)
	first, second := s.agent("0.9.0"), s.agent("0.9.0")
	s.kill(s.started()[0])
	s.eventually("a new server", func() bool { return len(s.started()) == 2 })
	s.works(first)
	s.works(second)
	if servers := s.started(); len(servers) != 2 {
		t.Errorf("started %v", servers)
	}
}

func TestTheNewestServerServesEveryAgent(t *testing.T) {
	s := prepare(t)
	older := s.agent("0.9.0")
	newer := s.agent("0.10.0")
	s.eventually("the older agent to move", func() bool {
		result, err := older.CallTool(t.Context(), &mcp.CallToolParams{Name: "browser_status"})
		return err == nil && strings.Contains(result.Content[0].(*mcp.TextContent).Text, `"role": "host"`)
	})
	s.works(newer)
	s.works(s.agent("0.9.0"))
	servers := s.started()
	if len(servers) != 2 || servers[0].version != "0.9.0" || servers[1].version != "0.10.0" {
		t.Errorf("started %v", servers)
	}
}

func (s setup) publishes(release string) setup {
	s.t.Helper()
	program, err := os.ReadFile(os.Args[0])
	if err != nil {
		s.t.Fatal(err)
	}
	registry := versionstest.Serve(s.t, schema.Load().ServerPackage, versionstest.Release{Version: release, Program: program})
	s.env = append(s.env, "npm_config_registry="+registry.URL, checkVariable+"=500ms")
	return s
}

func (s setup) runs(versions ...string) bool {
	var started []string
	for _, server := range s.started() {
		started = append(started, server.version)
	}
	return slices.Equal(started, versions)
}

func TestUpdatesUnderTwoOpenSessions(t *testing.T) {
	s := prepare(t).publishes("0.10.0")
	first, second := s.agent("0.9.0"), s.agent("0.9.0")
	s.eventually("the new version", func() bool { return s.runs("0.9.0", "0.10.0") })
	for range 20 {
		for _, agent := range []*mcp.ClientSession{first, second} {
			if result, err := agent.CallTool(t.Context(), &mcp.CallToolParams{Name: "browser_status"}); err != nil || result.IsError {
				t.Fatalf("got %v, %v", result, err)
			}
		}
		time.Sleep(20 * time.Millisecond)
	}
	s.eventually("the sessions to move", func() bool {
		result, err := first.CallTool(t.Context(), &mcp.CallToolParams{Name: "browser_status"})
		return err == nil && strings.Contains(result.Content[0].(*mcp.TextContent).Text, `"role": "host"`)
	})
	s.works(s.agent("0.9.0"))
	if !s.runs("0.9.0", "0.10.0") {
		t.Errorf("started %v", s.started())
	}
}

func TestReturnsFromAVersionThatKeepsCrashing(t *testing.T) {
	s := prepare(t).publishes("0.10.0")
	s.env = append(s.env, crashVariable+"=0.10.0=1s")
	agent := s.agent("0.9.0")
	s.eventually("the previous version to return", func() bool { return s.runs("0.9.0", "0.10.0", "0.10.0", "0.9.0") })
	s.works(agent)
	time.Sleep(time.Second)
	s.works(agent)
	if servers := s.started(); len(servers) != 4 {
		t.Errorf("started %v", servers)
	}
}

func TestNeverSwitchesToAVersionThatDoesNotRun(t *testing.T) {
	s := prepare(t).publishes("0.10.0")
	s.env = append(s.env, crashVariable+"=0.10.0=0s")
	agent := s.agent("0.9.0")
	s.eventually("the new version to be refused", func() bool { return strings.Contains(s.log(), "version 0.10.0 does not run here") })
	s.kill(s.started()[0])
	s.eventually("the same version to return", func() bool { return s.runs("0.9.0", "0.9.0") })
	s.works(agent)
}

func TestRunsItsOwnServerWhenItCannotStartTheSharedOne(t *testing.T) {
	s := prepare(t)
	file := filepath.Join(s.dir, "file")
	if err := os.WriteFile(file, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	blocked := s
	blocked.dir = filepath.Join(file, "home")
	blocked.works(blocked.agent("0.9.0"))
}

func TestKeepsTheSessionOfALauncher(t *testing.T) {
	t.Setenv(sessionVariable, "launched")
	t.Setenv(startedVariable, "1767225600000")
	if got, err := (settings{}).greeting(); err != nil || got.SessionID != "launched" || got.StartedAt != 1767225600000 {
		t.Errorf("got %+v, %v", got, err)
	}
}

func TestSessionsWithoutALauncherHaveTheirOwnID(t *testing.T) {
	t.Setenv(sessionVariable, "")
	first, _ := settings{}.greeting()
	second, _ := settings{}.greeting()
	if first.SessionID == "" || first.SessionID == second.SessionID {
		t.Errorf("got %q and %q", first.SessionID, second.SessionID)
	}
}

func TestExplainsAWrongSetting(t *testing.T) {
	s := prepare(t)
	command := s.command("0.9.0")
	command.Env = append(command.Env, portVariable+"=browser")
	output, err := command.CombinedOutput()
	if err == nil || !strings.Contains(string(output), portVariable+" is not a number: browser") {
		t.Errorf("got %s, %v", output, err)
	}
	output, err = s.command("0.9.0", "dance").CombinedOutput()
	if err == nil || !strings.Contains(string(output), "unknown command: dance") {
		t.Errorf("got %s, %v", output, err)
	}
}

func TestUsesTheVersionOfTheNpmPackage(t *testing.T) {
	current, err := readSettings()
	if err != nil {
		t.Fatal(err)
	}
	if current.version != schema.LoadSurface().Version || current.version == "" {
		t.Errorf("got %q", current.version)
	}
}

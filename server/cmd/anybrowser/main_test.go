package main

import (
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/anyusedev/anybrowser/server/internal/schema"
)

const (
	versionVariable = "AGENT_BROWSER_BRIDGE_TEST_VERSION"
	patience        = 30 * time.Second
)

var serverProcess = regexp.MustCompile(`anybrowser server (\S+) is running in process (\d+)`)

func TestMain(m *testing.M) {
	if release = os.Getenv(versionVariable); release != "" {
		main()
		return
	}
	os.Exit(m.Run())
}

type setup struct {
	t    *testing.T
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
	s := setup{t, dir, free.Addr().(*net.TCPAddr).Port}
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
	return command
}

type startedServer struct {
	version string
	pid     int
}

func (s setup) started() []startedServer {
	log, err := os.ReadFile(filepath.Join(s.dir, fmt.Sprintf("server-%d.log", s.port)))
	if err != nil {
		return nil
	}
	var servers []startedServer
	for _, match := range serverProcess.FindAllStringSubmatch(string(log), -1) {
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
			s.t.Fatalf("still waiting: %s", what)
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
	s.eventually("the server to stop", func() bool {
		log, _ := os.ReadFile(filepath.Join(s.dir, fmt.Sprintf("server-%d.log", s.port)))
		return strings.Contains(string(log), "so it stops")
	})
	s.works(s.agent("0.9.0"))
	if servers := s.started(); len(servers) != 2 {
		t.Errorf("started %v", servers)
	}
}

func TestAgentsRecoverWhenTheServerIsKilled(t *testing.T) {
	s := prepare(t)
	first, second := s.agent("0.9.0"), s.agent("0.9.0")
	process, err := os.FindProcess(s.started()[0].pid)
	if err != nil {
		t.Fatal(err)
	}
	if err := process.Kill(); err != nil {
		t.Fatal(err)
	}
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

package shared

import (
	"context"
	"errors"
	"io/fs"
	"net"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/anyusedev/anybrowser/server/internal/link"
)

const patience = 15 * time.Second

func endpoint(t *testing.T) link.Endpoint {
	t.Helper()
	dir, err := os.MkdirTemp("", "ab")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	free, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer free.Close()
	return link.Endpoint{Dir: dir, Port: free.Addr().(*net.TCPAddr).Port}
}

type running struct {
	t    *testing.T
	stop context.CancelFunc
	done chan error
}

func run(t *testing.T, options Options) *running {
	t.Helper()
	ctx, stop := context.WithCancel(context.Background())
	r := &running{t, stop, make(chan error, 1)}
	go func() {
		r.done <- New(options).Run(ctx)
		close(r.done)
	}()
	t.Cleanup(func() {
		stop()
		r.ends()
	})
	return r
}

func (r *running) ends() error {
	r.t.Helper()
	select {
	case err := <-r.done:
		return err
	case <-time.After(patience):
		r.t.Fatal("the server keeps running")
		return nil
	}
}

func greet(t *testing.T, e link.Endpoint, greeting link.Greeting) (*link.Conn, link.Welcome) {
	t.Helper()
	deadline := time.Now().Add(patience)
	for {
		if dialled, err := e.Dial(t.Context()); err == nil {
			conn := link.NewConn(dialled)
			if welcome, err := conn.Greet(greeting); err == nil {
				t.Cleanup(func() { _ = conn.Close() })
				return conn, welcome
			}
			_ = conn.Close()
		}
		if time.Now().After(deadline) {
			t.Fatal("no server answers")
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func wantNoSocket(t *testing.T, e link.Endpoint) {
	t.Helper()
	sockets, err := filepath.Glob(filepath.Join(e.Dir, "*.sock"))
	if err != nil || len(sockets) != 0 {
		t.Errorf("left %v behind, %v", sockets, err)
	}
	lock, locked, err := e.TryLock()
	if err != nil || !locked {
		t.Fatalf("left the lock behind: %v", err)
	}
	lock.Release()
}

func TestServesSessionsOverTheSocket(t *testing.T) {
	e := endpoint(t)
	run(t, Options{Endpoint: e, Version: "0.9.0"})
	for range 2 {
		conn, welcome := greet(t, e, link.Greeting{Version: "0.9.0", SessionID: "one"})
		if !welcome.Accepted {
			t.Fatal("refused the session")
		}
		client := mcp.NewClient(&mcp.Implementation{Name: "test", Version: "1"}, nil)
		connected, err := client.Connect(t.Context(), &mcp.IOTransport{Reader: conn, Writer: conn}, nil)
		if err != nil {
			t.Fatal(err)
		}
		if result, err := connected.CallTool(t.Context(), &mcp.CallToolParams{Name: "browser_status"}); err != nil || result.IsError {
			t.Errorf("got %v, %v", result, err)
		}
	}
}

func TestStopsWhenIdleAndLeavesNothingBehind(t *testing.T) {
	e := endpoint(t)
	server := run(t, Options{Endpoint: e, Version: "0.9.0", Idle: 200 * time.Millisecond})
	conn, _ := greet(t, e, link.Greeting{Version: "0.9.0"})
	select {
	case <-server.done:
		t.Fatal("stopped while an agent was connected")
	case <-time.After(500 * time.Millisecond):
	}
	_ = conn.Close()
	if err := server.ends(); err != nil {
		t.Error(err)
	}
	wantNoSocket(t, e)
}

func TestStopsWhenAskedTo(t *testing.T) {
	e := endpoint(t)
	server := run(t, Options{Endpoint: e, Version: "0.9.0"})
	conn, _ := greet(t, e, link.Greeting{Version: "0.9.0"})
	server.stop()
	if err := server.ends(); err != nil {
		t.Error(err)
	}
	if _, err := conn.ReadLine(); err == nil {
		t.Error("kept the session")
	}
	wantNoSocket(t, e)
}

func TestLeavesAnEqualOrNewerServerAlone(t *testing.T) {
	e := endpoint(t)
	run(t, Options{Endpoint: e, Version: "0.9.0"})
	conn, _ := greet(t, e, link.Greeting{Version: "0.9.0"})
	for _, version := range []string{"0.9.0", "0.8.0"} {
		if err := run(t, Options{Endpoint: e, Version: version}).ends(); !errors.Is(err, ErrAlreadyRunning) {
			t.Errorf("%s: got %v", version, err)
		}
	}
	if err := conn.SetReadDeadline(time.Now().Add(50 * time.Millisecond)); err != nil {
		t.Fatal(err)
	}
	if _, err := conn.ReadLine(); !errors.Is(err, os.ErrDeadlineExceeded) {
		t.Errorf("the session was disturbed: %v", err)
	}
}

func TestANewerServerReplacesAnOlderOne(t *testing.T) {
	e := endpoint(t)
	older := run(t, Options{Endpoint: e, Version: "0.9.0"})
	conn, _ := greet(t, e, link.Greeting{Version: "0.9.0"})
	if _, welcome := greet(t, e, link.Greeting{Version: "0.10.0"}); welcome.Accepted || welcome.Version != "0.9.0" {
		t.Errorf("got %+v", welcome)
	}
	run(t, Options{Endpoint: e, Version: "0.10.0", Resume: true})
	line, err := conn.ReadLine()
	if err != nil || string(line) != `{"jsonrpc":"2.0","method":"anybrowser/move"}`+"\n" {
		t.Errorf("got %q, %v", line, err)
	}
	if _, welcome := greet(t, e, link.Greeting{Version: "0.9.0"}); !welcome.Accepted || welcome.Version != "0.10.0" {
		t.Errorf("got %+v", welcome)
	}
	select {
	case <-older.done:
		t.Error("stopped before its session ended")
	case <-time.After(50 * time.Millisecond):
	}
	_ = conn.Close()
	if err := older.ends(); err != nil {
		t.Error(err)
	}
}

func TestStopsWaitingForSessionsThatDoNotMove(t *testing.T) {
	e := endpoint(t)
	older := run(t, Options{Endpoint: e, Version: "0.9.0", DrainMax: 50 * time.Millisecond})
	greet(t, e, link.Greeting{Version: "0.9.0"})
	run(t, Options{Endpoint: e, Version: "0.10.0"})
	if err := older.ends(); err != nil {
		t.Error(err)
	}
}

func TestCarriesOnWhenTheNewerServerDoesNotStart(t *testing.T) {
	e := endpoint(t)
	run(t, Options{Endpoint: e, Version: "0.9.0", SuccessorMax: 200 * time.Millisecond})
	kept, _ := greet(t, e, link.Greeting{Version: "0.9.0"})
	greet(t, e, link.Greeting{Version: "0.10.0", Replace: true})
	time.Sleep(50 * time.Millisecond)
	if _, welcome := greet(t, e, link.Greeting{Version: "0.9.0"}); !welcome.Accepted {
		t.Errorf("got %+v", welcome)
	}
	if err := kept.SetReadDeadline(time.Now().Add(50 * time.Millisecond)); err != nil {
		t.Fatal(err)
	}
	if _, err := kept.ReadLine(); !errors.Is(err, os.ErrDeadlineExceeded) {
		t.Errorf("the session was disturbed: %v", err)
	}
}

func TestReportsAFolderItCannotUse(t *testing.T) {
	e := endpoint(t)
	file := filepath.Join(e.Dir, "file")
	if err := os.WriteFile(file, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	e.Dir = filepath.Join(file, "home")
	if err := New(Options{Endpoint: e, Version: "0.9.0"}).Run(t.Context()); err == nil || errors.Is(err, fs.ErrExist) {
		t.Errorf("got %v", err)
	}
	held := endpoint(t)
	lock, _, err := held.TryLock()
	if err != nil {
		t.Fatal(err)
	}
	defer lock.Release()
	if err := New(Options{Endpoint: held, Version: "0.9.0", SuccessorMax: 50 * time.Millisecond}).Run(t.Context()); err == nil {
		t.Error("ran without the lock")
	}
}

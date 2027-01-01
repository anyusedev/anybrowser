package link

import (
	"net"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/anyusedev/anybrowser/server/internal/wire"
)

func endpoint(t *testing.T) Endpoint {
	t.Helper()
	dir, err := os.MkdirTemp("", "ab")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	e := Endpoint{Dir: filepath.Join(dir, "home"), Port: 17373}
	if err := e.Prepare(); err != nil {
		t.Fatal(err)
	}
	return e
}

func TestOnlyOneServerHoldsTheLock(t *testing.T) {
	e := endpoint(t)
	lock, locked, err := e.TryLock()
	if err != nil || !locked {
		t.Fatalf("got %v, %v", locked, err)
	}
	if _, again, err := e.TryLock(); again || err != nil {
		t.Errorf("got %v, %v", again, err)
	}
	if other, locked, err := (Endpoint{Dir: e.Dir, Port: 17374}).TryLock(); !locked || err != nil {
		t.Errorf("another port is locked too: %v", err)
	} else {
		other.Release()
	}
	lock.Release()
	again, locked, err := e.TryLock()
	if err != nil || !locked {
		t.Fatalf("got %v, %v", locked, err)
	}
	again.Release()
}

func TestListensAgainAfterAServerLeftItsSocketBehind(t *testing.T) {
	e := endpoint(t)
	left, err := e.Listen()
	if err != nil {
		t.Fatal(err)
	}
	left.(*net.UnixListener).SetUnlinkOnClose(false)
	_ = left.Close()
	if _, err := e.Dial(t.Context()); err == nil {
		t.Error("reached a server that is gone")
	}
	listener, err := e.Listen()
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	conn, err := e.Dial(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	_ = conn.Close()
}

func TestGreeting(t *testing.T) {
	for name, test := range map[string]struct {
		greeting Greeting
		accepted bool
	}{
		"same version":    {Greeting{Version: "0.9.0", SessionID: "one", StartedAt: 1234, Project: &wire.AgentProject{Name: "shop", Path: "/shop"}}, true},
		"older connector": {Greeting{Version: "0.8.0"}, true},
		"newer connector": {Greeting{Version: "0.10.0"}, false},
		"replacement":     {Greeting{Version: "0.9.0", Replace: true}, false},
	} {
		t.Run(name, func(t *testing.T) {
			near, far := net.Pipe()
			type answer struct {
				greeting Greeting
				accepted bool
				err      error
			}
			answered := make(chan answer, 1)
			go func() {
				greeting, accepted, err := NewConn(far).Answer("0.9.0")
				answered <- answer{greeting, accepted, err}
			}()
			welcome, err := NewConn(near).Greet(test.greeting)
			if err != nil || welcome != (Welcome{"0.9.0", test.accepted}) {
				t.Errorf("got %+v, %v", welcome, err)
			}
			got := <-answered
			if got.err != nil || got.accepted != test.accepted || got.greeting.Version != test.greeting.Version || got.greeting.SessionID != test.greeting.SessionID {
				t.Errorf("got %+v", got)
			}
		})
	}
}

func TestRefusesAnythingElse(t *testing.T) {
	near, far := net.Pipe()
	go func() {
		_, _ = near.Write([]byte("GET / HTTP/1.1\r\n"))
		_ = near.Close()
	}()
	if _, accepted, err := NewConn(far).Answer("0.9.0"); accepted || err == nil {
		t.Error("accepted a stranger")
	}
}

func TestMessagesAfterTheGreetingAreKept(t *testing.T) {
	near, far := net.Pipe()
	go func() { _, _ = near.Write([]byte("{\"version\":\"0.9.0\"}\nfirst\nsecond\n")) }()
	go func() {
		buffer := make([]byte, 1024)
		for {
			if _, err := near.Read(buffer); err != nil {
				return
			}
		}
	}()
	conn := NewConn(far)
	if _, accepted, err := conn.Answer("0.9.0"); !accepted || err != nil {
		t.Fatalf("got %v, %v", accepted, err)
	}
	for _, want := range []string{"first\n", "second\n"} {
		if line, err := conn.ReadLine(); err != nil || string(line) != want {
			t.Errorf("got %q, %v", line, err)
		}
	}
	if err := conn.SetDeadline(time.Now()); err != nil {
		t.Error(err)
	}
}

package session

import (
	"context"
	"net"
	"reflect"
	"runtime"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/anyusedev/anybrowser/server/internal/wire"
)

func skipOnWindows(t *testing.T) {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("uses Unix paths")
	}
}

func TestProjectFromPath(t *testing.T) {
	skipOnWindows(t)
	if got := ProjectFromPath("/home/ada/code/shop", home); got == nil || *got != (wire.AgentProject{Name: "shop", Path: "/home/ada/code/shop"}) {
		t.Errorf("got %v", got)
	}
	for _, path := range []string{home, "/", ""} {
		if got := ProjectFromPath(path, home); got != nil {
			t.Errorf("%q: got %v", path, got)
		}
	}
}

func TestProjectFromRoots(t *testing.T) {
	skipOnWindows(t)
	got := projectFromRoots([]*mcp.Root{
		{URI: "https://example.com/repo"},
		{URI: "file:///home/ada"},
		{URI: "file:///home/ada/code/my%20shop", Name: "Shop"},
		{URI: "file:///home/ada/code/other"},
	}, home)
	if got == nil || *got != (wire.AgentProject{Name: "Shop", Path: "/home/ada/code/my shop"}) {
		t.Errorf("got %v", got)
	}
	for _, roots := range [][]*mcp.Root{nil, {{URI: "file://remote-host/share"}}, {{URI: "file://%zz"}}} {
		if got := projectFromRoots(roots, home); got != nil {
			t.Errorf("got %v", got)
		}
	}
}

func onlyProject(fake *fakeBridge) *wire.AgentProject {
	if agents := fake.listed(); len(agents) == 1 {
		return agents[0].Project
	}
	return nil
}

func TestFollowsTheRootsOfTheClient(t *testing.T) {
	skipOnWindows(t)
	fake := newBridge(nil)
	client := plainClient()
	client.AddRoots(&mcp.Root{URI: "file:///home/ada/code/shop"})
	started := &wire.AgentProject{Name: "started", Path: "/home/ada/started"}
	join(t, startServer(fake, 0), Identity{Project: started}, client)
	eventually(t, "the project from the roots", func() bool {
		return reflect.DeepEqual(onlyProject(fake), &wire.AgentProject{Name: "shop", Path: "/home/ada/code/shop"})
	})
	client.RemoveRoots("file:///home/ada/code/shop")
	client.AddRoots(&mcp.Root{URI: "file:///home/ada/code/blog"})
	eventually(t, "the new project", func() bool {
		return reflect.DeepEqual(onlyProject(fake), &wire.AgentProject{Name: "blog", Path: "/home/ada/code/blog"})
	})
}

func TestListsItsAgentsUntilTheyLeave(t *testing.T) {
	fake := newBridge(nil)
	server := startServer(fake, 0)
	started := time.UnixMilli(1234)
	project := &wire.AgentProject{Name: "shop", Path: "/home/ada/code/shop"}
	first := join(t, server, Identity{SessionID: "one", StartedAt: started, Project: project}, plainClient())
	eventually(t, "the first agent", func() bool {
		return reflect.DeepEqual(fake.listed(), []wire.AgentInfo{{
			ServerVersion: "1.2.3", Client: &wire.AgentClient{Name: "contract-test", Version: "0.0.1"}, SessionID: "one", StartedAt: 1234, Project: project,
		}})
	})
	join(t, server, Identity{SessionID: "two"}, plainClient())
	if got := len(fake.listed()); got != 2 {
		t.Errorf("got %d agents", got)
	}
	first.leave()
	if agents := fake.listed(); len(agents) != 1 || agents[0].SessionID != "two" {
		t.Errorf("got %v", agents)
	}
}

func TestEndsSessionsWhenTheServerStops(t *testing.T) {
	fake := newBridge(nil)
	server := startServer(fake, 0)
	ctx, stop := context.WithCancel(t.Context())
	clientSide, serverSide := net.Pipe()
	served := make(chan error, 1)
	go func() { served <- server.Serve(ctx, serverSide, Identity{}) }()
	if _, err := plainClient().Connect(t.Context(), &mcp.IOTransport{Reader: clientSide, Writer: clientSide}, nil); err != nil {
		t.Fatal(err)
	}
	stop()
	select {
	case <-served:
	case <-time.After(patience):
		t.Fatal("the session kept running")
	}
	if agents := fake.listed(); len(agents) != 0 {
		t.Errorf("got %v", agents)
	}
}

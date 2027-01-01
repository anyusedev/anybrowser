package bridge

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/anyusedev/anybrowser/server/internal/wire"
)

type nodeServer struct {
	t       *testing.T
	input   io.WriteCloser
	answers *json.Decoder
	process *exec.Cmd
	calls   int
}

func startNodeServer(t *testing.T, port int) *nodeServer {
	t.Helper()
	entry, err := filepath.Abs("../../../packages/server/dist/index.js")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(entry); err != nil {
		t.Fatalf("build the Node.js server first with npm run build -w packages/server: %v", err)
	}
	process := exec.Command("node", entry)
	process.Env = append(os.Environ(), "AGENT_BROWSER_BRIDGE_WORKER=1", fmt.Sprintf("AGENT_BROWSER_BRIDGE_PORT=%d", port))
	input, err := process.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	output, err := process.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := process.Start(); err != nil {
		t.Fatal(err)
	}
	node := &nodeServer{t: t, input: input, answers: json.NewDecoder(bufio.NewReader(output)), process: process}
	t.Cleanup(node.stop)
	node.ask("initialize", map[string]any{"protocolVersion": "2025-06-18", "capabilities": map[string]any{}, "clientInfo": map[string]any{"name": "node-agent", "version": "1.0"}})
	node.write(map[string]any{"jsonrpc": "2.0", "method": "notifications/initialized"})
	return node
}

func (n *nodeServer) stop() {
	_ = n.input.Close()
	_ = n.process.Wait()
}

func (n *nodeServer) write(message map[string]any) {
	n.t.Helper()
	if err := json.NewEncoder(n.input).Encode(message); err != nil {
		n.t.Fatal(err)
	}
}

func (n *nodeServer) ask(method string, params map[string]any) json.RawMessage {
	n.t.Helper()
	n.calls++
	n.write(map[string]any{"jsonrpc": "2.0", "id": n.calls, "method": method, "params": params})
	for {
		var message struct {
			ID     int             `json:"id"`
			Result json.RawMessage `json:"result"`
		}
		if err := n.answers.Decode(&message); err != nil {
			n.t.Fatal(err)
		}
		if message.ID == n.calls && message.Result != nil {
			return message.Result
		}
	}
}

func (n *nodeServer) call(tool string) string {
	n.t.Helper()
	var result struct {
		Content []struct {
			Text string `json:"text"`
		} `json:"content"`
	}
	if err := json.Unmarshal(n.ask("tools/call", map[string]any{"name": tool, "arguments": map[string]any{}}), &result); err != nil || len(result.Content) == 0 {
		n.t.Fatalf("%s answered %+v, error %v", tool, result, err)
	}
	texts := make([]string, len(result.Content))
	for i, content := range result.Content {
		texts[i] = content.Text
	}
	return strings.Join(texts, "\n")
}

func (n *nodeServer) waitForRole(role Role, state string) {
	n.t.Helper()
	eventually(n.t, fmt.Sprintf("the Node.js server is %s and %s", role, state), func() bool {
		var status struct {
			Role  Role   `json:"role"`
			State string `json:"state"`
		}
		_ = json.Unmarshal([]byte(n.call("browser_status")), &status)
		return status.Role == role && status.State == state
	})
}

func (n *nodeServer) listsTabs() {
	n.t.Helper()
	if text := n.call("chrome_tabs_list"); !strings.Contains(text, "Shared tab") {
		n.t.Errorf("listed %s", text)
	}
}

func listTabs(t *testing.T, b *Bridge) {
	t.Helper()
	request(b, Call{Method: "tabs.list"}).gives(t, `[{"title":"Shared tab"}]`)
}

var sharedTabs = always([]map[string]string{{"title": "Shared tab"}})

func TestNodeServerJoinsThisOne(t *testing.T) {
	host := startBridge(t, nil)
	extension := connectExtension(t, host, named("aaaa1111", "Chrome", ""), sharedTabs)
	node := startNodeServer(t, host.Status().Port)
	node.waitForRole(RoleRelay, StateConnected)
	node.listsTabs()
	waitForAgents(t, extension.agents, "node-agent")
	eventually(t, "the call is reported", func() bool {
		activity := extension.agents()[0].Activity
		return activity != nil && activity.LastTool == "chrome_tabs_list"
	})
	host.Stop()
	node.waitForRole(RoleHost, StateListening)
}

func TestNodeServerIsJoinedByThisOne(t *testing.T) {
	first := startBridge(t, nil)
	port := first.Status().Port
	first.Stop()
	node := startNodeServer(t, port)
	node.waitForRole(RoleHost, StateListening)
	extension, err := dialExtension(t, port, named("aaaa1111", "Chrome", ""), sharedTabs)
	if err != nil {
		t.Fatal(err)
	}
	node.waitForRole(RoleHost, StateConnected)
	shared := startBridge(t, func(options *Options) { options.Port = port })
	one, two := session("1", "one"), session("2", "two")
	one.ServerVersion, two.ServerVersion = "0.0.1", "0.0.1"
	shared.SetAgents([]wire.AgentInfo{one, two})
	waitForRole(t, shared, RoleRelay, StateConnected)
	waitForAgents(t, extension.agents, "node-agent", "one", "two")
	listTabs(t, shared)
	node.stop()
	waitForRole(t, shared, RoleHost, StateListening)
}

func TestNodeServerHostsOnlyWhenItIsNewer(t *testing.T) {
	older := startBridge(t, func(options *Options) {
		options.Version = "0.0.1"
		options.Timing.HandoverWait = 5 * time.Second
	})
	older.SetAgents(agentOn("0.0.1"))
	port := older.Status().Port
	extension := connectExtension(t, older, named("aaaa1111", "Chrome", ""), sharedTabs)
	followed := reconnectWhenClosed(t, extension, port)
	node := startNodeServer(t, port)
	<-followed
	node.waitForRole(RoleHost, StateConnected)
	waitForRole(t, older, RoleRelay, StateConnected)
	node.listsTabs()
	listTabs(t, older)
	older.Stop()

	var latest *fakeExtension
	eventually(t, "the extension connects again", func() bool {
		connected, err := dialExtension(t, port, named("aaaa1111", "Chrome", ""), sharedTabs)
		latest = connected
		return err == nil
	})
	node.waitForRole(RoleHost, StateConnected)
	followed = reconnectWhenClosed(t, latest, port)
	newer := startBridge(t, func(options *Options) {
		options.Port = port
		options.Version = "99.0.0"
	})
	newer.SetAgents(agentOn("99.0.0"))
	<-followed
	waitForRole(t, newer, RoleHost, StateConnected)
	node.waitForRole(RoleRelay, StateConnected)
	node.listsTabs()
	listTabs(t, newer)
}

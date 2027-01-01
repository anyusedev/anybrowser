package session

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"strings"
	"testing"
	"time"

	"github.com/anyusedev/anybrowser/server/internal/bridge"
)

const parallelCalls = 60

type rawAgent struct {
	t       *testing.T
	stream  net.Conn
	answers *bufio.Reader
}

func connectRaw(t *testing.T, fake *fakeBridge) rawAgent {
	t.Helper()
	near, far := net.Pipe()
	t.Cleanup(func() { _ = near.Close() })
	go func() { _ = startServer(fake, 0).Serve(context.WithoutCancel(t.Context()), far, Identity{}) }()
	agent := rawAgent{t, near, bufio.NewReader(near)}
	agent.write(`{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"raw","version":"1"}}}`)
	agent.answer()
	agent.write(`{"jsonrpc":"2.0","method":"notifications/initialized"}`)
	return agent
}

func (a rawAgent) write(lines ...string) {
	if _, err := io.WriteString(a.stream, strings.Join(lines, "\n")+"\n"); err != nil {
		a.t.Error(err)
	}
}

func (a rawAgent) answer() string {
	a.t.Helper()
	line, err := a.answers.ReadString('\n')
	if err != nil {
		a.t.Fatal(err)
	}
	return line
}

func callLine(id int, tool, arguments string) string {
	return fmt.Sprintf(`{"jsonrpc":"2.0","id":%d,"method":"tools/call","params":{"name":%q,"arguments":%s}}`, id, tool, arguments)
}

func TestParallelCallsReachTheBrowserInOrder(t *testing.T) {
	release := make(chan struct{})
	fake := newBridge(func(bridge.Call, object) (any, error) { <-release; return object{}, nil }, chrome("aaaa1111", ""))
	agent := connectRaw(t, fake)
	var lines []string
	for i := range parallelCalls {
		lines = append(lines, callLine(i+1, "chrome_tabs_close", fmt.Sprintf(`{"tabIds":[%d]}`, i)))
	}
	go agent.write(lines...)
	deadline := time.Now().Add(patience)
	for len(fake.requested()) < parallelCalls && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	close(release)
	for i, call := range fake.requested() {
		var params struct{ TabIDs []int }
		if err := json.Unmarshal(call.Params, &params); err != nil || len(params.TabIDs) != 1 || params.TabIDs[0] != i {
			t.Fatalf("request %d was %s", i, call.Params)
		}
	}
	for range parallelCalls {
		agent.answer()
	}
}

func TestCallsThatNeverReachTheBrowserDoNotHoldUpOthers(t *testing.T) {
	agent := connectRaw(t, newBridge(nil, chrome("aaaa1111", "")))
	started := time.Now()
	go agent.write(
		callLine(1, "no_such_tool", `{}`),
		callLine(2, "chrome_tabs_close", `{"tabIds":"wrong"}`),
		callLine(3, statusTool, `{}`),
		`{"jsonrpc":"2.0","id":4,"method":"ping"}`,
		`{"jsonrpc":"2.0","id":5,"method":"tools/call"}`,
		callLine(6, "chrome_tabs_list", `{}`),
	)
	for range 6 {
		agent.answer()
	}
	if took := time.Since(started); took > 2*claimTimeout {
		t.Errorf("took %s", took)
	}
}

func TestBatchesCountAsToolCalls(t *testing.T) {
	for line, want := range map[string]bool{
		callLine(1, statusTool, `{}`):                                 true,
		"[" + callLine(1, statusTool, `{}`) + "]":                     true,
		`{"jsonrpc":"2.0","id":1,"method":"ping"}`:                    false,
		`{"jsonrpc":"2.0","id":1,"result":{"text":"\"tools/call\""}}`: false,
		`[{"jsonrpc":"2.0","id":1,"method":"ping"}]`:                  false,
		`broken`: false,
	} {
		if got := callsTool([]byte(line)); got != want {
			t.Errorf("got %t for %s", got, line)
		}
	}
}

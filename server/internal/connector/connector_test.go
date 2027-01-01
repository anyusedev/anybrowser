package connector

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/anyusedev/anybrowser/server/internal/link"
)

const (
	patience    = 10 * time.Second
	initialize  = `{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}`
	initialized = `{"jsonrpc":"2.0","method":"notifications/initialized"}`
	listTools   = `{"jsonrpc":"2.0","id":"list","method":"tools/list"}`
	move        = `{"jsonrpc":"2.0","method":"anybrowser/move"}`
)

func toolCall(id string) string {
	return `{"jsonrpc":"2.0","id":` + id + `,"method":"tools/call","params":{"name":"chrome_tabs_list"}}`
}

func answerTo(id, from string) string {
	return `{"jsonrpc":"2.0","id":` + id + `,"result":{"from":"` + from + `"}}`
}

type fakeServer struct {
	t     *testing.T
	conn  net.Conn
	lines chan string
}

func (f *fakeServer) write(line string) {
	if _, err := f.conn.Write([]byte(line + "\n")); err != nil {
		f.t.Errorf("the connector is gone: %v", err)
	}
}

func (f *fakeServer) wants(lines ...string) {
	f.t.Helper()
	for _, want := range lines {
		if got := next(f.t, f.lines); got != want {
			f.t.Fatalf("server got  %s\nwant %s", got, want)
		}
	}
}

func (f *fakeServer) wantsReplay() {
	f.t.Helper()
	got := parse([]byte(next(f.t, f.lines)))
	if got.Method != "initialize" || got.key() != initializeID || !strings.Contains(string(got.Params), "2025-06-18") {
		f.t.Fatalf("got %+v", got)
	}
}

func (f *fakeServer) closes() {
	f.t.Helper()
	select {
	case line, open := <-f.lines:
		if open {
			f.t.Errorf("got %s instead of the end", line)
		}
	case <-time.After(patience):
		f.t.Error("the connection stays open")
	}
}

func next(t *testing.T, lines <-chan string) string {
	t.Helper()
	select {
	case line, open := <-lines:
		if !open {
			t.Fatal("the connection ended")
		}
		return line
	case <-time.After(patience):
		t.Fatal("nothing arrived")
	}
	return ""
}

func readLines(source io.Reader) chan string {
	lines := make(chan string, 100)
	go func() {
		defer close(lines)
		scanner := bufio.NewScanner(source)
		for scanner.Scan() {
			lines <- scanner.Text()
		}
	}()
	return lines
}

type harness struct {
	t       *testing.T
	client  *io.PipeWriter
	output  chan string
	done    chan error
	servers chan *fakeServer

	mu       sync.Mutex
	version  string
	failing  int
	restarts []bool
}

func (h *harness) connect(ctx context.Context, restarted bool) (*Server, error) {
	h.mu.Lock()
	h.restarts = append(h.restarts, restarted)
	version := h.version
	failing := h.failing > 0
	if failing {
		h.failing--
	}
	h.mu.Unlock()
	if failing {
		return nil, errors.New("not now")
	}
	near, far := net.Pipe()
	h.servers <- &fakeServer{h.t, far, readLines(far)}
	return &Server{link.NewConn(near), version}, nil
}

func (h *harness) set(change func()) {
	h.mu.Lock()
	defer h.mu.Unlock()
	change()
}

func (h *harness) server() *fakeServer {
	h.t.Helper()
	select {
	case server := <-h.servers:
		return server
	case <-time.After(patience):
		h.t.Fatal("no new connection")
		return nil
	}
}

func (h *harness) send(lines ...string) {
	h.t.Helper()
	for _, line := range lines {
		if _, err := h.client.Write([]byte(line + "\n")); err != nil {
			h.t.Fatal(err)
		}
	}
}

func (h *harness) gets(lines ...string) {
	h.t.Helper()
	for _, want := range lines {
		if got := next(h.t, h.output); got != want {
			h.t.Fatalf("agent got  %s\nwant %s", got, want)
		}
	}
}

func (h *harness) getsError(id, part string) {
	h.t.Helper()
	line := next(h.t, h.output)
	var answer struct {
		ID    json.RawMessage
		Error struct {
			Code    int
			Message string
		}
	}
	if err := json.Unmarshal([]byte(line), &answer); err != nil || string(answer.ID) != id || answer.Error.Code != internalError || !strings.Contains(answer.Error.Message, part) {
		h.t.Fatalf("got %s, want an error for %s with %q", line, id, part)
	}
}

func (h *harness) getsListChanges() {
	h.t.Helper()
	got := []string{parse([]byte(next(h.t, h.output))).Method, parse([]byte(next(h.t, h.output))).Method}
	if !reflect.DeepEqual(got, listsChanged) {
		h.t.Errorf("got %v", got)
	}
}

func (h *harness) ends() {
	h.t.Helper()
	select {
	case <-h.done:
	case <-time.After(patience):
		h.t.Fatal("the connector keeps running")
	}
}

func start(t *testing.T, change func(*harness, *Options)) *harness {
	t.Helper()
	input, client := io.Pipe()
	output, agent := io.Pipe()
	h := &harness{t: t, client: client, output: readLines(output), done: make(chan error, 1), servers: make(chan *fakeServer, 10), version: "1.0.0"}
	options := Options{Input: input, Output: agent, Connect: h.connect, Retry: 10 * time.Millisecond, MaxRetry: 20 * time.Millisecond}
	if change != nil {
		change(h, &options)
	}
	go func() {
		h.done <- Run(context.Background(), options)
		close(h.done)
	}()
	t.Cleanup(func() {
		_ = client.Close()
		_ = output.Close()
		h.ends()
	})
	return h
}

func started(t *testing.T, change func(*harness, *Options)) (*harness, *fakeServer) {
	t.Helper()
	h := start(t, change)
	first := h.server()
	h.send(initialize, initialized)
	first.wants(initialize)
	first.write(answerTo("0", "first"))
	first.wants(initialized)
	h.gets(answerTo("0", "first"))
	return h, first
}

func TestPassesMessagesUnchanged(t *testing.T) {
	h, server := started(t, nil)
	h.send(toolCall("1"), "not json")
	server.wants(toolCall("1"), "not json")
	note := `{"jsonrpc":"2.0", "method":"notifications/message","params":{"level":"info"}}`
	server.write(note)
	server.write(answerTo("1", "first"))
	h.gets(note, answerTo("1", "first"))
	if h.restarts[0] {
		t.Error("the first start is not a restart")
	}
}

func TestHoldsMessagesUntilAServerAnswers(t *testing.T) {
	h := start(t, func(h *harness, _ *Options) { h.failing = 2 })
	h.send(initialize)
	server := h.server()
	server.wants(initialize)
}

func TestEndsWithTheAgent(t *testing.T) {
	h, server := started(t, nil)
	_ = h.client.Close()
	h.ends()
	server.closes()
}

func TestEndsWhenTheAgentStopsReading(t *testing.T) {
	input, client := io.Pipe()
	defer client.Close()
	output, agent := io.Pipe()
	_ = output.Close()
	near, far := net.Pipe()
	done := make(chan error, 1)
	go func() {
		done <- Run(context.Background(), Options{Input: input, Output: agent, Connect: func(context.Context, bool) (*Server, error) {
			return &Server{link.NewConn(near), "1.0.0"}, nil
		}})
	}()
	if _, err := far.Write([]byte(listTools + "\n")); err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-done:
		if err == nil {
			t.Error("ended without a reason")
		}
	case <-time.After(patience):
		t.Error("the connector keeps running")
	}
}

func TestReconnectsAfterACrash(t *testing.T) {
	h, first := started(t, nil)
	h.send(toolCall("1"), listTools)
	first.wants(toolCall("1"), listTools)
	_ = first.conn.Close()
	h.getsError("1", "may or may not have taken effect")
	second := h.server()
	second.wantsReplay()
	second.write(`{"jsonrpc":"2.0","method":"notifications/message"}`)
	second.write(answerTo(initializeID, "second"))
	second.wants(initialized, listTools)
	second.write(answerTo(`"list"`, "second"))
	h.gets(answerTo(`"list"`, "second"))
	h.mu.Lock()
	defer h.mu.Unlock()
	if !reflect.DeepEqual(h.restarts, []bool{false, true}) {
		t.Errorf("got %v", h.restarts)
	}
}

func TestRepeatsInitializeWhenACrashCutItOff(t *testing.T) {
	h := start(t, nil)
	first := h.server()
	h.send(initialize)
	first.wants(initialize)
	_ = first.conn.Close()
	second := h.server()
	second.wants(initialize)
	second.write(answerTo("0", "second"))
	h.gets(answerTo("0", "second"))
}

func TestHoldsInitializedDuringARestart(t *testing.T) {
	h := start(t, nil)
	first := h.server()
	h.send(initialize)
	first.wants(initialize)
	first.write(answerTo("0", "first"))
	h.gets(answerTo("0", "first"))
	_ = first.conn.Close()
	second := h.server()
	second.wantsReplay()
	h.send(initialized)
	second.write(answerTo(initializeID, "second"))
	second.wants(initialized)
	h.send(listTools)
	second.wants(listTools)
}

func TestAnswersHeldRequestsWhileNoServerStarts(t *testing.T) {
	h, first := started(t, func(h *harness, options *Options) {
		options.Retry = 100 * time.Millisecond
		options.MaxRetry = 100 * time.Millisecond
	})
	h.set(func() { h.failing = 1 })
	_ = first.conn.Close()
	time.Sleep(20 * time.Millisecond)
	h.send(toolCall("7"))
	h.getsError("7", "restarting")
	second := h.server()
	second.wantsReplay()
	second.write(answerTo(initializeID, "second"))
	second.wants(initialized)
}

func TestTriesAgainWhenANewServerRefuses(t *testing.T) {
	h, first := started(t, nil)
	_ = first.conn.Close()
	second := h.server()
	second.wantsReplay()
	second.write(`{"jsonrpc":"2.0","id":` + initializeID + `,"error":{"code":-1,"message":"nope"}}`)
	second.closes()
	third := h.server()
	third.wantsReplay()
	_ = third.conn.Close()
	h.server().wantsReplay()
}

func TestMovesToANewerServer(t *testing.T) {
	h, first := started(t, nil)
	h.send(toolCall("1"))
	first.wants(toolCall("1"))
	first.write(`{"jsonrpc":"2.0","id":9,"method":"roots/list"}`)
	h.gets(`{"jsonrpc":"2.0","id":9,"method":"roots/list"}`)

	h.set(func() { h.version = "1.1.0" })
	first.write(move)
	second := h.server()
	second.wantsReplay()
	second.write(answerTo(initializeID, "second"))
	second.wants(initialized)
	h.getsListChanges()

	h.send(toolCall("2"))
	second.wants(toolCall("2"))
	cancel := `{"jsonrpc":"2.0","method":"notifications/cancelled","params":{"requestId":1}}`
	roots := `{"jsonrpc":"2.0","id":9,"result":{"roots":[]}}`
	h.send(cancel, roots)
	first.wants(cancel, roots)
	first.write(answerTo("1", "first"))
	h.gets(answerTo("1", "first"))
	first.closes()
	second.write(answerTo("2", "second"))
	h.gets(answerTo("2", "second"))
}

func TestStaysWhenThereIsNothingToMoveTo(t *testing.T) {
	h, first := started(t, nil)
	h.set(func() { h.failing = 1 })
	first.write(move)
	eventually(t, "the attempt", func() bool {
		h.mu.Lock()
		defer h.mu.Unlock()
		return h.failing == 0
	})
	h.send(toolCall("1"))
	first.wants(toolCall("1"))
	first.write(answerTo("1", "first"))
	h.gets(answerTo("1", "first"))
}

func TestAnswersWhatTheOldServerNeverFinished(t *testing.T) {
	h, first := started(t, func(_ *harness, options *Options) { options.Drain = 50 * time.Millisecond })
	h.send(toolCall("1"))
	first.wants(toolCall("1"))
	first.write(move)
	second := h.server()
	second.wantsReplay()
	second.write(answerTo(initializeID, "second"))
	second.wants(initialized)
	h.getsError("1", "updated")
	first.closes()
}

func eventually(t *testing.T, what string, holds func() bool) {
	t.Helper()
	deadline := time.Now().Add(patience)
	for !holds() {
		if time.Now().After(deadline) {
			t.Fatalf("still waiting: %s", what)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func TestBacksOff(t *testing.T) {
	c := &connector{options: Options{Retry: time.Second, MaxRetry: 30 * time.Second}}
	for _, test := range []struct {
		crashes, failures int
		want              time.Duration
	}{{0, 0, 0}, {1, 0, time.Second}, {1, 2, 4 * time.Second}, {40, 40, 30 * time.Second}} {
		c.crashes, c.failures = test.crashes, test.failures
		if got := c.backOff(); got != test.want {
			t.Errorf("%+v: got %s", test, got)
		}
	}
}

package bridge

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"log"
	mathrand "math/rand/v2"
	"net"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/coder/websocket"

	"github.com/anyusedev/anybrowser/server/internal/instances"
	"github.com/anyusedev/anybrowser/server/internal/schema"
	"github.com/anyusedev/anybrowser/server/internal/version"
	"github.com/anyusedev/anybrowser/server/internal/wire"
)

const (
	relayPath                 = "/relay"
	establishAttempts         = 5
	retryDelay                = 2 * time.Second
	rejoinAfterHandover       = 500 * time.Millisecond
	protocolMismatchCloseCode = 4001
	handoverCloseCode         = 4002
	windowsAddressInUse       = syscall.Errno(10048)
)

func (b *Bridge) Start() (int, error) {
	err := b.establish()
	b.mu.Lock()
	defer b.mu.Unlock()
	if err != nil {
		b.failure = err.Error()
		b.scheduleEstablish(retryDelay)
		return 0, err
	}
	return b.port, nil
}

func (b *Bridge) settled() bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.role != ""
}

func (b *Bridge) establish() error {
	b.establishing.Lock()
	defer b.establishing.Unlock()
	var joining error
	for range establishAttempts {
		if b.settled() {
			return nil
		}
		err := b.listen()
		if err == nil || !isPortTaken(err) {
			return err
		}
		if joining = b.join(); joining == nil {
			return nil
		}
		if !b.pause(50*time.Millisecond + mathrand.N(200*time.Millisecond)) {
			return errStopped
		}
	}
	return fmt.Errorf(
		"Port %d is already in use by a program that is not a compatible anybrowser server (%w). If it is an older anybrowser version, update it or close that agent session.",
		b.options.Port, joining,
	)
}

func (b *Bridge) scheduleEstablish(wait time.Duration) {
	if b.retrying {
		return
	}
	b.retrying = true
	b.spawn(func() {
		if !b.pause(wait) {
			return
		}
		err := b.establish()
		b.mu.Lock()
		defer b.mu.Unlock()
		b.retrying = false
		if err != nil {
			b.failure = err.Error()
		}
		if b.role == "" {
			b.scheduleEstablish(retryDelay)
		}
	})
}

func isPortTaken(err error) bool {
	return errors.Is(err, syscall.EADDRINUSE) || errors.Is(err, windowsAddressInUse)
}

func (b *Bridge) address() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return net.JoinHostPort(b.options.Host, strconv.Itoa(b.port))
}

func (b *Bridge) listen() error {
	listener, err := net.Listen("tcp", b.address())
	if err != nil {
		return err
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.stopped {
		_ = listener.Close()
		return errStopped
	}
	server := &http.Server{ReadHeaderTimeout: 10 * time.Second, ErrorLog: log.New(io.Discard, "", 0)}
	server.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { b.accept(server, w, r) })
	if b.upstream != nil {
		b.leaveHost()
	}
	b.server = server
	b.role = RoleHost
	b.failure = ""
	b.port = listener.Addr().(*net.TCPAddr).Port
	b.logf("Hosting the bridge on ws://%s", listener.Addr())
	b.spawn(func() { _ = server.Serve(listener) })
	b.notifyChange()
	return nil
}

func (b *Bridge) allows(r *http.Request) bool {
	origin := r.Header.Get("Origin")
	if r.RequestURI == relayPath {
		return len(r.Header.Values("Origin")) == 0
	}
	return slices.ContainsFunc(schema.Load().Browsers, func(browser schema.Browser) bool {
		if id := b.options.ExtensionID; id != "" {
			return origin == browser.Origin+id
		}
		return strings.HasPrefix(origin, browser.Origin)
	})
}

func (b *Bridge) accept(server *http.Server, w http.ResponseWriter, r *http.Request) {
	if !b.allows(r) {
		http.Error(w, http.StatusText(http.StatusUnauthorized), http.StatusUnauthorized)
		return
	}
	isRelay := r.RequestURI == relayPath
	var challenge string
	if isRelay {
		challenge = rand.Text()
		w.Header().Set(challengeHeader, challenge)
	}
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{Subprotocols: wire.Subprotocols(), InsecureSkipVerify: true})
	if err != nil {
		return
	}
	attach := func() {
		b.attachExtension(&extension{socket: newSocket(conn), codec: wire.NewCodec(conn.Subprotocol())})
	}
	if isRelay {
		attach = func() { b.attachRelay(&relay{socket: newSocket(conn), challenge: challenge}) }
	}
	if !b.attach(server, attach) {
		_ = conn.CloseNow()
	}
}

func (b *Bridge) attach(server *http.Server, attach func()) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.stopped || b.server != server {
		return false
	}
	attach()
	return true
}

func (b *Bridge) attachExtension(from *extension) {
	b.extensions = append(b.extensions, from)
	b.run(from.socket, func(frame wire.Frame) {
		if message, ok := from.codec.Decode(frame); ok {
			b.onExtensionMessage(from, message)
		}
	}, func() { b.extensionClosed(from) })
}

func (b *Bridge) onExtensionMessage(from *extension, message wire.ExtensionMessage) {
	b.mu.Lock()
	defer b.mu.Unlock()
	switch message := message.(type) {
	case wire.Hello:
		b.welcome(from, message)
	case wire.Ping:
		b.tell(from, wire.Pong{})
	case wire.Reloading:
		from.reloading = true
		b.logf("Extension is reloading to install an update")
	case wire.Response:
		b.settle(message)
	}
}

func (b *Bridge) welcome(from *extension, hello wire.Hello) {
	if !slices.Contains(b.extensions, from) {
		return
	}
	if expected := schema.Load().ProtocolVersion; hello.ProtocolVersion != expected {
		b.logf("Extension speaks protocol v%d, server expects v%d; update whichever is older.", hello.ProtocolVersion, expected)
		from.close(protocolMismatchCloseCode, "Protocol version mismatch")
		return
	}
	b.replaceSameInstance(from, hello)
	from.hello = &hello
	delete(b.expected, keyOf(hello))
	b.logf("Extension %s connected from %s", hello.ExtensionVersion, instances.Describe(hello))
	b.tell(from, wire.Agents{Agents: b.sessions()})
	b.broadcastStatus()
	b.notifyChange()
}

func (b *Bridge) replaceSameInstance(incoming *extension, hello wire.Hello) {
	for _, previous := range slices.Clone(b.extensions) {
		if previous != incoming && previous.hello != nil && keyOf(*previous.hello) == keyOf(hello) {
			b.forgetExtension(previous)
			previous.close(schema.Load().ReplacedCloseCode, "Replaced by a newer connection")
			b.failPending(connectionLost("The extension reconnected."), previous.socket)
		}
	}
}

func (b *Bridge) forgetExtension(gone *extension) {
	b.extensions = slices.DeleteFunc(b.extensions, func(other *extension) bool { return other == gone })
}

func (b *Bridge) extensionClosed(gone *extension) {
	if !slices.Contains(b.extensions, gone) {
		return
	}
	b.forgetExtension(gone)
	if gone.hello == nil {
		return
	}
	reason := "disconnected"
	if gone.reloading {
		reason = "reloaded to install an update"
	}
	b.expect(keyOf(*gone.hello), b.graceAfterClose(gone.reloading))
	b.failPending(connectionLost(fmt.Sprintf("The browser extension in %s %s.", gone.hello.Browser, reason)), gone.socket)
	b.broadcastStatus()
	b.notifyChange()
	b.logf("Extension %s from %s", reason, gone.hello.Browser)
}

func (b *Bridge) graceAfterClose(reloading bool) time.Duration {
	switch {
	case reloading:
		return b.options.Timing.ReloadGrace
	case b.role == "":
		return b.options.Timing.HostChangeGrace
	}
	return b.options.Timing.ReconnectGrace
}

func (b *Bridge) attachRelay(from *relay) {
	b.relays = append(b.relays, from)
	b.logf("Agent session joined (%d relayed)", len(b.relays))
	b.sendStatus(from)
	b.run(from.socket, func(frame wire.Frame) {
		message, ok := wire.DecodeFromRelay(frame)
		if !ok {
			return
		}
		if request, ok := message.(wire.RelayRequest); ok {
			b.serveInTurn(from, request)
			return
		}
		b.onRelayMessage(from, message)
	}, func() { b.relayClosed(from) })
}

func (b *Bridge) onRelayMessage(from *relay, message wire.RelayMessage) {
	b.mu.Lock()
	defer b.mu.Unlock()
	switch message := message.(type) {
	case wire.RelayProof:
		b.checkProof(from, message.Proof)
	case wire.RelayAgent:
		b.noteUnproven(from, message.Agent)
		from.agent = &message.Agent
		b.broadcastAgents()
		b.considerHandover(from, message.Agent)
	}
}

func (b *Bridge) serveInTurn(from *relay, request wire.RelayRequest) {
	passed := make(chan struct{})
	pass := sync.OnceFunc(func() { close(passed) })
	b.mu.Lock()
	b.spawn(func() {
		defer pass()
		b.serveRelay(WithTurn(b.ctx, pass), from, request)
	})
	b.mu.Unlock()
	select {
	case <-passed:
	case <-b.ctx.Done():
	}
}

func (b *Bridge) serveRelay(ctx context.Context, from *relay, request wire.RelayRequest) {
	call := Call{Browser: request.Browser, Instance: request.Instance, Method: request.Method, Params: request.Params, Agent: request.Agent}
	if call.Browser == "" {
		call.Browser = "chrome"
	}
	response := wire.Response{ID: request.ID}
	result, err := b.Request(ctx, call)
	if b.ctx.Err() != nil {
		return
	}
	if err != nil {
		text := err.Error()
		response.Error = &text
	} else {
		response.Result = result
	}
	b.reply(from, response)
}

func (b *Bridge) relayClosed(gone *relay) {
	b.relays = slices.DeleteFunc(b.relays, func(other *relay) bool { return other == gone })
	if gone.agent != nil {
		b.forgetIfGone(gone.agent.SessionID)
	}
	b.logf("Agent session left (%d relayed)", len(b.relays))
	b.broadcastAgents()
}

func (b *Bridge) reply(to *relay, message wire.HostMessage) {
	frame, err := wire.EncodeForRelay(message)
	if err != nil {
		b.logf("Could not answer an agent session: %v", err)
		return
	}
	to.send(frame)
}

func (b *Bridge) sendStatus(to *relay) {
	b.reply(to, wire.Status{Extensions: b.connected(), Reconnecting: b.reconnecting()})
}

func (b *Bridge) broadcastStatus() {
	if b.stopped {
		return
	}
	for _, relay := range b.relays {
		b.sendStatus(relay)
	}
}

func (b *Bridge) considerHandover(successor *relay, agent wire.AgentInfo) {
	if b.handingOver || b.role != RoleHost || !version.IsNewer(agent.ServerVersion, b.options.Version) {
		return
	}
	b.handingOver = true
	b.logf("An agent session with server %s joined; handing the bridge over to it", agent.ServerVersion)
	_ = b.server.Close()
	b.server = nil
	b.reply(successor, wire.Handover{})
	b.spawn(func() { b.handOver(successor) })
}

func (b *Bridge) handOver(successor *relay) {
	select {
	case <-successor.closed:
	case <-time.After(b.options.Timing.HandoverWait):
	case <-b.ctx.Done():
		return
	}
	b.whenSettled(nil)
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.stopped {
		return
	}
	b.role = ""
	b.failure = "Handing the bridge over to a newer anybrowser server; please retry."
	for _, extension := range b.extensions {
		extension.close(handoverCloseCode, "Bridge handed over to a newer server")
	}
	for _, relay := range b.relays {
		relay.close(handoverCloseCode, "Bridge handed over to a newer server")
	}
	b.handingOver = false
	b.scheduleEstablish(rejoinAfterHandover)
}

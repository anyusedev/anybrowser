package bridge

import (
	"context"
	"math/rand/v2"
	"net/http"
	"time"

	"github.com/coder/websocket"

	"github.com/anyusedev/anybrowser/server/internal/wire"
)

const (
	dialTimeout     = 5 * time.Second
	normalCloseCode = 1000
)

var withoutProxy = &http.Client{Transport: &http.Transport{DisableKeepAlives: true}}

type upstream struct {
	*socket
	browsers  []wire.Hello
	announced bool
	links     map[string]*socket
}

func (b *Bridge) dialHost() (*socket, string, error) {
	ctx, cancel := context.WithTimeout(b.ctx, dialTimeout)
	defer cancel()
	conn, answer, err := websocket.Dial(ctx, "ws://"+b.address()+relayPath, &websocket.DialOptions{HTTPClient: withoutProxy})
	if err != nil {
		return nil, "", err
	}
	return newSocket(conn), answer.Header.Get(challengeHeader), nil
}

func (b *Bridge) join() error {
	dialled, challenge, err := b.dialHost()
	if err != nil {
		return err
	}
	host := &upstream{socket: dialled, links: make(map[string]*socket)}
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.stopped {
		dialled.terminate()
		return errStopped
	}
	b.upstream = host
	b.role = RoleRelay
	b.failure = ""
	b.logf("Another agent session hosts the bridge; relaying through it on port %d", b.port)
	b.run(host.socket, func(frame wire.Frame) { b.onHostFrame(host, frame) }, func() { b.hostClosed(host) })
	b.prove(host.socket, challenge)
	b.announceAgents(host)
	b.notifyChange()
	return nil
}

func (b *Bridge) announce(to *socket, agent wire.AgentInfo) {
	frame, err := wire.EncodeForHost(wire.RelayAgent{Agent: agent})
	if err != nil {
		b.logf("Could not announce an agent session: %v", err)
		return
	}
	to.send(frame)
}

func (b *Bridge) announceAgents(host *upstream) {
	if len(b.own) == 0 {
		if host.announced {
			host.close(normalCloseCode, "No agent sessions left")
		}
		return
	}
	host.announced = true
	b.announce(host.socket, b.own[0])
	for i, agent := range b.own {
		if link, ok := host.links[agent.SessionID]; ok {
			if link != nil {
				b.announce(link, agent)
			}
			continue
		}
		if i > 0 {
			host.links[agent.SessionID] = nil
			b.spawn(func() { b.link(host, agent.SessionID) })
		}
	}
	for sessionID, link := range host.links {
		if _, present := b.ownAgent(sessionID); !present {
			delete(host.links, sessionID)
			if link != nil {
				link.close(normalCloseCode, "Agent session ended")
			}
		}
	}
}

func (b *Bridge) link(host *upstream, sessionID string) {
	dialled, challenge, err := b.dialHost()
	b.mu.Lock()
	defer b.mu.Unlock()
	if err != nil {
		delete(host.links, sessionID)
		return
	}
	agent, wanted := b.ownAgent(sessionID)
	existing, reserved := host.links[sessionID]
	if b.stopped || b.upstream != host || !wanted || !reserved || existing != nil {
		dialled.terminate()
		return
	}
	host.links[sessionID] = dialled
	b.run(dialled, func(frame wire.Frame) {
		if message, ok := wire.DecodeFromHost(frame); ok && message == (wire.Handover{}) {
			b.startTakeOver(host)
		}
	}, func() {})
	b.prove(dialled, challenge)
	b.announce(dialled, agent)
}

func (b *Bridge) ownAgent(sessionID string) (wire.AgentInfo, bool) {
	for _, agent := range b.own {
		if agent.SessionID == sessionID {
			return agent, true
		}
	}
	return wire.AgentInfo{}, false
}

func (b *Bridge) onHostFrame(host *upstream, frame wire.Frame) {
	message, ok := wire.DecodeFromHost(frame)
	if !ok {
		return
	}
	if _, isHandover := message.(wire.Handover); isHandover {
		b.startTakeOver(host)
		return
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	switch message := message.(type) {
	case wire.Response:
		b.settle(message)
	case wire.Status:
		host.browsers = message.Extensions
		for _, entry := range message.Reconnecting {
			b.expect(instanceKey{entry.Browser, entry.InstanceID}, time.Duration(entry.WaitMs*float64(time.Millisecond)))
		}
		b.notifyChange()
	}
}

func (b *Bridge) leaveHost() {
	for _, hello := range b.upstream.browsers {
		b.expect(keyOf(hello), b.options.Timing.HostChangeGrace)
	}
	b.upstream = nil
}

func (b *Bridge) closeLinks(host *upstream) {
	for sessionID, link := range host.links {
		delete(host.links, sessionID)
		if link != nil {
			link.close(normalCloseCode, "Left the host")
		}
	}
}

func (b *Bridge) hostClosed(host *upstream) {
	b.closeLinks(host)
	b.failPending(connectionLost("The agent session hosting the bridge exited."), host.socket)
	if b.upstream != host {
		return
	}
	b.leaveHost()
	b.role = ""
	b.failure = "The agent session hosting the bridge exited; taking over."
	b.logf("Bridge host went away; re-establishing")
	b.notifyChange()
	b.scheduleEstablish(rand.N(300 * time.Millisecond))
}

func (b *Bridge) startTakeOver(host *upstream) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.spawn(func() { b.takeOver(host) })
}

func (b *Bridge) isUpstream(host *upstream) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.upstream == host
}

func (b *Bridge) takeOver(host *upstream) {
	for range establishAttempts {
		if !b.isUpstream(host) {
			return
		}
		err := b.listen()
		if err == nil {
			b.logf("Took over hosting the bridge from an older anybrowser server")
			b.whenSettled(host.socket)
			b.mu.Lock()
			b.closeLinks(host)
			b.mu.Unlock()
			host.close(handoverCloseCode, "Took over the bridge")
			return
		}
		if !isPortTaken(err) || !b.pause(100*time.Millisecond) {
			return
		}
	}
}

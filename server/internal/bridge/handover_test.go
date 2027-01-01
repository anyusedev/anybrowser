package bridge

import (
	"testing"
	"time"

	"github.com/anyusedev/anybrowser/server/internal/wire"
)

func versioned(version string) func(*Options) {
	return func(options *Options) { options.Version = version }
}

func agentOn(version string) []wire.AgentInfo {
	agent := session("session-"+version, "agent "+version)
	agent.ServerVersion = version
	return []wire.AgentInfo{agent}
}

func reconnectWhenClosed(t *testing.T, extension *fakeExtension, port int) <-chan int {
	codes := make(chan int, 1)
	go func() {
		code := <-extension.closed
		codes <- int(code)
		for range 200 {
			if _, err := dialExtension(t, port, extension.hello, extension.handle); err == nil {
				return
			}
			time.Sleep(20 * time.Millisecond)
		}
	}()
	return codes
}

func TestTakesOverWhenTheHostExits(t *testing.T) {
	host := startBridge(t, nil)
	other := joinBridge(t, host, nil)
	waitForRole(t, other, RoleRelay, StateListening)
	host.Stop()
	waitForRole(t, other, RoleHost, StateListening)
	connectExtension(t, other, chrome(), always("ok"))
	request(other, Call{Method: "tabs.list"}).gives(t, `"ok"`)
}

func TestHandsOverToANewerServer(t *testing.T) {
	host := startBridge(t, versioned("0.3.0"))
	host.SetAgents(agentOn("0.3.0"))
	extension := connectExtension(t, host, chrome(), always("ok"))
	closed := reconnectWhenClosed(t, extension, host.Status().Port)
	sibling := joinBridge(t, host, versioned("0.3.0"))
	sibling.SetAgents(agentOn("0.3.0"))
	waitForRole(t, sibling, RoleRelay, StateConnected)

	newer := joinBridge(t, host, versioned("0.4.0"))
	newer.SetAgents(agentOn("0.4.0"))
	if code := <-closed; code != handoverCloseCode {
		t.Errorf("closed with %d", code)
	}
	waitForRole(t, newer, RoleHost, StateConnected)
	for _, b := range []*Bridge{host, sibling} {
		waitForRole(t, b, RoleRelay, StateConnected)
	}
	for _, b := range []*Bridge{newer, host, sibling} {
		request(b, Call{Method: "tabs.list"}).gives(t, `"ok"`)
	}
}

func TestFinishesARequestBeforeHandingOver(t *testing.T) {
	host := startBridge(t, versioned("0.3.0"))
	extension := connectExtension(t, host, chrome(), nil)
	call := requestLater(host, Call{Method: "tabs.list"})
	asked := extension.firstRequest()
	newer := joinBridge(t, host, versioned("0.4.0"))
	newer.SetAgents(agentOn("0.4.0"))
	waitForRole(t, newer, RoleHost, StateListening)
	select {
	case code := <-extension.closed:
		t.Fatalf("closed with %d before the answer", code)
	case <-time.After(100 * time.Millisecond):
	}
	extension.answer(asked.ID, "slow")
	(<-call).gives(t, `"slow"`)
	extension.waitUntilClosed()
}

func TestHoldsCallsUntilTheBrowserFollowsAHandover(t *testing.T) {
	host := startBridge(t, versioned("0.3.0"))
	extension := connectExtension(t, host, chrome(), always("ok"))
	newer := joinBridge(t, host, func(options *Options) {
		options.Version = "0.4.0"
		options.Timing.HostChangeGrace = patience
	})
	waitForRole(t, newer, RoleRelay, StateConnected)
	newer.SetAgents(agentOn("0.4.0"))
	waitForRole(t, newer, RoleHost, StateListening)
	call := requestLater(newer, Call{Method: "tabs.list"})
	reconnectWhenClosed(t, extension, newer.Status().Port)
	(<-call).gives(t, `"ok"`)
}

func TestKeepsHostingUnlessTheOtherIsNewer(t *testing.T) {
	for _, test := range []struct{ name, own, other string }{
		{"same version", "0.3.0", "0.3.0"},
		{"older version", "0.3.0", "0.2.9"},
		{"own version unknown", "", "9.0.0"},
	} {
		t.Run(test.name, func(t *testing.T) {
			host := startBridge(t, versioned(test.own))
			connectExtension(t, host, chrome(), always("ok"))
			other := joinBridge(t, host, versioned(test.other))
			other.SetAgents(agentOn(test.other))
			waitForAgents(t, host.Agents, "agent "+test.other)
			time.Sleep(50 * time.Millisecond)
			waitForRole(t, host, RoleHost, StateConnected)
			waitForRole(t, other, RoleRelay, StateConnected)
		})
	}
}

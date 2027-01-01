package bridge

import (
	"testing"
	"time"

	"github.com/coder/websocket"
)

func reloadGrace(options *Options) { options.Timing.ReloadGrace = patience }

func TestHoldsCallsWhileTheExtensionReloads(t *testing.T) {
	host := startBridge(t, reloadGrace)
	other := joinBridge(t, host, nil)
	extension := connectExtension(t, host, named("aaaa1111", "", ""), always("old"))
	waitForInstances(t, other, "aaaa1111")
	extension.reload()
	waitForInstances(t, host)
	waitForInstances(t, other)
	calls := []<-chan answer{requestLater(host, Call{Method: "tabs.list"}), requestLater(other, Call{Method: "tabs.list"})}
	time.Sleep(50 * time.Millisecond)
	connectExtension(t, host, named("aaaa1111", "", ""), always("updated"))
	for _, call := range calls {
		(<-call).gives(t, `"updated"`)
	}
	if err := host.Ready(t.Context(), "chrome"); err != nil {
		t.Error(err)
	}
}

func TestWaitsOnlyBrieflyAfterADisconnect(t *testing.T) {
	b := startBridge(t, func(options *Options) {
		options.Timing.ReconnectGrace = 200 * time.Millisecond
		options.Timing.ReloadGrace = time.Minute
	})
	extension := connectExtension(t, b, named("aaaa1111", "", ""), always("ok"))
	_ = extension.conn.Close(websocket.StatusNormalClosure, "")
	waitForInstances(t, b)
	started := time.Now()
	request(b, Call{Method: "tabs.list"}).failsWith(t, "not connected")
	if waited := time.Since(started); waited < 100*time.Millisecond || waited > 2*time.Second {
		t.Errorf("waited %s", waited)
	}
}

func TestRepeatsOnlyCallsThatChangeNothing(t *testing.T) {
	b := startBridge(t, reloadGrace)
	extension := connectExtension(t, b, named("aaaa1111", "", ""), nil)
	reading := requestLater(b, Call{Method: "tabs.list"})
	closing := requestLater(b, Call{Method: "tabs.close"})
	eventually(t, "both calls arrive", func() bool { return len(extension.ofType("request")) == 2 })
	extension.reload()
	(<-closing).failsWith(t, "The browser extension in chrome reloaded to install an update. It was running chrome_tabs_close, which may or may not have taken effect; check before trying again.")
	connectExtension(t, b, named("aaaa1111", "", ""), always("answered after the update"))
	(<-reading).gives(t, `"answered after the update"`)
}

func TestGivesUpAfterThreeLostConnections(t *testing.T) {
	b := startBridge(t, reloadGrace)
	extension := connectExtension(t, b, named("aaaa1111", "", ""), nil)
	call := requestLater(b, Call{Method: "tabs.list"})
	for attempt := 1; ; attempt++ {
		extension.firstRequest()
		extension.reload()
		if attempt == maxAttempts {
			break
		}
		extension = connectExtension(t, b, named("aaaa1111", "", ""), nil)
	}
	(<-call).failsWith(t, "reloaded to install an update.")
}

func TestRepeatsACallWhenTheHostExits(t *testing.T) {
	host := startBridge(t, nil)
	extension := connectExtension(t, host, named("aaaa1111", "", ""), nil)
	other := joinBridge(t, host, func(options *Options) { options.Timing.HostChangeGrace = patience })
	waitForInstances(t, other, "aaaa1111")
	call := requestLater(other, Call{Method: "tabs.list"})
	extension.firstRequest()
	host.Stop()
	waitForRole(t, other, RoleHost, StateListening)
	connectExtension(t, other, named("aaaa1111", "", ""), always("answered by the new host"))
	(<-call).gives(t, `"answered by the new host"`)
}

func TestWaitsForBrowsersAfterStartingInPlaceOfAnotherServer(t *testing.T) {
	waiting := startBridge(t, func(options *Options) { options.Timing.StartupGrace = patience })
	call := requestLater(waiting, Call{Method: "tabs.list"})
	time.Sleep(50 * time.Millisecond)
	connectExtension(t, waiting, chrome(), always("connected after the restart"))
	(<-call).gives(t, `"connected after the restart"`)

	impatient := startBridge(t, func(options *Options) { options.Timing.StartupGrace = 50 * time.Millisecond })
	started := time.Now()
	request(impatient, Call{Method: "tabs.list"}).failsWith(t, "not connected")
	if waited := time.Since(started); waited > time.Second {
		t.Errorf("waited %s", waited)
	}
}

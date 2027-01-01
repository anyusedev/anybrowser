package bridge

import (
	"slices"
	"testing"

	"github.com/anyusedev/anybrowser/server/internal/wire"
)

func TestTellsTheExtensionWhichAgentsShareTheBridge(t *testing.T) {
	host := startBridge(t, nil)
	host.SetAgents([]wire.AgentInfo{{ServerVersion: "9.9.9"}})
	extension := connectExtension(t, host, chrome(), always(nil))
	waitForAgents(t, extension.agents, "")
	host.SetAgents([]wire.AgentInfo{agentNamed("host-agent")})
	waitForAgents(t, extension.agents, "host-agent")

	other := joinBridge(t, host, nil)
	other.SetAgents([]wire.AgentInfo{agentNamed("relay-agent")})
	waitForAgents(t, extension.agents, "host-agent", "relay-agent")
	other.SetAgents([]wire.AgentInfo{agentNamed("renamed-agent")})
	waitForAgents(t, extension.agents, "host-agent", "renamed-agent")
	other.Stop()
	waitForAgents(t, extension.agents, "host-agent")
}

func TestAnnouncesEverySessionToTheHost(t *testing.T) {
	host := startBridge(t, nil)
	extension := connectExtension(t, host, chrome(), always(nil))
	shared := joinBridge(t, host, nil)
	one, two, three := session("1", "one"), session("2", "two"), session("3", "three")
	shared.SetAgents([]wire.AgentInfo{one, two, three})
	waitForAgents(t, extension.agents, "one", "three", "two")
	request(shared, Call{Method: "tabs.list", Agent: &two}).gives(t, "null")
	shared.SetAgents([]wire.AgentInfo{two, session("3", "renamed")})
	waitForAgents(t, extension.agents, "renamed", "two")
	eventually(t, "the second session keeps its activity", func() bool {
		return slices.ContainsFunc(extension.agents(), func(agent wire.AgentSession) bool {
			return agent.SessionID == "2" && agent.Activity != nil && agent.Activity.Calls == 1
		})
	})
	shared.SetAgents(nil)
	waitForAgents(t, extension.agents)
	waitForRole(t, shared, RoleRelay, StateConnected)
	request(shared, Call{Method: "tabs.list"}).gives(t, "null")
}

func TestReportsWhatASessionDid(t *testing.T) {
	b := startBridge(t, nil)
	agent := session("host-session", "claude-code")
	b.SetAgents([]wire.AgentInfo{agent})
	extension := connectExtension(t, b, named("aaaa1111", "Chrome", "Work"), always([]any{}))
	connectExtension(t, b, named("bbbb2222", "Edge", ""), always([]any{}))
	request(b, Call{Method: "tabs.list", Agent: &agent, Instance: "bbbb2222"}).gives(t, "[]")
	request(b, Call{Method: "page.snapshot", Agent: &agent, Instance: "aaaa1111"}).gives(t, "[]")
	request(b, Call{Method: "instance.setName", Agent: &agent, Instance: "aaaa1111"}).gives(t, "[]")
	eventually(t, "three calls are reported", func() bool {
		agents := extension.agents()
		return len(agents) == 1 && agents[0].Activity != nil && agents[0].Activity.Calls == 3
	})
	activity := extension.agents()[0].Activity
	used := []wire.AgentInstanceUse{{Browser: "chrome", InstanceID: "aaaa1111", Label: "Chrome", Name: "Work"}, {Browser: "chrome", InstanceID: "bbbb2222", Label: "Edge"}}
	if activity.LastTool != "browser_name_instance" || activity.LastUsedAt == 0 || !slices.Equal(activity.Instances, used) {
		t.Errorf("got %+v", activity)
	}
}

func TestNamesTheLastTool(t *testing.T) {
	host := startBridge(t, nil)
	connectExtension(t, host, chrome(), always(nil))
	other := joinBridge(t, host, nil)
	waitForRole(t, other, RoleRelay, StateConnected)
	agent := session("relay-session", "claude-code")
	other.SetAgents([]wire.AgentInfo{agent})
	waitForAgents(t, host.Agents, "claude-code")
	for i, step := range []struct {
		method, tool string
		calls        int
	}{
		{"custom.method", "custom.method", 1},
		{"tabs.list", "chrome_tabs_list", 2},
		{"chat.receive", "browser_chat_receive", 3},
		{"chat.peek", "browser_chat_receive", 3},
	} {
		request(other, Call{Method: step.method, Agent: &agent}).gives(t, "null")
		if activity := host.Agents()[0].Activity; activity.LastTool != step.tool || activity.Calls != step.calls {
			t.Errorf("step %d: got %+v", i, activity)
		}
	}
	anonymous := agentNamed("anonymous")
	request(host, Call{Method: "tabs.list", Agent: &anonymous}).gives(t, "null")
	host.mu.Lock()
	defer host.mu.Unlock()
	if len(host.activity) != 1 {
		t.Errorf("got %+v", host.activity)
	}
}

func TestShowsOneEntryPerSessionWhileAWorkerIsReplaced(t *testing.T) {
	host := startBridge(t, nil)
	extension := connectExtension(t, host, chrome(), always(nil))
	before, after := session("shared", "old"), session("shared", "new")
	oldWorker := joinBridge(t, host, nil)
	waitForRole(t, oldWorker, RoleRelay, StateConnected)
	oldWorker.SetAgents([]wire.AgentInfo{before})
	waitForAgents(t, extension.agents, "old")
	request(oldWorker, Call{Method: "tabs.list", Agent: &before}).gives(t, "null")
	newWorker := joinBridge(t, host, nil)
	newWorker.SetAgents([]wire.AgentInfo{after})
	waitForAgents(t, extension.agents, "new")
	oldWorker.Stop()
	eventually(t, "the old worker is gone", func() bool {
		host.mu.Lock()
		defer host.mu.Unlock()
		return len(host.relays) == 1
	})
	if agents := host.Agents(); len(agents) != 1 || agents[0].Activity == nil || agents[0].Activity.Calls != 1 {
		t.Errorf("got %+v", agents)
	}
	newWorker.Stop()
	waitForAgents(t, host.Agents)
	comeback := joinBridge(t, host, nil)
	comeback.SetAgents([]wire.AgentInfo{after})
	waitForAgents(t, host.Agents, "new")
	if activity := host.Agents()[0].Activity; activity != nil {
		t.Errorf("remembered %+v", activity)
	}
}

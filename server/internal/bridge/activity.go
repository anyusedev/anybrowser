package bridge

import (
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/anyusedev/anybrowser/server/internal/schema"
	"github.com/anyusedev/anybrowser/server/internal/wire"
)

const (
	chatReceiveMethod    = "chat.receive"
	chatPeekMethod       = "chat.peek"
	activityInterval     = 250 * time.Millisecond
	maxInstancesPerAgent = 8
)

type toolInfo struct {
	suffix   string
	readOnly bool
}

var toolsByMethod = sync.OnceValue(func() map[string]toolInfo {
	tools := make(map[string]toolInfo)
	for _, tool := range schema.Load().Tools {
		tools[tool.Method] = toolInfo{strings.TrimPrefix(tool.Name, tool.Browser), tool.Annotations.ReadOnlyHint}
	}
	return tools
})

func hasTool(method string) bool {
	_, ok := toolsByMethod()[method]
	return ok
}

func isRepeatable(method string) bool {
	return method == chatReceiveMethod || method == chatPeekMethod || toolsByMethod()[method].readOnly
}

func isBrowser(name string) bool {
	return slices.ContainsFunc(schema.Load().Browsers, func(browser schema.Browser) bool { return browser.ID == name })
}

func toolLabel(browser, method string) string {
	if name, ok := schema.Load().SharedTools[method]; ok {
		return name
	}
	if tool, ok := toolsByMethod()[method]; ok && isBrowser(browser) {
		return browser + tool.suffix
	}
	return method
}

func (b *Bridge) Agents() []wire.AgentSession {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.sessions()
}

func (b *Bridge) SetAgents(agents []wire.AgentInfo) {
	b.mu.Lock()
	defer b.mu.Unlock()
	previous := b.own
	b.own = slices.Clone(agents)
	for _, agent := range previous {
		b.forgetIfGone(agent.SessionID)
	}
	switch b.role {
	case RoleHost:
		b.broadcastAgents()
	case RoleRelay:
		b.announceAgents(b.upstream)
	}
}

func (b *Bridge) allAgents() []wire.AgentInfo {
	all := slices.Clone(b.own)
	for _, relay := range b.relays {
		if relay.agent != nil {
			all = append(all, *relay.agent)
		}
	}
	return all
}

func (b *Bridge) sessions() []wire.AgentSession {
	all := b.allAgents()
	sessions := make([]wire.AgentSession, 0, len(all))
	for i, agent := range all {
		session := wire.AgentSession{AgentInfo: agent}
		if agent.SessionID != "" {
			if slices.ContainsFunc(all[i+1:], func(later wire.AgentInfo) bool { return later.SessionID == agent.SessionID }) {
				continue
			}
			if activity, ok := b.activity[agent.SessionID]; ok {
				session.Activity = &activity
			}
		}
		sessions = append(sessions, session)
	}
	return sessions
}

func (b *Bridge) forgetIfGone(sessionID string) {
	if !slices.ContainsFunc(b.allAgents(), func(agent wire.AgentInfo) bool { return agent.SessionID == sessionID }) {
		delete(b.activity, sessionID)
	}
}

func (b *Bridge) recordActivity(call Call, hello wire.Hello) {
	if call.Agent == nil || call.Agent.SessionID == "" || call.Method == chatPeekMethod {
		return
	}
	previous := b.activity[call.Agent.SessionID]
	used := []wire.AgentInstanceUse{{Browser: call.Browser, InstanceID: hello.InstanceID, Label: hello.Label, Name: hello.Name}}
	for _, other := range previous.Instances {
		if (other.Browser != call.Browser || other.InstanceID != hello.InstanceID) && len(used) < maxInstancesPerAgent {
			used = append(used, other)
		}
	}
	b.activity[call.Agent.SessionID] = wire.AgentActivity{
		LastUsedAt: float64(time.Now().UnixMilli()),
		LastTool:   toolLabel(call.Browser, call.Method),
		Calls:      previous.Calls + 1,
		Instances:  used,
	}
	b.scheduleBroadcast()
}

func (b *Bridge) scheduleBroadcast() {
	if b.broadcast != nil {
		return
	}
	b.broadcast = time.AfterFunc(activityInterval, func() {
		b.mu.Lock()
		defer b.mu.Unlock()
		b.broadcast = nil
		if b.role == RoleHost {
			b.broadcastAgents()
		}
	})
}

func (b *Bridge) broadcastAgents() {
	message := wire.Agents{Agents: b.sessions()}
	for _, extension := range b.extensions {
		if extension.hello != nil {
			b.tell(extension, message)
		}
	}
}

func (b *Bridge) tell(extension *extension, message wire.ServerMessage) {
	frame, err := extension.codec.Encode(message)
	if err != nil {
		b.logf("Could not tell the extension: %v", err)
		return
	}
	extension.send(frame)
}

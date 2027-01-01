package wire

import "encoding/json"

type ServerMessage interface{ serverMessage() }

type ExtensionMessage interface{ extensionMessage() }

type Pong struct{}

type Agents struct {
	Agents []AgentSession `json:"agents"`
}

type Request struct {
	ID     string          `json:"id"`
	Method string          `json:"method"`
	Params json.RawMessage `json:"params,omitempty"`
	Agent  *AgentInfo      `json:"agent,omitempty"`
}

type Hello struct {
	ProtocolVersion  int      `json:"protocolVersion"`
	ExtensionVersion string   `json:"extensionVersion"`
	UserAgent        string   `json:"userAgent"`
	Browser          string   `json:"browser"`
	InstanceID       string   `json:"instanceId,omitempty"`
	Label            string   `json:"label,omitempty"`
	Name             string   `json:"name,omitempty"`
	Services         []string `json:"services,omitzero"`
}

type Response struct {
	ID     string
	Result json.RawMessage
	Error  *string
}

type Ping struct{}

type Reloading struct{}

type AgentClient struct {
	Name    string `json:"name"`
	Version string `json:"version"`
}

type AgentProject struct {
	Name string `json:"name"`
	Path string `json:"path"`
}

type AgentInfo struct {
	ServerVersion string        `json:"serverVersion"`
	Client        *AgentClient  `json:"client"`
	SessionID     string        `json:"sessionId,omitempty"`
	StartedAt     float64       `json:"startedAt,omitempty"`
	Project       *AgentProject `json:"project,omitempty"`
}

type AgentInstanceUse struct {
	Browser    string `json:"browser"`
	InstanceID string `json:"instanceId,omitempty"`
	Label      string `json:"label,omitempty"`
	Name       string `json:"name,omitempty"`
}

type AgentActivity struct {
	LastUsedAt float64            `json:"lastUsedAt"`
	LastTool   string             `json:"lastTool"`
	Calls      int                `json:"calls"`
	Instances  []AgentInstanceUse `json:"instances"`
}

type AgentSession struct {
	AgentInfo
	Activity *AgentActivity `json:"activity,omitempty"`
}

func (Pong) serverMessage()    {}
func (Agents) serverMessage()  {}
func (Request) serverMessage() {}

func (Hello) extensionMessage()     {}
func (Response) extensionMessage()  {}
func (Ping) extensionMessage()      {}
func (Reloading) extensionMessage() {}

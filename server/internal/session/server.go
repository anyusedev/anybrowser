package session

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/anyusedev/anybrowser/server/internal/bridge"
	"github.com/anyusedev/anybrowser/server/internal/instances"
	"github.com/anyusedev/anybrowser/server/internal/schema"
	"github.com/anyusedev/anybrowser/server/internal/wire"
)

const (
	statusTool       = "browser_status"
	identifyTool     = "browser_identify_instances"
	nameTool         = "browser_name_instance"
	chatSendTool     = "browser_chat_send"
	chatReceiveTool  = "browser_chat_receive"
	askTool          = "browser_ask_user"
	progressInterval = 15 * time.Second
)

var protocolVersions = []string{"2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"}

type Bridge interface {
	Status() bridge.Status
	Ready(ctx context.Context, browser string) error
	Request(ctx context.Context, call bridge.Call) (json.RawMessage, error)
	SetAgents(agents []wire.AgentInfo)
}

type Options struct {
	Bridge           Bridge
	Version          string
	Home             string
	ProgressInterval time.Duration
}

type Identity struct {
	SessionID string
	StartedAt time.Time
	Project   *wire.AgentProject
}

type Server struct {
	options Options
	mcp     *mcp.Server

	mu       sync.Mutex
	sessions []*session
}

type session struct {
	server     *Server
	connection *mcp.ServerSession
	identity   Identity
	client     *wire.AgentClient
	selector   *instances.Selector
	chat       *chat
	turns      *turns
	toldAbout  sync.Map
}

type toolCall struct {
	*session
	request   *mcp.CallToolRequest
	arguments map[string]any
}

type toolHandler func(ctx context.Context, call toolCall) (*mcp.CallToolResult, error)

func NewServer(options Options) *Server {
	if options.ProgressInterval == 0 {
		options.ProgressInterval = progressInterval
	}
	s := &Server{options: options}
	surface := schema.LoadSurface()
	s.mcp = mcp.NewServer(&mcp.Implementation{Name: schema.Load().ServerName, Version: options.Version}, &mcp.ServerOptions{
		Instructions:              surface.Instructions,
		Capabilities:              &mcp.ServerCapabilities{},
		SupportedProtocolVersions: protocolVersions,
		InitializedHandler:        s.initialized,
		RootsListChangedHandler: func(_ context.Context, request *mcp.RootsListChangedRequest) {
			go s.refreshProject(request.Session)
		},
	})
	shared := map[string]toolHandler{
		statusTool:      reportStatus,
		identifyTool:    identifyInstances,
		nameTool:        nameInstance,
		chatSendTool:    sendChat,
		chatReceiveTool: receiveChat,
		askTool:         askUser,
	}
	offered := make(map[string]bool)
	for _, tool := range surface.Tools {
		offered[tool.Name] = true
		s.addTool(tool, shared[tool.Name])
	}
	for _, tool := range schema.Load().Tools {
		offered[tool.Name] = true
		s.addTool(tool, useBrowser(tool))
	}
	offerLiveView(s, offered)
	s.mcp.AddReceivingMiddleware(s.keepOrder, hideLiveView, explainUnknownTools(offered))
	for _, prompt := range surface.Prompts {
		s.addPrompt(prompt, surface.ArgumentPlaceholder)
	}
	return s
}

func (s *Server) keepOrder(next mcp.MethodHandler) mcp.MethodHandler {
	return func(ctx context.Context, method string, request mcp.Request) (mcp.Result, error) {
		if call, ok := request.(*mcp.CallToolRequest); ok {
			if caller := s.sessionOf(call.Session); caller != nil {
				pass := caller.turns.claim()
				defer pass()
				ctx = bridge.WithTurn(ctx, pass)
			}
		}
		return next(ctx, method, request)
	}
}

func explainUnknownTools(offered map[string]bool) mcp.Middleware {
	return func(next mcp.MethodHandler) mcp.MethodHandler {
		return func(ctx context.Context, method string, request mcp.Request) (mcp.Result, error) {
			if call, ok := request.(*mcp.CallToolRequest); ok && !offered[call.Params.Name] {
				return failure(fmt.Errorf("Tool %s not found", call.Params.Name)), nil
			}
			return next(ctx, method, request)
		}
	}
}

func (s *Server) addTool(tool schema.Tool, handle toolHandler) {
	accepted := parseArguments(tool.InputSchema)
	s.mcp.AddTool(&mcp.Tool{
		Meta:        tool.Meta,
		Name:        tool.Name,
		Title:       tool.Title,
		Description: tool.Description,
		InputSchema: tool.InputSchema,
		Annotations: &mcp.ToolAnnotations{
			Title:           tool.Annotations.Title,
			ReadOnlyHint:    tool.Annotations.ReadOnlyHint,
			DestructiveHint: tool.Annotations.DestructiveHint,
			OpenWorldHint:   tool.Annotations.OpenWorldHint,
			IdempotentHint:  tool.Annotations.IdempotentHint,
		},
	}, func(ctx context.Context, request *mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		schema, err := accepted()
		if err != nil {
			return nil, err
		}
		arguments, err := schema.read(request.Params.Arguments)
		if err != nil {
			return failure(fmt.Errorf("Input validation error: Invalid arguments for tool %s: %w", tool.Name, err)), nil
		}
		result, err := handle(ctx, toolCall{s.sessionOf(request.Session), request, arguments})
		if err != nil {
			return failure(err), nil
		}
		return result, nil
	})
}

func (s *Server) addPrompt(prompt schema.Prompt, placeholder string) {
	s.mcp.AddPrompt(&mcp.Prompt{
		Name:        prompt.Name,
		Title:       prompt.Title,
		Description: prompt.Description,
		Arguments:   []*mcp.PromptArgument{{Name: prompt.Argument.Name, Description: prompt.Argument.Description}},
	}, func(_ context.Context, request *mcp.GetPromptRequest) (*mcp.GetPromptResult, error) {
		text := prompt.Text
		if argument := request.Params.Arguments[prompt.Argument.Name]; argument != "" {
			text = strings.ReplaceAll(prompt.TextWithArgument, placeholder, argument)
		}
		return &mcp.GetPromptResult{Messages: []*mcp.PromptMessage{{Role: "user", Content: textContent(text)}}}, nil
	})
}

func (s *Server) Serve(ctx context.Context, stream io.ReadWriteCloser, identity Identity) error {
	joined, err := s.join(ctx, inTurns(stream), identity)
	if err != nil {
		return err
	}
	defer s.leave(joined)
	defer context.AfterFunc(ctx, func() { _ = joined.connection.Close() })()
	return joined.connection.Wait()
}

func (s *Server) join(ctx context.Context, stream *turns, identity Identity) (*session, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	connection, err := s.mcp.Connect(ctx, &mcp.IOTransport{Reader: stream, Writer: stream}, nil)
	if err != nil {
		return nil, err
	}
	joined := &session{server: s, connection: connection, identity: identity, turns: stream, selector: instances.NewSelector(s.connected)}
	joined.chat = newChat(joined)
	s.sessions = append(s.sessions, joined)
	s.announce()
	return joined, nil
}

func (s *Server) leave(gone *session) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.sessions = slices.DeleteFunc(s.sessions, func(other *session) bool { return other == gone })
	s.announce()
}

func (s *Server) find(connection *mcp.ServerSession) *session {
	for _, session := range s.sessions {
		if session.connection == connection {
			return session
		}
	}
	return nil
}

func (s *Server) sessionOf(connection *mcp.ServerSession) *session {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.find(connection)
}

func (s *Server) connected() []wire.Hello {
	return s.options.Bridge.Status().Browsers
}

func (s *Server) announce() {
	agents := make([]wire.AgentInfo, len(s.sessions))
	for i, session := range s.sessions {
		agents[i] = session.agent()
	}
	s.options.Bridge.SetAgents(agents)
}

func (s *session) agent() wire.AgentInfo {
	return wire.AgentInfo{
		ServerVersion: s.server.options.Version,
		Client:        s.client,
		SessionID:     s.identity.SessionID,
		StartedAt:     float64(s.identity.StartedAt.UnixMilli()),
		Project:       s.identity.Project,
	}
}

func (s *Server) initialized(_ context.Context, request *mcp.InitializedRequest) {
	s.mu.Lock()
	if joined := s.find(request.Session); joined != nil {
		if client := request.Session.InitializeParams().ClientInfo; client != nil {
			joined.client = &wire.AgentClient{Name: client.Name, Version: client.Version}
		}
		s.announce()
	}
	s.mu.Unlock()
	go s.refreshProject(request.Session)
}

func (s *session) request(ctx context.Context, browser, instance, method string, params any) (json.RawMessage, error) {
	source, err := json.Marshal(params)
	if err != nil {
		return nil, err
	}
	s.server.mu.Lock()
	agent := s.agent()
	s.server.mu.Unlock()
	return s.server.options.Bridge.Request(ctx, bridge.Call{Browser: browser, Instance: instance, Method: method, Params: source, Agent: &agent})
}

func (c toolCall) report(ctx context.Context, progress int, message string) {
	token := c.request.Params.GetProgressToken()
	if token == nil {
		return
	}
	_ = c.connection.NotifyProgress(ctx, &mcp.ProgressNotificationParams{ProgressToken: token, Progress: float64(progress), Message: message})
}

func (c toolCall) reportWhileRunning(ctx context.Context) func() {
	running, stop := context.WithCancel(ctx)
	go func() {
		ticker := time.NewTicker(c.server.options.ProgressInterval)
		defer ticker.Stop()
		for progress := 1; ; progress++ {
			select {
			case <-ticker.C:
				c.report(running, progress, "")
			case <-running.Done():
				return
			}
		}
	}()
	return stop
}

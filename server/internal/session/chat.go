package session

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/anyusedev/anybrowser/server/internal/availability"
	"github.com/anyusedev/anybrowser/server/internal/instances"
	"github.com/anyusedev/anybrowser/server/internal/wire"
)

const (
	chatSendMethod    = "chat.send"
	chatReceiveMethod = "chat.receive"
	chatPeekMethod    = "chat.peek"
	maxReceiveWait    = 20 * time.Second
	peekTimeout       = 2 * time.Second
	timestampFormat   = "2006-01-02T15:04:05.000Z"

	nextAfterMessages = "Treat these as the user's next messages to you. Do what they ask, then reply with " + chatSendTool + ", which waits for their next message."
	nextAfterNothing  = "No reply yet. Call " + chatReceiveTool + " to keep waiting, or carry on if you have other work to do."
	nextAfterEnded    = "The user ended the browser chat. Stop calling " + chatSendTool + " and " + chatReceiveTool + ", and finish your turn in your own window."
	nextAfterSend     = "Call " + chatReceiveTool + " when you are ready for the user's reply."
	endedNote         = "The user ended the browser chat. Finish this task and report back in your own window, not with " + chatSendTool + "."
)

var chatBrowsers = []string{"chrome", "firefox"}

type agentSession struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type chatButton struct {
	Label   string `json:"label"`
	Primary *bool  `json:"primary,omitempty"`
}

type chatArguments struct {
	Text             string       `json:"text"`
	Buttons          []chatButton `json:"buttons"`
	WaitForReply     bool         `json:"waitForReply"`
	AgentSessionID   string       `json:"agentSessionId"`
	AgentSessionName string       `json:"agentSessionName"`
	TimeoutSeconds   float64      `json:"timeoutSeconds"`
	Browser          string       `json:"browser"`
	Instance         string       `json:"instance"`
}

func (a chatArguments) agent() agentSession {
	return agentSession{a.AgentSessionID, a.AgentSessionName}
}

func (a chatArguments) target() chatTarget { return chatTarget{a.Browser, a.Instance} }

func (a chatArguments) checkButtons() error {
	labels := make(map[string]bool)
	for i := range a.Buttons {
		label := strings.TrimSpace(a.Buttons[i].Label)
		if label == "" {
			return errors.New("Each button needs a label.")
		}
		if labels[label] {
			return errors.New("Each button needs its own label.")
		}
		labels[label] = true
		a.Buttons[i].Label = label
	}
	return nil
}

func seconds(count float64) time.Duration { return time.Duration(count * float64(time.Second)) }

type chatTab struct {
	Title string `json:"title"`
	URL   string `json:"url"`
}

type chatInbox struct {
	Messages []struct {
		Seq             int      `json:"seq"`
		Text            string   `json:"text"`
		SentAt          float64  `json:"sentAt"`
		Tab             *chatTab `json:"tab"`
		ClickedButtonIn *string  `json:"clickedButtonIn"`
	} `json:"messages"`
	Ended        bool   `json:"ended"`
	Conversation string `json:"conversation"`
}

type chatCursor struct {
	After        *int         `json:"after,omitempty"`
	Conversation string       `json:"conversation,omitempty"`
	AgentSession agentSession `json:"agentSession"`
}

type chatTarget struct{ browser, instance string }

type chatState struct {
	agent        agentSession
	target       *chatTarget
	seen         *int
	conversation string
}

type chat struct {
	session *session

	mu     sync.Mutex
	states map[string]*chatState
	latest *chatState
}

func newChat(session *session) *chat {
	return &chat{session: session, states: make(map[string]*chatState)}
}

func (s *chatState) cursor() chatCursor {
	return chatCursor{After: s.seen, Conversation: s.conversation, AgentSession: s.agent}
}

func (s *chatState) follow(conversation string) {
	if conversation != "" && conversation != s.conversation {
		s.conversation = conversation
		s.seen = nil
	}
}

func (s *chatState) acknowledge(inbox chatInbox) {
	if count := len(inbox.Messages); count > 0 {
		last := inbox.Messages[count-1].Seq
		if s.seen != nil {
			last = max(last, *s.seen)
		}
		s.seen = &last
	}
}

func (c *chat) open(ctx context.Context, agent agentSession, wanted chatTarget) (*chatState, chatTarget, error) {
	state, browsers := c.enter(agent, wanted)
	for _, browser := range browsers {
		if err := c.session.server.options.Bridge.Ready(ctx, browser); err != nil {
			return nil, chatTarget{}, err
		}
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	target, err := c.resolve(state, wanted)
	return state, target, err
}

func (c *chat) enter(agent agentSession, wanted chatTarget) (*chatState, []string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	state, ok := c.states[agent.ID]
	if !ok {
		state = new(chatState)
		c.states[agent.ID] = state
	}
	state.agent = agent
	c.latest = state
	switch {
	case wanted.browser != "":
		return state, []string{wanted.browser}
	case wanted.instance == "" && state.target != nil:
		return state, []string{state.target.browser}
	}
	return state, chatBrowsers
}

func (c *chat) resolve(state *chatState, wanted chatTarget) (chatTarget, error) {
	current := state.target
	if current != nil && wanted.instance == "" && (wanted.browser == "" || wanted.browser == current.browser) {
		return *current, nil
	}
	browser := wanted.browser
	if browser == "" {
		chosen, err := c.chooseBrowser(wanted.instance)
		if err != nil {
			return chatTarget{}, err
		}
		browser = chosen
	}
	selected, err := c.session.selector.Select(browser, wanted.instance)
	if err != nil {
		return chatTarget{}, err
	}
	target := chatTarget{browser, selected.Instance}
	if current == nil && target.instance != "" || current != nil && target != *current {
		state.seen = nil
		state.conversation = ""
	}
	return target, nil
}

func (c *chat) chooseBrowser(instance string) (string, error) {
	connected := c.session.server.connected()
	supported := chatBrowsersAmong(connected)
	if len(supported) == 0 && len(connected) > 0 {
		return "", chatUnavailable(connected)
	}
	named, err := chatBrowsersNaming(connected, supported, instance)
	if err != nil {
		return "", err
	}
	able := chatBrowsersAmong(slices.DeleteFunc(slices.Clone(connected), lacksChat))
	candidates := chatBrowsers[:1]
	for _, browsers := range [][]string{named, able, supported} {
		if len(browsers) > 0 {
			candidates = browsers
			break
		}
	}
	if len(candidates) == 1 {
		return candidates[0], nil
	}
	if last := c.session.selector.LastBrowser(); slices.Contains(candidates, last) {
		return last, nil
	}
	return "", fmt.Errorf("%s can both show the browser chat. Call this tool again with browser set to the one the user means or is looking at. Later calls stay on the same one.", labelsOf(candidates))
}

func chatBrowsersNaming(connected []wire.Hello, browsers []string, instance string) ([]string, error) {
	if instance == "" {
		return nil, nil
	}
	var named []string
	for _, browser := range browsers {
		found, err := instances.Find(connected, browser, instance)
		if err != nil {
			return nil, err
		}
		if found != nil {
			named = append(named, browser)
		}
	}
	return named, nil
}

func lacksChat(hello wire.Hello) bool {
	return slices.Contains(availability.GapsOf(hello).Tools, chatSendTool)
}

func chatBrowsersAmong(connected []wire.Hello) []string {
	return slices.DeleteFunc(slices.Clone(chatBrowsers), func(browser string) bool {
		return !slices.ContainsFunc(connected, func(hello wire.Hello) bool { return hello.Browser == browser })
	})
}

func labelsOf(browsers []string) string {
	labels := make([]string, len(browsers))
	for i, browser := range browsers {
		labels[i] = instances.Label(wire.Hello{Browser: browser})
	}
	return instances.ListOf(labels)
}

func chatUnavailable(connected []wire.Hello) error {
	var others []string
	for _, hello := range connected {
		if !slices.Contains(others, hello.Browser) {
			others = append(others, hello.Browser)
		}
	}
	verb := "is"
	if len(others) > 1 {
		verb = "are"
	}
	return fmt.Errorf("The browser chat panel is only available in %s for now, and only %s %s connected. Continue in your own window.", labelsOf(chatBrowsers), labelsOf(others), verb)
}

func (c *chat) cursor(state *chatState) chatCursor {
	c.mu.Lock()
	defer c.mu.Unlock()
	return state.cursor()
}

func (c *chat) call(ctx context.Context, target chatTarget, method string, params, answer any) error {
	source, err := c.session.request(ctx, target.browser, target.instance, method, params)
	if err != nil {
		return err
	}
	if json.Unmarshal(source, answer) != nil {
		return errors.New("The browser sent an unreadable chat answer.")
	}
	return nil
}

func (c *chat) send(ctx context.Context, arguments chatArguments) error {
	state, target, err := c.open(ctx, arguments.agent(), arguments.target())
	if err != nil {
		return err
	}
	var sent struct {
		Conversation string `json:"conversation"`
	}
	params := struct {
		Text    string       `json:"text"`
		Buttons []chatButton `json:"buttons,omitempty"`
		chatCursor
	}{arguments.Text, arguments.Buttons, c.cursor(state)}
	if err := c.call(ctx, target, chatSendMethod, params, &sent); err != nil {
		return err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	state.follow(sent.Conversation)
	state.target = &target
	return nil
}

func (c *chat) receive(ctx context.Context, arguments chatArguments, wanted chatTarget, report func(round int)) (chatInbox, error) {
	state, target, err := c.open(ctx, arguments.agent(), wanted)
	if err != nil {
		return chatInbox{}, err
	}
	deadline := time.Now().Add(seconds(arguments.TimeoutSeconds))
	for round := 1; ; round++ {
		wait := max(0, min(maxReceiveWait, time.Until(deadline).Round(time.Millisecond)))
		params := struct {
			WaitMs int64 `json:"waitMs"`
			chatCursor
		}{wait.Milliseconds(), c.cursor(state)}
		var inbox chatInbox
		if err := c.call(ctx, target, chatReceiveMethod, params, &inbox); err != nil {
			return chatInbox{}, err
		}
		if c.accept(ctx, state, target, inbox, !time.Now().Before(deadline)) {
			return inbox, nil
		}
		report(round)
	}
}

func (c *chat) accept(ctx context.Context, state *chatState, target chatTarget, inbox chatInbox, expired bool) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	state.follow(inbox.Conversation)
	if ctx.Err() != nil {
		return true
	}
	if len(inbox.Messages) == 0 && !inbox.Ended && !expired {
		return false
	}
	state.acknowledge(inbox)
	state.target = &target
	if inbox.Ended {
		state.target = nil
	}
	return true
}

func (c *chat) current() (*chatState, chatTarget, chatCursor, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.latest == nil || c.latest.target == nil {
		return nil, chatTarget{}, chatCursor{}, false
	}
	return c.latest, *c.latest.target, c.latest.cursor(), true
}

func (c *chat) pendingNote(ctx context.Context) string {
	state, target, cursor, ok := c.current()
	if !ok {
		return ""
	}
	ctx, cancel := context.WithTimeout(ctx, peekTimeout)
	defer cancel()
	var peek struct {
		Unread       int    `json:"unread"`
		Ended        bool   `json:"ended"`
		Conversation string `json:"conversation"`
	}
	if c.call(ctx, target, chatPeekMethod, cursor, &peek) != nil {
		return ""
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	state.follow(peek.Conversation)
	switch {
	case peek.Ended:
		state.target = nil
		return endedNote
	case peek.Unread == 1:
		return fmt.Sprintf("The user sent a new message in the browser chat. Call %s to read it.", chatReceiveTool)
	case peek.Unread > 1:
		return fmt.Sprintf("The user sent %d new messages in the browser chat. Call %s to read them.", peek.Unread, chatReceiveTool)
	}
	return ""
}

type chatMessage struct {
	Text            string   `json:"text"`
	SentAt          string   `json:"sentAt"`
	ClickedButtonIn *string  `json:"clickedButtonIn,omitempty"`
	ViewingTab      *chatTab `json:"viewingTab,omitempty"`
}

type chatReply struct {
	Sent     bool          `json:"sent,omitempty"`
	Messages []chatMessage `json:"messages,omitzero"`
	Ended    bool          `json:"ended,omitempty"`
	Next     string        `json:"next"`
}

func replyOf(inbox chatInbox, sent bool) chatReply {
	reply := chatReply{Sent: sent, Messages: []chatMessage{}, Ended: inbox.Ended, Next: nextAfterNothing}
	for _, message := range inbox.Messages {
		at := time.UnixMilli(int64(message.SentAt)).UTC().Format(timestampFormat)
		reply.Messages = append(reply.Messages, chatMessage{message.Text, at, message.ClickedButtonIn, message.Tab})
	}
	switch {
	case inbox.Ended:
		reply.Next = nextAfterEnded
	case len(inbox.Messages) > 0:
		reply.Next = nextAfterMessages
	}
	return reply
}

func (c toolCall) reportWaitingForReply(ctx context.Context) func(int) {
	return func(round int) { c.report(ctx, round, "Waiting for the user to reply in the browser chat") }
}

func sendChat(ctx context.Context, call toolCall) (*mcp.CallToolResult, error) {
	arguments, err := decode[chatArguments](call.arguments)
	if err != nil {
		return nil, err
	}
	if err := arguments.checkButtons(); err != nil {
		return nil, err
	}
	if err := call.chat.send(ctx, arguments); err != nil {
		return nil, err
	}
	if !arguments.WaitForReply {
		return jsonResult(chatReply{Sent: true, Next: nextAfterSend})
	}
	inbox, err := call.chat.receive(ctx, arguments, chatTarget{}, call.reportWaitingForReply(ctx))
	if err != nil {
		return nil, err
	}
	return jsonResult(replyOf(inbox, true))
}

func receiveChat(ctx context.Context, call toolCall) (*mcp.CallToolResult, error) {
	arguments, err := decode[chatArguments](call.arguments)
	if err != nil {
		return nil, err
	}
	inbox, err := call.chat.receive(ctx, arguments, arguments.target(), call.reportWaitingForReply(ctx))
	if err != nil {
		return nil, err
	}
	return jsonResult(replyOf(inbox, false))
}

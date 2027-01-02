package session

import (
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/anyusedev/anybrowser/server/internal/bridge"
	"github.com/anyusedev/anybrowser/server/internal/wire"
)

const listTabs = "chrome_tabs_list"

func as(id, name string, more object) object {
	arguments := object{"agentSessionId": id, "agentSessionName": name}
	for key, value := range more {
		arguments[key] = value
	}
	return arguments
}

func me(more object) object { return as("agent-1", "Tidy tabs", more) }

func said(seq int, text string) object { return object{"seq": seq, "text": text, "sentAt": 0} }

func inbox(conversation string, messages ...object) object {
	answer := object{"messages": append([]object{}, messages...), "ended": false}
	if conversation != "" {
		answer["conversation"] = conversation
	}
	return answer
}

type panel struct {
	mu      sync.Mutex
	replies []object
	sent    object
	peek    object
	sends   []object
	gets    []object
	peeks   []object
	agents  []any
}

func (p *panel) answer(call bridge.Call, params object) (any, error) {
	p.mu.Lock()
	agent := params["agentSession"]
	delete(params, "agentSession")
	if agent != nil {
		p.agents = append(p.agents, agent)
	}
	switch call.Method {
	case chatSendMethod:
		defer p.mu.Unlock()
		p.sends = append(p.sends, params)
		if p.sent != nil {
			return p.sent, nil
		}
		return object{"seq": 1}, nil
	case chatPeekMethod:
		defer p.mu.Unlock()
		p.peeks = append(p.peeks, params)
		if p.peek != nil {
			return p.peek, nil
		}
		return object{"unread": 0, "ended": false}, nil
	case chatReceiveMethod:
		p.gets = append(p.gets, params)
		if len(p.replies) > 0 {
			defer p.mu.Unlock()
			reply := p.replies[0]
			p.replies = p.replies[1:]
			return reply, nil
		}
		p.mu.Unlock()
		time.Sleep(time.Duration(params["waitMs"].(float64)) * time.Millisecond)
		return inbox(""), nil
	}
	p.mu.Unlock()
	return []any{}, nil
}

func (p *panel) show(peek object) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.peek = peek
}

func connectChat(t *testing.T, replies ...object) (*agent, *panel) {
	t.Helper()
	panel := &panel{replies: replies}
	return connect(t, newBridge(panel.answer, chrome("aaaa1111", ""))), panel
}

func wantParams(t *testing.T, got []object, want string) {
	t.Helper()
	wantJSON(t, mustMarshal(t, got), want)
}

func TestPostsAMessageAndReturnsTheReply(t *testing.T) {
	reply := said(2, "Group my tabs")
	reply["tab"] = object{"title": "Inbox", "url": "https://mail.example/"}
	agent, panel := connectChat(t, inbox("", reply))
	answer := agent.succeed(chatSendTool, me(object{"text": "What next?"}))
	wantJSON(t, answer[0], `{"sent":true,"next":`+mustMarshal(t, nextAfterMessages)+`,"messages":[
		{"text":"Group my tabs","sentAt":"1970-01-01T00:00:00.000Z","viewingTab":{"title":"Inbox","url":"https://mail.example/"}}]}`)
	wantParams(t, panel.sends, `[{"text":"What next?"}]`)
	wantParams(t, panel.gets, `[{"waitMs":20000}]`)
	wantJSON(t, mustMarshal(t, panel.agents), `[{"id":"agent-1","name":"Tidy tabs"},{"id":"agent-1","name":"Tidy tabs"}]`)
}

func TestPassesButtonsOnAndSaysWhichOneWasClicked(t *testing.T) {
	click := said(2, "Not yet")
	click["clickedButtonIn"] = "Submit it?"
	agent, panel := connectChat(t, inbox("", click))
	answer := agent.succeed(chatSendTool, me(object{"text": "Submit it?", "buttons": []object{{"label": " Submit ", "primary": true}, {"label": "Not yet"}}}))
	wantJSON(t, answer[0], `{"sent":true,"next":`+mustMarshal(t, nextAfterMessages)+`,"messages":[
		{"text":"Not yet","sentAt":"1970-01-01T00:00:00.000Z","clickedButtonIn":"Submit it?"}]}`)
	wantParams(t, panel.sends, `[{"text":"Submit it?","buttons":[{"label":"Submit","primary":true},{"label":"Not yet"}]}]`)
}

func TestRefusesButtonsThatCannotBeToldApart(t *testing.T) {
	agent, panel := connectChat(t)
	for _, test := range []struct {
		labels []string
		want   string
	}{
		{[]string{"Yes", " Yes"}, "Each button needs its own label."},
		{[]string{"  "}, "Each button needs a label."},
	} {
		buttons := make([]object, len(test.labels))
		for i, label := range test.labels {
			buttons[i] = object{"label": label}
		}
		if got := agent.fail(chatSendTool, me(object{"text": "Submit it?", "buttons": buttons})); !strings.Contains(got, test.want) {
			t.Errorf("got %s, want %s", got, test.want)
		}
	}
	wantParams(t, panel.sends, `null`)
}

func TestKeepsWaitingInRoundsFromTheLastMessage(t *testing.T) {
	agent, panel := connectChat(t, inbox("", said(4, "first")), inbox(""), inbox("", said(6, "second")))
	agent.succeed(chatReceiveTool, me(nil))
	answer := parsed(t, agent.succeed(chatReceiveTool, me(nil))[0]).(object)
	wantJSON(t, mustMarshal(t, answer["messages"]), `[{"text":"second","sentAt":"1970-01-01T00:00:00.000Z"}]`)
	wantParams(t, panel.gets, `[{"waitMs":20000},{"waitMs":20000,"after":4},{"waitMs":20000,"after":4}]`)
}

func TestTellsTheBrowserWhatItReadWhenItPosts(t *testing.T) {
	agent, panel := connectChat(t, inbox("first", said(4, "first")))
	panel.sent = object{"seq": 5, "conversation": "second"}
	agent.succeed(chatReceiveTool, me(nil))
	agent.succeed(chatSendTool, me(object{"text": "On it", "waitForReply": false}))
	agent.succeed(chatReceiveTool, me(object{"timeoutSeconds": 0}))
	wantParams(t, panel.sends, `[{"text":"On it","after":4,"conversation":"first"}]`)
	wantParams(t, panel.gets[1:], `[{"waitMs":0,"conversation":"second"}]`)
}

func TestReadsAReplacedConversationFromTheStart(t *testing.T) {
	agent, panel := connectChat(t, inbox("first", said(12, "before")), inbox("second", said(2, "after")), inbox("second", said(4, "later")))
	for range 3 {
		agent.succeed(chatReceiveTool, me(nil))
	}
	wantParams(t, panel.gets, `[{"waitMs":20000},{"waitMs":20000,"after":12,"conversation":"first"},{"waitMs":20000,"after":2,"conversation":"second"}]`)
}

func TestForgetsItsPlaceWhenAPeekShowsAReplacedConversation(t *testing.T) {
	agent, panel := connectChat(t, inbox("first", said(12, "before")))
	agent.succeed(chatReceiveTool, me(nil))
	panel.show(object{"unread": 1, "ended": false, "conversation": "second"})
	parts := agent.succeed(listTabs, nil)
	if got := parts[len(parts)-1]; got != "The user sent a new message in the browser chat. Call browser_chat_receive to read it." {
		t.Errorf("got %s", got)
	}
	agent.succeed(chatReceiveTool, me(object{"timeoutSeconds": 0}))
	wantParams(t, panel.peeks, `[{"after":12,"conversation":"first"}]`)
	wantParams(t, panel.gets[1:], `[{"waitMs":0,"conversation":"second"}]`)
}

func TestKeepsAConversationForEachAgentInASession(t *testing.T) {
	agent, panel := connectChat(t, inbox("", said(4, "one")), inbox("", said(9, "two")))
	agent.succeed(chatReceiveTool, me(nil))
	agent.succeed(chatReceiveTool, as("agent-2", "Review PRs", nil))
	agent.succeed(chatReceiveTool, me(object{"timeoutSeconds": 0}))
	wantParams(t, panel.gets, `[{"waitMs":20000},{"waitMs":20000},{"waitMs":0,"after":4}]`)
}

func TestKeepsSessionsApart(t *testing.T) {
	panel := &panel{replies: []object{inbox("", said(4, "one"))}}
	fake := newBridge(panel.answer, chrome("aaaa1111", "Work"), chrome("bbbb2222", "Personal"))
	server := startServer(fake, 0)
	first := join(t, server, Identity{SessionID: "one"}, plainClient())
	second := join(t, server, Identity{SessionID: "two"}, plainClient())

	first.succeed(listTabs, object{"instance": "work"})
	second.succeed(listTabs, object{"instance": "personal"})
	first.succeed(listTabs, nil)
	fake.wantLast(t, "chrome", "aaaa1111", "tabs.list", `{}`)
	second.succeed(listTabs, nil)
	fake.wantLast(t, "chrome", "bbbb2222", "tabs.list", `{}`)
	calls := fake.requested()
	if one, two := calls[2].Agent.SessionID, calls[3].Agent.SessionID; one != "one" || two != "two" {
		t.Errorf("calls were made for %s and %s", one, two)
	}

	first.succeed(chatReceiveTool, me(nil))
	second.succeed(chatReceiveTool, me(object{"timeoutSeconds": 0}))
	wantParams(t, panel.gets, `[{"waitMs":20000},{"waitMs":0}]`)
}

func TestSaysWhenNoReplyArrivedInTime(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		agent, panel := connectChat(t)
		answer := agent.succeed(chatReceiveTool, me(nil))
		wantJSON(t, answer[0], `{"messages":[],"next":`+mustMarshal(t, nextAfterNothing)+`}`)
		wantParams(t, panel.gets, `[{"waitMs":20000},{"waitMs":20000},{"waitMs":10000}]`)
	})
}

func TestPostsWithoutWaiting(t *testing.T) {
	agent, panel := connectChat(t)
	answer := agent.succeed(chatSendTool, me(object{"text": "Starting now", "waitForReply": false}))
	wantJSON(t, answer[0], `{"sent":true,"next":`+mustMarshal(t, nextAfterSend)+`}`)
	if len(panel.gets) != 0 {
		t.Errorf("waited: %v", panel.gets)
	}
}

func TestStopsOnceTheUserEndsTheChat(t *testing.T) {
	agent, _ := connectChat(t, object{"messages": []any{}, "ended": true})
	wantJSON(t, agent.succeed(chatSendTool, me(object{"text": "Done"}))[0], `{"sent":true,"messages":[],"ended":true,"next":`+mustMarshal(t, nextAfterEnded)+`}`)
}

func TestMentionsUnreadMessagesOnBrowserTools(t *testing.T) {
	agent, panel := connectChat(t)
	agent.succeed(listTabs, nil)
	if len(panel.peeks) != 0 {
		t.Error("looked for messages before a chat started")
	}
	agent.succeed(chatSendTool, me(object{"text": "Working on it", "waitForReply": false}))
	if parts := agent.succeed(listTabs, nil); len(parts) != 2 {
		t.Errorf("got %q", parts)
	}
	panel.show(object{"unread": 2, "ended": false})
	if parts := agent.succeed(listTabs, nil); parts[len(parts)-1] != "The user sent 2 new messages in the browser chat. Call browser_chat_receive to read them." {
		t.Errorf("got %q", parts)
	}
	panel.show(object{"unread": 0, "ended": true})
	if parts := agent.succeed(listTabs, nil); parts[len(parts)-1] != endedNote {
		t.Errorf("got %q", parts)
	}
	if parts := agent.succeed(listTabs, nil); len(parts) != 2 {
		t.Errorf("got %q", parts)
	}
}

func TestExplainsThatSafariHasNoChat(t *testing.T) {
	safari := other("safari", "Safari", "bbbb2222")
	wantText(t, connect(t, newBridge(nil, safari)).fail(chatSendTool, me(object{"text": "Hello"})), "only available in Chrome and Firefox for now, and only Safari is connected")
}

var (
	firefox = other("firefox", "Firefox", "cccc3333")
	hello   = me(object{"text": "Hello", "waitForReply": false})
)

func connectBrowsers(t *testing.T, browsers ...wire.Hello) (*agent, func() []string) {
	t.Helper()
	var mu sync.Mutex
	var reached []string
	panel := &panel{}
	agent := connect(t, newBridge(func(call bridge.Call, params object) (any, error) {
		if call.Method == chatSendMethod || call.Method == chatReceiveMethod {
			mu.Lock()
			reached = append(reached, call.Browser+" "+call.Instance)
			mu.Unlock()
		}
		return panel.answer(call, params)
	}, browsers...))
	return agent, func() []string {
		mu.Lock()
		defer mu.Unlock()
		return slices.Clone(reached)
	}
}

func wantReached(t *testing.T, got func() []string, want ...string) {
	t.Helper()
	if !slices.Equal(got(), want) {
		t.Errorf("reached %q, want %q", got(), want)
	}
}

func TestChatsInFirefoxWhenChromeIsNotConnected(t *testing.T) {
	agent, reached := connectBrowsers(t, other("safari", "Safari", "bbbb2222"), firefox)
	agent.succeed(chatSendTool, hello)
	agent.succeed(chatReceiveTool, me(object{"timeoutSeconds": 0}))
	wantReached(t, reached, "firefox cccc3333", "firefox cccc3333")
}

func TestAsksWhichBrowserShowsTheChatAndStaysOnIt(t *testing.T) {
	agent, reached := connectBrowsers(t, chrome("aaaa1111", ""), firefox)
	wantText(t, agent.fail(chatSendTool, hello), "Chrome and Firefox can both show the browser chat")
	agent.succeed(chatSendTool, me(object{"text": "Hello", "waitForReply": false, "browser": "firefox"}))
	agent.succeed(listTabs, nil)
	agent.succeed(chatSendTool, hello)
	agent.succeed(chatSendTool, me(object{"text": "Hello", "waitForReply": false, "browser": "chrome"}))
	wantReached(t, reached, "firefox cccc3333", "firefox cccc3333", "chrome aaaa1111")
}

func TestChatsInTheBrowserTheAgentWorksIn(t *testing.T) {
	agent, reached := connectBrowsers(t, chrome("aaaa1111", ""), firefox)
	agent.succeed("firefox_tabs_list", nil)
	agent.succeed(chatSendTool, hello)
	wantReached(t, reached, "firefox cccc3333")
}

func TestFindsTheChatBrowserByInstance(t *testing.T) {
	personal := firefox
	personal.Name = "Personal"
	agent, reached := connectBrowsers(t, chrome("aaaa1111", "Work"), personal)
	agent.succeed(chatSendTool, me(object{"text": "Hello", "waitForReply": false, "instance": "personal"}))
	wantReached(t, reached, "firefox cccc3333")
	wantText(t, agent.fail(chatSendTool, me(object{"text": "Hello", "instance": "nobody"})), "nobody")
}

func TestPrefersABrowserWhoseExtensionHasTheChat(t *testing.T) {
	old := firefox
	old.Services = []string{"anybrowser.browser.v1.TabsService"}
	agent, reached := connectBrowsers(t, old, chrome("aaaa1111", ""))
	agent.succeed(chatSendTool, hello)
	wantReached(t, reached, "chrome aaaa1111")
}

func TestChatFailures(t *testing.T) {
	wantText(t, connect(t, newBridge(always("?"), chrome("aaaa1111", ""))).fail(chatReceiveTool, me(nil)), "unreadable chat answer")
	wantText(t, connect(t, newBridge(nil, chrome("aaaa1111", ""))).fail(chatReceiveTool, nil), "agentSessionId")
}

package session

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

const (
	askShowMethod   = "ask.show"
	askWaitMethod   = "ask.wait"
	askCancelMethod = "ask.cancel"
	maxAskWait      = 20 * time.Second
	askPending      = "pending"
	askTimeout      = "timeout"
)

var nextSteps = map[string]string{
	"confirmed": "The user confirmed. Go ahead.",
	"cancelled": "The user said no. Do not go ahead; ask what they would like instead.",
	"navigated": "The page changed before the user answered, so the question is gone. Check the page again and ask again if it still matters.",
	"tabClosed": "The user closed the tab before answering. Do not go ahead.",
	"expired":   "The browser lost the question, for example because the extension restarted. Ask again.",
	askTimeout:  "The user did not answer in time and the question was removed. Do not go ahead; ask again or ask in your own window.",
}

type question struct {
	TabID        *int64 `json:"tabId,omitempty"`
	Title        string `json:"title,omitempty"`
	Message      string `json:"message"`
	ConfirmLabel string `json:"confirmLabel,omitempty"`
	CancelLabel  string `json:"cancelLabel,omitempty"`
}

type askArguments struct {
	question
	Browser        string  `json:"browser"`
	Instance       string  `json:"instance"`
	TimeoutSeconds float64 `json:"timeoutSeconds"`
}

func (q *question) trim() error {
	for name, text := range map[string]*string{"message": &q.Message, "title": &q.Title, "confirmLabel": &q.ConfirmLabel, "cancelLabel": &q.CancelLabel} {
		given := *text
		*text = strings.TrimSpace(given)
		if given != "" && *text == "" {
			return fmt.Errorf("Input validation error: Invalid arguments for tool %s: %s is blank", askTool, name)
		}
	}
	return nil
}

type askedTab struct {
	ID    int64  `json:"id"`
	Title string `json:"title"`
	URL   string `json:"url"`
}

type asked struct {
	AskID string   `json:"askId"`
	Tab   askedTab `json:"tab"`
}

type askResult struct {
	Answer    string   `json:"answer"`
	Tab       askedTab `json:"tab"`
	ElapsedMs int64    `json:"elapsedMs"`
	Next      string   `json:"next"`
}

type asker func(ctx context.Context, method string, params, answer any) error

func (c toolCall) asker(browser, instance string) asker {
	return func(ctx context.Context, method string, params, answer any) error {
		source, err := c.session.request(ctx, browser, instance, method, params)
		if err != nil {
			return err
		}
		if json.Unmarshal(source, answer) != nil {
			return errors.New("The browser sent an unreadable answer to the question.")
		}
		return nil
	}
}

func askUser(ctx context.Context, call toolCall) (*mcp.CallToolResult, error) {
	arguments, err := decode[askArguments](call.arguments)
	if err != nil {
		return nil, err
	}
	if err := arguments.trim(); err != nil {
		return nil, err
	}
	if err := call.server.options.Bridge.Ready(ctx, arguments.Browser); err != nil {
		return nil, err
	}
	selected, err := call.selector.Select(arguments.Browser, arguments.Instance)
	if err != nil {
		return nil, err
	}
	ask := call.asker(arguments.Browser, selected.Instance)
	started := time.Now()
	var shown asked
	if err := ask(ctx, askShowMethod, arguments.question, &shown); err != nil {
		return nil, err
	}
	answer, err := call.waitForAnswer(ctx, ask, shown.AskID, started.Add(seconds(arguments.TimeoutSeconds)))
	if err != nil || answer == askTimeout {
		_ = ask(context.WithoutCancel(ctx), askCancelMethod, map[string]string{"askId": shown.AskID}, new(json.RawMessage))
	}
	if err != nil {
		return nil, err
	}
	return jsonResult(askResult{answer, shown.Tab, time.Since(started).Milliseconds(), nextSteps[answer]})
}

func (c toolCall) waitForAnswer(ctx context.Context, ask asker, askID string, deadline time.Time) (string, error) {
	for round := 1; ; round++ {
		wait := max(0, min(maxAskWait, time.Until(deadline).Round(time.Millisecond)))
		var state struct {
			Answer string `json:"answer"`
		}
		if err := ask(ctx, askWaitMethod, map[string]any{"askId": askID, "waitMs": wait.Milliseconds()}, &state); err != nil {
			return "", err
		}
		if state.Answer != askPending {
			if _, known := nextSteps[state.Answer]; !known {
				return "", errors.New("The browser sent an unreadable answer to the question.")
			}
			return state.Answer, nil
		}
		if !time.Now().Before(deadline) {
			return askTimeout, nil
		}
		c.report(ctx, round, "Waiting for the user to answer in the browser")
	}
}

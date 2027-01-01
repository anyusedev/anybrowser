package session

import (
	"errors"
	"reflect"
	"testing"
	"testing/synctest"
	"time"

	"github.com/anyusedev/anybrowser/server/internal/bridge"
)

func questions(answers ...string) answerer {
	return func(call bridge.Call, params object) (any, error) {
		switch call.Method {
		case askShowMethod:
			return object{"askId": "ask-1", "tab": object{"id": 7, "title": "Checkout", "url": "https://shop.example/checkout"}}, nil
		case askWaitMethod:
			if len(answers) == 0 {
				time.Sleep(time.Duration(params["waitMs"].(float64)) * time.Millisecond)
				return object{"answer": askPending}, nil
			}
			answer := answers[0]
			answers = answers[1:]
			return object{"answer": answer}, nil
		case askCancelMethod:
			return object{"removed": true}, nil
		}
		return unknownMethod(call, params)
	}
}

func answerOf(t *testing.T, text string) (answer, next string) {
	t.Helper()
	result := parsed(t, text).(object)
	return result["answer"].(string), result["next"].(string)
}

func wantMethods(t *testing.T, fake *fakeBridge, want ...string) {
	t.Helper()
	if got := fake.methods(); !reflect.DeepEqual(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
}

func TestAsksInRoundsUntilTheUserAnswers(t *testing.T) {
	fake := newBridge(questions(askPending, "confirmed"), chrome("aaaa1111", ""))
	text := connect(t, fake).succeed(askTool, object{
		"browser": "chrome", "tabId": 7, "title": "Submit the order?", "message": " This charges your card. ", "confirmLabel": "Submit order",
	})[0]
	if answer, next := answerOf(t, text); answer != "confirmed" || next != "The user confirmed. Go ahead." {
		t.Errorf("got %s", text)
	}
	wantJSON(t, mustMarshal(t, parsed(t, text).(object)["tab"]), `{"id":7,"title":"Checkout","url":"https://shop.example/checkout"}`)
	wantMethods(t, fake, askShowMethod, askWaitMethod, askWaitMethod)
	calls := fake.requested()
	if calls[0].Instance != "aaaa1111" {
		t.Errorf("asked in %q", calls[0].Instance)
	}
	wantJSON(t, string(calls[0].Params), `{"tabId":7,"title":"Submit the order?","message":"This charges your card.","confirmLabel":"Submit order"}`)
	wantJSON(t, string(calls[1].Params), `{"askId":"ask-1","waitMs":20000}`)
}

func TestTellsTheAgentNotToGoAheadAfterANo(t *testing.T) {
	text := connect(t, newBridge(questions("cancelled"), chrome("aaaa1111", ""))).succeed(askTool, object{"browser": "chrome", "message": "Delete it?"})[0]
	answer, next := answerOf(t, text)
	if answer != "cancelled" {
		t.Errorf("got %s", answer)
	}
	wantText(t, next, "Do not go ahead")
}

func TestRemovesAQuestionNobodyAnswers(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		fake := newBridge(questions(), chrome("aaaa1111", ""))
		text := connect(t, fake).succeed(askTool, object{"browser": "chrome", "message": "Anyone?", "timeoutSeconds": 30})[0]
		if answer, _ := answerOf(t, text); answer != askTimeout {
			t.Errorf("got %s", answer)
		}
		wantMethods(t, fake, askShowMethod, askWaitMethod, askWaitMethod, askCancelMethod)
		wantJSON(t, string(fake.requested()[2].Params), `{"askId":"ask-1","waitMs":10000}`)
	})
}

func TestAsksInTheChosenBrowser(t *testing.T) {
	safari := other("safari", "Safari", "bbbb2222")
	safari.Name = "Work"
	fake := newBridge(questions("confirmed"), chrome("aaaa1111", "Work"), safari)
	connect(t, fake).succeed(askTool, object{"browser": "safari", "instance": "Work", "message": "Go?"})
	for _, call := range fake.requested() {
		if call.Browser != "safari" || call.Instance != "bbbb2222" {
			t.Errorf("asked in %s %s", call.Browser, call.Instance)
		}
	}
}

func TestRejectsAnIncompleteQuestion(t *testing.T) {
	fake := newBridge(questions("confirmed"), chrome("aaaa1111", ""))
	agent := connect(t, fake)
	wantText(t, agent.fail(askTool, object{"message": "Go?"}), "browser")
	wantText(t, agent.fail(askTool, object{"browser": "chrome", "message": "  "}), "message")
	wantText(t, agent.fail(askTool, object{"browser": "chrome", "instance": "office", "message": "Go?"}), "No connected chrome instance")
	wantMethods(t, fake)
}

func TestRemovesTheQuestionWhenWaitingFails(t *testing.T) {
	lost := errors.New("The connection to the browser closed.")
	shown := questions()
	fake := newBridge(func(call bridge.Call, params object) (any, error) {
		if call.Method == askWaitMethod {
			return nil, lost
		}
		return shown(call, params)
	}, chrome("aaaa1111", ""))
	if got := connect(t, fake).fail(askTool, object{"browser": "chrome", "message": "Go?"}); got != lost.Error() {
		t.Errorf("got %s", got)
	}
	wantMethods(t, fake, askShowMethod, askWaitMethod, askCancelMethod)
}

func TestExplainsAnExtensionThatCannotAsk(t *testing.T) {
	arguments := object{"browser": "chrome", "message": "Go?"}
	wantText(t, connect(t, newBridge(questions("maybe"), chrome("aaaa1111", ""))).fail(askTool, arguments), "unreadable answer")
	wantText(t, connect(t, newBridge(always("?"), chrome("aaaa1111", ""))).fail(askTool, arguments), "unreadable answer")
}

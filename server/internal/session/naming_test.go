package session

import (
	"errors"
	"reflect"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/anyusedev/anybrowser/server/internal/bridge"
)

func TestSampleTabs(t *testing.T) {
	for name, test := range map[string]struct {
		tabs []listedTab
		size int
		want []sampleTab
	}{
		"web pages, then active tabs, then the most recent": {
			[]listedTab{
				{Title: "Settings", URL: "chrome://settings/", Active: true, LastAccessed: 99},
				{Title: "Old", URL: "https://old.example/", LastAccessed: 1},
				{Title: "Recent", URL: "https://recent.example/", LastAccessed: 50},
				{Title: "Focused", URL: "http://focused.example/", Active: true, LastAccessed: 2},
			},
			3,
			[]sampleTab{{"Focused", "focused.example"}, {"Recent", "recent.example"}, {"Old", "old.example"}},
		},
		"browser pages and long titles": {
			[]listedTab{{Title: strings.Repeat("é", 200), URL: "chrome://newtab/"}},
			5,
			[]sampleTab{{strings.Repeat("é", 80), "newtab"}},
		},
		"missing and unreadable addresses": {
			[]listedTab{{URL: "http://[bad"}, {URL: "not a url"}, {}, {Title: "Blank", URL: "about:blank"}},
			5,
			[]sampleTab{{"", ""}, {"", ""}, {"", ""}, {"Blank", "about"}},
		},
	} {
		if got := sampleTabs(test.tabs, test.size); !reflect.DeepEqual(got, test.want) {
			t.Errorf("%s: got %v", name, got)
		}
	}
}

func tabsOf(instance string) []object {
	return []object{
		{"id": 1, "windowId": 1, "title": instance + " inbox", "url": "https://mail." + instance + ".example/", "active": false, "lastAccessed": 5},
		{"id": 2, "windowId": 1, "title": "New Tab", "url": "chrome://newtab/", "active": true, "lastAccessed": 9},
		{"id": 3, "windowId": 2, "title": instance + " docs", "url": "https://docs." + instance + ".example/a", "active": true, "lastAccessed": 1},
	}
}

func TestIdentifiesInstancesWithoutChoosingOne(t *testing.T) {
	fake := newBridge(func(call bridge.Call, _ object) (any, error) {
		if call.Instance == "bbbb2222" {
			return nil, errors.New("Browser did not answer tabs.list within 30s")
		}
		return tabsOf(call.Instance), nil
	}, chrome("aaaa1111", "Work"), chrome("bbbb2222", ""), other("safari", "Safari", "cccc3333"))
	agent := connect(t, fake)
	wantJSON(t, agent.succeed(identifyTool, object{"browser": "chrome", "sampleSize": 2})[0], `{"instances":[
		{"browser":"chrome","label":"Chrome","instanceId":"aaaa1111","name":"Work","windows":2,"tabs":3,"sampleTabs":[
			{"title":"aaaa1111 docs","site":"docs.aaaa1111.example"},
			{"title":"aaaa1111 inbox","site":"mail.aaaa1111.example"}]},
		{"browser":"chrome","label":"Chrome","instanceId":"bbbb2222","name":null,"error":"Browser did not answer tabs.list within 30s"}]}`)
	agent.succeed("chrome_windows_list", nil)
	fake.wantLast(t, "chrome", "", "windows.list", `{}`)
}

func TestIdentifiesNothingWhenNothingIsConnected(t *testing.T) {
	agent := connect(t, newBridge(nil))
	wantJSON(t, agent.succeed(identifyTool, nil)[0],
		`{"instances":[],"note":"No browser is connected. Call browser_status and ask the user to open their browser."}`)
}

func TestIdentifyReportsAnExtensionWithoutAnInstanceID(t *testing.T) {
	fake := newBridge(nil, chrome("", ""))
	wantJSON(t, connect(t, fake).succeed(identifyTool, nil)[0], `{"instances":[
		{"browser":"chrome","label":"Chrome","instanceId":null,"name":null,"error":"This browser runs an older extension without an instance id. Ask the user to update it."}]}`)
	if calls := fake.requested(); len(calls) != 0 {
		t.Errorf("reached the browser: %v", calls)
	}
}

func TestNamesAnInstanceOnceTheBridgeReportsIt(t *testing.T) {
	var fake *fakeBridge
	fake = newBridge(func(call bridge.Call, params object) (any, error) {
		if call.Method != setNameMethod {
			return []any{}, nil
		}
		name := params["name"].(string)
		time.AfterFunc(20*time.Millisecond, func() { fake.connect(chrome("aaaa1111", name)) })
		return object{"instanceId": "aaaa1111", "name": name}, nil
	}, chrome("aaaa1111", ""))
	agent := connect(t, fake)
	answer := agent.succeed(nameTool, object{"browser": "chrome", "instance": "aaaa1111", "name": "Work"})
	fake.wantLast(t, "chrome", "aaaa1111", setNameMethod, `{"name":"Work"}`)
	wantJSON(t, answer[0], `{"browser":"chrome","instanceId":"aaaa1111","name":"Work"}`)
	agent.succeed("chrome_tabs_list", object{"instance": "work"})
}

func TestSaysWhenANewNameTakesAWhile(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		fake := newBridge(always(object{"instanceId": "aaaa1111", "name": nil}), chrome("aaaa1111", "Work"))
		agent := connect(t, fake)
		answer := agent.succeed(nameTool, object{"browser": "chrome", "instance": "Work", "name": ""})
		fake.wantLast(t, "chrome", "aaaa1111", setNameMethod, `{"name":""}`)
		wantJSON(t, answer[0], `{"browser":"chrome","instanceId":"aaaa1111","name":null,"note":"Saved; it may take a few seconds to appear in other tools."}`)
	})
}

func TestNamingFailures(t *testing.T) {
	arguments := object{"browser": "chrome", "instance": "aaaa1111", "name": "Work"}
	wantText(t, connect(t, newBridge(always("?"), chrome("aaaa1111", ""))).fail(nameTool, arguments), "did not confirm the name")
	lost := "The browser extension in chrome disconnected."
	if got := connect(t, newBridge(alwaysFail(lost), chrome("aaaa1111", ""))).fail(nameTool, arguments); got != lost {
		t.Errorf("got %s", got)
	}
	twins := newBridge(nil, chrome("aaaa1111", "Work"), chrome("bbbb2222", "work"))
	wantText(t, connect(t, twins).fail(nameTool, object{"browser": "chrome", "instance": "Work", "name": "Home"}), "Several chrome instances")
}

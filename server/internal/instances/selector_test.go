package instances

import (
	"reflect"
	"testing"

	"github.com/anyusedev/anybrowser/server/internal/wire"
)

var (
	work     = wire.Hello{Browser: "chrome", Label: "Chrome", InstanceID: "aaaa1111", Name: "Work"}
	personal = wire.Hello{Browser: "chrome", Label: "Chrome", InstanceID: "bbbb2222", Name: "Personal"}
	edge     = wire.Hello{Browser: "chrome", Label: "Edge", InstanceID: "cccc3333"}
	safari   = wire.Hello{Browser: "safari", Label: "Safari", InstanceID: "dddd4444"}
)

type picker struct {
	*Selector
	t         *testing.T
	connected []wire.Hello
}

func pickFrom(t *testing.T, connected ...wire.Hello) *picker {
	p := &picker{t: t, connected: connected}
	p.Selector = NewSelector(func() []wire.Hello { return append([]wire.Hello{}, p.connected...) })
	return p
}

func (p *picker) wants(browser, requested string, want wire.Hello) {
	p.t.Helper()
	got, err := p.Select(browser, requested)
	if err != nil || got.AnsweredBy == nil || !reflect.DeepEqual(*got.AnsweredBy, want) || got.Instance != want.InstanceID {
		p.t.Errorf("got %+v, %v, want %+v", got, err, want)
	}
}

func (p *picker) leavesToBridge(browser, requested string) {
	p.t.Helper()
	got, err := p.Select(browser, requested)
	if err != nil || got != (Selection{Instance: requested}) {
		p.t.Errorf("got %+v, %v", got, err)
	}
}

func (p *picker) refuses(browser, requested, want string) {
	p.t.Helper()
	if _, err := p.Select(browser, requested); err == nil || err.Error() != want {
		p.t.Errorf("got  %v\nwant %s", err, want)
	}
}

func TestKeepsOneChoicePerBrowser(t *testing.T) {
	p := pickFrom(t, work, safari)
	p.wants("chrome", "", work)
	p.wants("safari", "", safari)
	p.wants("chrome", "", work)
}

func TestLeavesTheChoiceToTheBridge(t *testing.T) {
	pickFrom(t).leavesToBridge("chrome", "")
	pickFrom(t, work, personal).leavesToBridge("chrome", "")
	legacy := pickFrom(t, wire.Hello{Browser: "chrome"})
	legacy.leavesToBridge("chrome", "")
	legacy.connected = []wire.Hello{personal}
	legacy.wants("chrome", "", personal)
	absent := pickFrom(t, safari)
	absent.leavesToBridge("chrome", "missing")
	absent.connected = []wire.Hello{work}
	absent.wants("chrome", "", work)
}

func TestDoesNotMoveToAnotherInstanceByItself(t *testing.T) {
	p := pickFrom(t, work)
	p.wants("chrome", "", work)
	lost := func(connected string) string {
		return `The chrome instance this session was using, "Work" (Chrome, aaaa1111), is not connected right now. ` +
			"Tab, window and group ids from it do not apply to other instances. " +
			"Connected chrome instances: " + connected + ". " +
			"Wait for it to reconnect, or pass instance to switch and list tabs again."
	}
	p.connected = []wire.Hello{personal}
	p.refuses("chrome", "", lost(`"Personal" (Chrome, bbbb2222)`))
	p.connected = nil
	p.refuses("chrome", "", lost("none"))
	renamed := work
	renamed.Name = "Office"
	p.connected = []wire.Hello{personal, renamed}
	p.wants("chrome", "", renamed)
}

func TestFollowsAnExplicitChoice(t *testing.T) {
	p := pickFrom(t, work, personal)
	p.wants("chrome", "bbbb2222", personal)
	p.wants("chrome", "", personal)
	p.wants("chrome", " work ", work)
	p.wants("chrome", "", work)
	misleading := wire.Hello{Browser: "chrome", InstanceID: "bbbb2222", Name: "aaaa1111"}
	pickFrom(t, misleading, work).wants("chrome", "aaaa1111", work)
}

func TestRefusesAnUnclearChoice(t *testing.T) {
	twin := wire.Hello{Browser: "chrome", Label: "Chrome", InstanceID: "eeee5555", Name: "work"}
	pickFrom(t, work, twin).refuses("chrome", "Work",
		`Several chrome instances are named "Work": "Work" (Chrome, aaaa1111), "work" (Chrome, eeee5555). Pass the instance id instead.`)
	p := pickFrom(t, work, edge)
	p.refuses("chrome", "office",
		`No connected chrome instance has the id or name "office". Connected chrome instances: "Work" (Chrome, aaaa1111), cccc3333 (Edge). `+
			"If you cannot tell which one the user means, call browser_identify_instances, show the user their sample tabs, ask, and save the answer with browser_name_instance.")
	p.wants("chrome", "aaaa1111", work)
}

func TestFindOnlyMatchesTheGivenBrowser(t *testing.T) {
	if found, err := Find([]wire.Hello{safari}, "chrome", "dddd4444"); found != nil || err != nil {
		t.Errorf("got %v, %v", found, err)
	}
}

func TestUpdateNotice(t *testing.T) {
	want := "The Chrome extension is version 0.3.0, which cannot install updates while it is connected to an agent. Tell the user to quit and reopen Chrome to install the latest version."
	if got := UpdateNotice(wire.Hello{Browser: "chrome", ExtensionVersion: "0.3.0"}); got != want {
		t.Errorf("got %s", got)
	}
	for _, hello := range []wire.Hello{{Browser: "chrome", ExtensionVersion: "0.4.0"}, {Browser: "chrome", ExtensionVersion: "1.0.0"}, {Browser: "safari", ExtensionVersion: "0.3.0"}} {
		if got := UpdateNotice(hello); got != "" {
			t.Errorf("%+v: got %s", hello, got)
		}
	}
}

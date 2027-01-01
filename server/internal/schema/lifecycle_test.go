package schema

import (
	"testing"

	"google.golang.org/protobuf/reflect/protoreflect"
)

func TestReadsLifecycleMarks(t *testing.T) {
	for _, name := range Load().Services {
		if got := LifecycleOf(Service(protoreflect.FullName(name))); releaseOf(got.Since) == nil {
			t.Errorf("%s: got %+v", name, got)
		}
	}
	if got := LifecycleOf(Message("anybrowser.bridge.v1.ExtensionMessage")); got != (Lifecycle{}) {
		t.Errorf("got %+v", got)
	}
}

func TestIsInRelease(t *testing.T) {
	tabs := Service("anybrowser.browser.v1.TabsService")
	for version, want := range map[string]bool{"0.7.9": false, "0.8.0": true, "0.10.0": true, "next": true, "": true} {
		if got := IsInRelease(tabs, version); got != want {
			t.Errorf("%q: got %t", version, got)
		}
	}
}

func TestLaterRelease(t *testing.T) {
	for _, test := range [][3]string{{"0.9.0", "0.10.0", "0.10.0"}, {"1.0.0", "0.8.0", "1.0.0"}, {"next", "0.8.0", "next"}} {
		if got := LaterRelease(test[0], test[1]); got != test[2] {
			t.Errorf("got %s, want %s", got, test[2])
		}
	}
}

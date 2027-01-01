package version

import "testing"

func TestIsNewer(t *testing.T) {
	for _, test := range []struct {
		candidate, current string
		want               bool
	}{
		{"0.3.2", "0.3.1", true},
		{"0.4.0", "0.3.9", true},
		{"1.0.0", "0.99.99", true},
		{"0.10.0", "0.9.0", true},
		{"0.3.1", "0.3.1", false},
		{"0.3.0", "0.3.1", false},
		{"v0.3.2", "0.3.1", true},
		{"0.3.2-beta.1", "0.3.1", true},
		{"not-a-version", "0.3.1", false},
		{"0.3.2", "unknown", false},
	} {
		if got := IsNewer(test.candidate, test.current); got != test.want {
			t.Errorf("%s newer than %s: got %t", test.candidate, test.current, got)
		}
	}
}

func TestIsRelease(t *testing.T) {
	for candidate, want := range map[string]bool{"0.9.0": true, "10.20.30": true, "v0.9.0": false, "0.9": false, "0.9.0-beta.1": false, "0.9.0/../..": false, "00.9.0": false, "": false} {
		if got := IsRelease(candidate); got != want {
			t.Errorf("%q: got %t", candidate, got)
		}
	}
}

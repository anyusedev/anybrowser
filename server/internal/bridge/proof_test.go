package bridge

import (
	"strings"
	"sync"
	"testing"

	"github.com/anyusedev/anybrowser/server/internal/wire"
)

func TestTheProofMatchesNodeJS(t *testing.T) {
	if got := proofOf("secret", 17373, "challenge"); got != "de41b4749822d548e27ad741ca2ea4cd9aaf710ddf0aab38118109b8d6bbcf1b" {
		t.Errorf("got %s", got)
	}
}

func TestHostsNoteSessionsWithoutTheSecret(t *testing.T) {
	tests := map[string]struct {
		secret string
		noted  bool
	}{
		"the same secret": {"ours", false},
		"another secret":  {"theirs", true},
		"no secret":       {"", true},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			var mu sync.Mutex
			var log strings.Builder
			host := startBridge(t, func(options *Options) {
				options.Secret = "ours"
				options.Log = func(line string) { mu.Lock(); defer mu.Unlock(); log.WriteString(line) }
			})
			joining := joinBridge(t, host, func(options *Options) { options.Secret = test.secret })
			joining.SetAgents([]wire.AgentInfo{{ServerVersion: "1.0.0", SessionID: "first"}, {ServerVersion: "1.0.0", SessionID: "second"}})
			eventually(t, "both sessions are known", func() bool { host.mu.Lock(); defer host.mu.Unlock(); return len(host.sessions()) == 2 })
			mu.Lock()
			defer mu.Unlock()
			if noted := strings.Count(log.String(), "did not prove"); noted > 0 != test.noted || (test.noted && noted != 2) {
				t.Errorf("noted %d times: %s", noted, log.String())
			}
		})
	}
}

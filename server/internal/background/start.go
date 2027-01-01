package background

import (
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

const (
	maxLogSize  = 1 << 20
	refusalTime = 2 * time.Second
)

var passedOn = []string{
	"HOME", "USER", "LOGNAME", "PATH", "LANG", "TMPDIR", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS",
	"USERPROFILE", "USERNAME", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA", "SYSTEMROOT", "SYSTEMDRIVE", "COMSPEC", "PATHEXT", "TEMP", "TMP",
	"HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "SSL_CERT_FILE", "SSL_CERT_DIR", "NODE_EXTRA_CA_CERTS",
}

var passedOnPrefixes = []string{"AGENT_BROWSER_BRIDGE_", "NPM_CONFIG_", "LC_"}

func Environment(own []string) []string {
	return slices.DeleteFunc(slices.Clone(own), func(variable string) bool {
		name, _, _ := strings.Cut(strings.ToUpper(variable), "=")
		return !slices.Contains(passedOn, name) && !slices.ContainsFunc(passedOnPrefixes, func(prefix string) bool { return strings.HasPrefix(name, prefix) })
	})
}

func commandOf(command []string) *exec.Cmd { return exec.Command(command[0], command[1:]...) }

func Output(command ...string) ([]byte, error) {
	quiet := commandOf(command)
	hideWindow(quiet)
	quiet.Stderr = os.Stderr
	return quiet.Output()
}

func openLog(path string) (*os.File, error) {
	flags := os.O_CREATE | os.O_WRONLY | os.O_APPEND
	if info, err := os.Stat(path); err == nil && info.Size() > maxLogSize {
		flags = os.O_CREATE | os.O_WRONLY | os.O_TRUNC
	}
	return os.OpenFile(path, flags, 0o600)
}

func Start(log string, command ...string) (<-chan error, error) {
	output, err := openLog(log)
	if err != nil {
		return nil, err
	}
	run := func(attempt *exec.Cmd) error {
		attempt.Dir = filepath.Dir(log)
		attempt.Env = Environment(os.Environ())
		attempt.Stdout = output
		attempt.Stderr = output
		return attempt.Run()
	}
	exited := make(chan error, 1)
	go func() {
		defer output.Close()
		exited <- firstLasting(attempts(command), run)
	}()
	return exited, nil
}

func firstLasting(attempts []*exec.Cmd, run func(*exec.Cmd) error) error {
	var err error
	for _, attempt := range attempts {
		started := time.Now()
		if err = run(attempt); err == nil || time.Since(started) > refusalTime {
			return err
		}
	}
	return err
}

//go:build unix

package background

import (
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
)

func detached(command []string) *exec.Cmd {
	attempt := commandOf(command)
	attempt.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	return attempt
}

func hideWindow(*exec.Cmd) {}

func hasUserManager() bool {
	runtimeDir := os.Getenv("XDG_RUNTIME_DIR")
	if runtimeDir == "" {
		return false
	}
	if _, err := os.Stat(filepath.Join(runtimeDir, "systemd", "private")); err != nil {
		return false
	}
	_, err := exec.LookPath("systemd-run")
	return err == nil
}

func attempts(command []string) []*exec.Cmd {
	direct := detached(command)
	if !hasUserManager() {
		return []*exec.Cmd{direct}
	}
	inScope := append([]string{"systemd-run", "--user", "--scope", "--quiet", "--collect", "--"}, command...)
	return []*exec.Cmd{detached(inScope), direct}
}

package background

import (
	"os/exec"
	"syscall"

	"golang.org/x/sys/windows"
)

func hideWindow(command *exec.Cmd) {
	command.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.CREATE_NO_WINDOW, HideWindow: true}
}

func attempts(command []string) []*exec.Cmd {
	const detached = windows.DETACHED_PROCESS | windows.CREATE_NEW_PROCESS_GROUP
	commands := make([]*exec.Cmd, 0, 2)
	for _, flags := range []uint32{detached | windows.CREATE_BREAKAWAY_FROM_JOB, detached} {
		attempt := commandOf(command)
		attempt.SysProcAttr = &syscall.SysProcAttr{CreationFlags: flags, HideWindow: true}
		commands = append(commands, attempt)
	}
	return commands
}

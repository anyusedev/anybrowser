package link

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"net"
	"os"
	"path/filepath"
	"time"
)

const dialTimeout = 2 * time.Second

type Endpoint struct {
	Dir  string
	Port int
}

func (e Endpoint) file(extension string) string {
	return filepath.Join(e.Dir, fmt.Sprintf("server-%d.%s", e.Port, extension))
}

func (e Endpoint) Log() string { return e.file("log") }

func (e Endpoint) Prepare() error {
	if err := os.MkdirAll(e.Dir, 0o700); err != nil {
		return err
	}
	return os.Chmod(e.Dir, 0o700)
}

func (e Endpoint) Dial(ctx context.Context) (net.Conn, error) {
	dialer := net.Dialer{Timeout: dialTimeout}
	return dialer.DialContext(ctx, "unix", e.file("sock"))
}

type Lock struct{ file *os.File }

func (l *Lock) Release() { _ = l.file.Close() }

var errLocked = errors.New("another server holds the lock")

func (e Endpoint) TryLock() (*Lock, bool, error) {
	file, err := os.OpenFile(e.file("lock"), os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return nil, false, err
	}
	if err := lockFile(file); err != nil {
		_ = file.Close()
		if errors.Is(err, errLocked) {
			return nil, false, nil
		}
		return nil, false, err
	}
	return &Lock{file}, true, nil
}

func (e Endpoint) Listen() (net.Listener, error) {
	socket := e.file("sock")
	if err := os.Remove(socket); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	listener, err := net.Listen("unix", socket)
	if err != nil {
		return nil, err
	}
	if err := os.Chmod(socket, 0o600); err != nil {
		_ = listener.Close()
		return nil, err
	}
	return listener, nil
}

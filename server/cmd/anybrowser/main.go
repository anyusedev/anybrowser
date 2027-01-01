package main

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"net"
	"os"
	"os/signal"
	"path/filepath"
	"slices"
	"strconv"
	"sync"
	"syscall"
	"time"
	"uuid"

	"github.com/anyusedev/anybrowser/server/internal/background"
	"github.com/anyusedev/anybrowser/server/internal/connector"
	"github.com/anyusedev/anybrowser/server/internal/link"
	"github.com/anyusedev/anybrowser/server/internal/schema"
	"github.com/anyusedev/anybrowser/server/internal/session"
	"github.com/anyusedev/anybrowser/server/internal/shared"
)

const (
	serveCommand  = "serve"
	resumeCommand = "resume"
	portVariable  = "AGENT_BROWSER_BRIDGE_PORT"
	dirVariable   = "AGENT_BROWSER_BRIDGE_DIR"
	idleVariable  = "AGENT_BROWSER_BRIDGE_IDLE_SECONDS"
	idVariable    = "AGENT_BROWSER_BRIDGE_EXTENSION_ID"
)

var release string

type settings struct {
	endpoint    link.Endpoint
	version     string
	home        string
	extensionID string
	idle        time.Duration
}

func log(message string) { fmt.Fprintf(os.Stderr, "[anybrowser] %s\n", message) }

func number(variable string, fallback int) (int, error) {
	value := os.Getenv(variable)
	if value == "" {
		return fallback, nil
	}
	parsed, err := strconv.Atoi(value)
	if err != nil {
		return 0, fmt.Errorf("%s is not a number: %s", variable, value)
	}
	return parsed, nil
}

func readSettings() (settings, error) {
	port, portErr := number(portVariable, schema.Load().DefaultPort)
	idle, idleErr := number(idleVariable, 0)
	home, homeErr := os.UserHomeDir()
	dir := os.Getenv(dirVariable)
	if dir != "" {
		homeErr = nil
	}
	return settings{
		endpoint:    link.Endpoint{Dir: cmp.Or(dir, filepath.Join(home, ".anybrowser")), Port: port},
		version:     cmp.Or(release, schema.LoadSurface().Version),
		home:        home,
		extensionID: os.Getenv(idVariable),
		idle:        time.Duration(idle) * time.Second,
	}, errors.Join(portErr, idleErr, homeErr)
}

func (s settings) server(resume bool) *shared.Server {
	return shared.New(shared.Options{
		Endpoint: s.endpoint, Version: s.version, Home: s.home, ExtensionID: s.extensionID, Resume: resume, Idle: s.idle, Log: log,
	})
}

func serve(ctx context.Context, current settings, resume bool) error {
	err := current.server(resume).Run(ctx)
	if errors.Is(err, shared.ErrAlreadyRunning) {
		log(err.Error())
		return nil
	}
	return err
}

func connect(ctx context.Context, current settings) error {
	executable, err := os.Executable()
	if err != nil {
		return err
	}
	folder, _ := os.Getwd()
	own := sync.OnceValue(func() *shared.Server {
		server := current.server(false)
		server.StartBridge()
		return server
	})
	greeting := link.Greeting{
		Version: current.version, SessionID: uuid.New().String(), StartedAt: float64(time.Now().UnixMilli()), Project: session.ProjectFromPath(folder, current.home),
	}
	reach := connector.Reach{
		Endpoint: current.endpoint,
		Greeting: greeting,
		Log:      log,
		Start: func(resume bool) (<-chan error, error) {
			if err := current.endpoint.Prepare(); err != nil {
				return nil, err
			}
			command := []string{executable, serveCommand}
			if resume {
				command = append(command, resumeCommand)
			}
			return background.Start(current.endpoint.Log(), command...)
		},
		Fallback: func(ctx context.Context) *link.Conn {
			near, far := net.Pipe()
			go own().Attach(ctx, link.NewConn(far), greeting)
			return link.NewConn(near)
		},
	}
	return connector.Run(ctx, connector.Options{Input: os.Stdin, Output: os.Stdout, Connect: reach.Connect, Log: log})
}

func run(arguments []string) error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	current, err := readSettings()
	if err != nil {
		return err
	}
	switch {
	case len(arguments) == 0:
		return connect(ctx, current)
	case arguments[0] == serveCommand:
		return serve(ctx, current, slices.Contains(arguments, resumeCommand))
	}
	return fmt.Errorf("unknown command: %s", arguments[0])
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		log(err.Error())
		os.Exit(1)
	}
}

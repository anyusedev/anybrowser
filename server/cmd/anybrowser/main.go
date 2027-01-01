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
	"github.com/anyusedev/anybrowser/server/internal/versions"
)

const (
	serveCommand   = "serve"
	resumeCommand  = "resume"
	updateCommand  = "update"
	versionCommand = "version"
	portVariable   = "AGENT_BROWSER_BRIDGE_PORT"
	dirVariable    = "AGENT_BROWSER_BRIDGE_DIR"
	idleVariable   = "AGENT_BROWSER_BRIDGE_IDLE_SECONDS"
	idVariable     = "AGENT_BROWSER_BRIDGE_EXTENSION_ID"

	sessionVariable = "AGENT_BROWSER_BRIDGE_SESSION_ID"
	startedVariable = "AGENT_BROWSER_BRIDGE_SESSION_STARTED_AT"
	reasonVariable  = "AGENT_BROWSER_BRIDGE_WORKER_REASON"
)

var (
	release     string
	firstCheck  time.Duration
	stableAfter time.Duration
)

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

func (s settings) store() versions.Store {
	return versions.Store{Dir: filepath.Join(s.endpoint.Dir, "versions"), StableAfter: stableAfter}
}

func (s settings) startServer(executable string, resume bool) (<-chan error, error) {
	command := []string{executable, serveCommand}
	if resume {
		command = append(command, resumeCommand)
	}
	return background.Start(s.endpoint.Log(), command...)
}

func (s settings) update(ctx context.Context) error {
	registry := versions.Registry{URL: versions.RegistryURL(), Package: schema.Load().ServerPackage}
	store := s.store()
	newer, err := registry.Update(ctx, store, s.version)
	if err != nil || newer == "" {
		return err
	}
	if answer, err := background.Output(store.Path(newer), versionCommand); err != nil || string(answer) != newer {
		store.Reject(newer)
		return fmt.Errorf("version %s does not run here: it answered %q (%v)", newer, answer, err)
	}
	fmt.Print(newer)
	return nil
}

func (s settings) switchToNewer(context.Context) error {
	executable, err := os.Executable()
	if err != nil {
		return err
	}
	newer, err := background.Output(executable, updateCommand)
	if err != nil || len(newer) == 0 {
		return err
	}
	log("Updating to " + string(newer))
	_, err = s.startServer(s.store().Path(string(newer)), true)
	return err
}

func (s settings) server(resume bool) *shared.Server {
	return shared.New(shared.Options{
		Endpoint: s.endpoint, Version: s.version, Home: s.home, ExtensionID: s.extensionID, Resume: resume, Idle: s.idle, Log: log, FirstCheck: firstCheck, Update: s.switchToNewer,
	})
}

func serve(ctx context.Context, current settings, resume bool) error {
	stopped := current.store().Running(current.version)
	err := current.server(resume).Run(ctx)
	if errors.Is(err, shared.ErrAlreadyRunning) {
		log(err.Error())
		err = nil
	}
	if err == nil {
		stopped()
	}
	return err
}

func (s settings) greeting() (link.Greeting, error) {
	startedAt, err := number(startedVariable, int(time.Now().UnixMilli()))
	folder, _ := os.Getwd()
	return link.Greeting{
		Version: s.version, SessionID: cmp.Or(os.Getenv(sessionVariable), uuid.New().String()), StartedAt: float64(startedAt), Project: session.ProjectFromPath(folder, s.home),
	}, err
}

func connect(ctx context.Context, current settings) error {
	executable, err := os.Executable()
	if err != nil {
		return err
	}
	greeting, err := current.greeting()
	if err != nil {
		return err
	}
	own := sync.OnceValue(func() *shared.Server {
		server := current.server(false)
		server.StartBridge()
		return server
	})
	continues := slices.Contains([]string{"update", "restart"}, os.Getenv(reasonVariable))
	reach := connector.Reach{
		Endpoint: current.endpoint,
		Greeting: greeting,
		Log:      log,
		Start: func(resume bool) (<-chan error, error) {
			if err := current.endpoint.Prepare(); err != nil {
				return nil, err
			}
			store := current.store()
			return current.startServer(store.NewestFrom(current.version, store.Keep(current.version, executable)), resume || continues)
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
	case arguments[0] == updateCommand:
		return current.update(ctx)
	case arguments[0] == versionCommand:
		fmt.Print(current.version)
		return nil
	}
	return fmt.Errorf("unknown command: %s", arguments[0])
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		log(err.Error())
		os.Exit(1)
	}
}

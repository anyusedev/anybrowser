package connector

import (
	"context"
	"errors"
	"time"

	"github.com/anyusedev/anybrowser/server/internal/link"
	"github.com/anyusedev/anybrowser/server/internal/version"
)

const (
	defaultPatience = 15 * time.Second
	pollInterval    = 25 * time.Millisecond
)

type Reach struct {
	Endpoint link.Endpoint
	Greeting link.Greeting
	Start    func(resume bool) (<-chan error, error)
	Fallback func(ctx context.Context) *link.Conn
	Patience time.Duration
	Log      func(string)
}

func (r Reach) greet(ctx context.Context) (*Server, link.Welcome, error) {
	dialled, err := r.Endpoint.Dial(ctx)
	if err != nil {
		return nil, link.Welcome{}, err
	}
	conn := link.NewConn(dialled)
	welcome, err := conn.Greet(r.Greeting)
	if err != nil || !welcome.Accepted {
		_ = conn.Close()
		return nil, welcome, err
	}
	return &Server{conn, welcome.Version}, welcome, nil
}

func (r Reach) Connect(ctx context.Context, restarted bool) (*Server, error) {
	setDefault(&r.Patience, defaultPatience)
	deadline := time.After(r.Patience)
	var exited <-chan error
	for {
		server, welcome, err := r.greet(ctx)
		if server != nil {
			return server, nil
		}
		if exited == nil {
			outdated := err == nil && version.IsNewer(r.Greeting.Version, welcome.Version)
			if exited, err = r.Start(restarted || outdated); err != nil {
				return r.fallBack(ctx, err)
			}
		}
		select {
		case <-time.After(pollInterval):
		case err := <-exited:
			if err != nil {
				return r.fallBack(ctx, err)
			}
			exited = make(chan error)
		case <-deadline:
			return r.fallBack(ctx, errors.New("it did not answer in time"))
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
}

func (r Reach) fallBack(ctx context.Context, cause error) (*Server, error) {
	r.Log("Could not start the shared server, so this session runs its own: " + cause.Error())
	return &Server{r.Fallback(ctx), r.Greeting.Version}, nil
}

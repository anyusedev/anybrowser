package bridge

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/anyusedev/anybrowser/server/internal/wire"
)

const responseMargin = 5 * time.Second

type outcome struct {
	result json.RawMessage
	err    error
}

type pending struct {
	id      string
	socket  *socket
	limit   time.Duration
	outcome chan outcome
	explain func(error) error
	forget  func(id string)
}

func (b *Bridge) limitFor(params json.RawMessage) time.Duration {
	var wait struct {
		TimeoutMs *float64 `json:"timeoutMs"`
	}
	if json.Unmarshal(params, &wait) != nil || wait.TimeoutMs == nil {
		return b.options.Timing.Request
	}
	return max(b.options.Timing.Request, time.Duration(*wait.TimeoutMs*float64(time.Millisecond))+responseMargin)
}

func (b *Bridge) send(target *socket, call Call, encode func(wire.Request) (wire.Frame, error)) (*pending, error) {
	sent := &pending{
		id:      rand.Text(),
		socket:  target,
		limit:   b.limitFor(call.Params),
		outcome: make(chan outcome, 1),
		explain: func(err error) error { return err },
		forget:  func(string) {},
	}
	frame, err := encode(wire.Request{ID: sent.id, Method: call.Method, Params: call.Params, Agent: call.Agent})
	if err != nil {
		return nil, err
	}
	if !target.send(frame) {
		return nil, connectionLost("The connection to the browser closed.")
	}
	b.pending[sent.id] = sent
	return sent, nil
}

func (b *Bridge) await(ctx context.Context, sent *pending, method string) (json.RawMessage, error) {
	timer := time.NewTimer(sent.limit)
	defer timer.Stop()
	select {
	case got := <-sent.outcome:
		if got.err != nil {
			return nil, sent.explain(got.err)
		}
		return got.result, nil
	case <-timer.C:
		b.abandon(sent)
		return nil, fmt.Errorf("Browser did not answer %s within %ss", method, strconv.FormatFloat(sent.limit.Seconds(), 'f', -1, 64))
	case <-ctx.Done():
		b.abandon(sent)
		return nil, ctx.Err()
	}
}

func (b *Bridge) abandon(sent *pending) {
	b.mu.Lock()
	defer b.mu.Unlock()
	delete(b.pending, sent.id)
	sent.forget(sent.id)
}

func (b *Bridge) settle(response wire.Response) {
	sent, ok := b.pending[response.ID]
	if !ok {
		return
	}
	delete(b.pending, response.ID)
	if response.Error != nil {
		sent.outcome <- outcome{err: errors.New(*response.Error)}
		return
	}
	sent.outcome <- outcome{result: response.Result}
}

func (b *Bridge) failPending(err error, from *socket) {
	for id, sent := range b.pending {
		if from == nil || sent.socket == from {
			delete(b.pending, id)
			sent.outcome <- outcome{err: err}
		}
	}
}

func (b *Bridge) isBusy(on *socket) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	for _, sent := range b.pending {
		if on == nil || sent.socket == on {
			return true
		}
	}
	return false
}

func (b *Bridge) whenSettled(on *socket) {
	deadline := time.Now().Add(b.options.Timing.Request)
	for b.isBusy(on) && time.Now().Before(deadline) && b.pause(50*time.Millisecond) {
	}
}

package bridge

import (
	"context"
	"time"

	"github.com/anyusedev/anybrowser/server/internal/wire"
)

type instanceKey struct {
	browser    string
	instanceID string
}

func keyOf(hello wire.Hello) instanceKey { return instanceKey{hello.Browser, hello.InstanceID} }

func (b *Bridge) Ready(ctx context.Context, browser string) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.ready(ctx, browser)
}

func (b *Bridge) ready(ctx context.Context, browser string) error {
	for {
		if b.stopped {
			return errStopped
		}
		deadline := b.reconnectDeadline(browser)
		if deadline.IsZero() {
			return ctx.Err()
		}
		PassTurn(ctx)
		changed := b.changed
		b.mu.Unlock()
		timer := time.NewTimer(time.Until(deadline))
		select {
		case <-changed:
		case <-timer.C:
		case <-ctx.Done():
		}
		timer.Stop()
		b.mu.Lock()
		if err := ctx.Err(); err != nil {
			return err
		}
	}
}

func (b *Bridge) reconnectDeadline(browser string) time.Time {
	now := time.Now()
	hasBrowser := false
	for _, hello := range b.browsers() {
		delete(b.expected, keyOf(hello))
		hasBrowser = hasBrowser || hello.Browser == browser
	}
	var deadline time.Time
	if !hasBrowser && b.startupUntil.After(now) {
		deadline = b.startupUntil
	}
	for key, until := range b.expected {
		if !until.After(now) {
			delete(b.expected, key)
		} else if key.browser == browser && until.After(deadline) {
			deadline = until
		}
	}
	return deadline
}

func (b *Bridge) expect(key instanceKey, wait time.Duration) {
	until := time.Now().Add(wait)
	if wait > 0 && until.After(b.expected[key]) {
		b.expected[key] = until
	}
}

func (b *Bridge) reconnecting() []wire.ReconnectingInstance {
	var waiting []wire.ReconnectingInstance
	for key, until := range b.expected {
		if left := time.Until(until); left > 0 {
			waiting = append(waiting, wire.ReconnectingInstance{Browser: key.browser, InstanceID: key.instanceID, WaitMs: float64(left.Milliseconds())})
		}
	}
	return waiting
}

func (b *Bridge) notifyChange() {
	close(b.changed)
	b.changed = make(chan struct{})
}

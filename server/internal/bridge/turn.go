package bridge

import "context"

type turnKey struct{}

func WithTurn(ctx context.Context, pass func()) context.Context {
	return context.WithValue(ctx, turnKey{}, pass)
}

func PassTurn(ctx context.Context) {
	if pass, ok := ctx.Value(turnKey{}).(func()); ok {
		pass()
	}
}

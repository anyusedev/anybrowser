package instances

import (
	"fmt"
	"slices"
	"strings"
	"sync"

	"github.com/anyusedev/anybrowser/server/internal/wire"
)

type Selection struct {
	Instance   string
	AnsweredBy *wire.Hello
}

type Selector struct {
	connected func() []wire.Hello

	mu     sync.Mutex
	pinned map[string]wire.Hello
	last   string
}

func NewSelector(connected func() []wire.Hello) *Selector {
	return &Selector{connected: connected, pinned: make(map[string]wire.Hello)}
}

func describeAll(hellos []wire.Hello) string {
	if len(hellos) == 0 {
		return "none"
	}
	described := make([]string, len(hellos))
	for i, hello := range hellos {
		described[i] = Describe(hello)
	}
	return strings.Join(described, ", ")
}

func sameName(a, b string) bool {
	return strings.ToLower(strings.TrimSpace(a)) == strings.ToLower(strings.TrimSpace(b))
}

func withID(hellos []wire.Hello, browser, id string) *wire.Hello {
	i := slices.IndexFunc(hellos, func(hello wire.Hello) bool { return hello.Browser == browser && hello.InstanceID == id })
	if i < 0 {
		return nil
	}
	return &hellos[i]
}

func Find(hellos []wire.Hello, browser, requested string) (*wire.Hello, error) {
	if found := withID(hellos, browser, requested); found != nil {
		return found, nil
	}
	var named []wire.Hello
	for _, hello := range hellos {
		if hello.Browser == browser && hello.Name != "" && sameName(hello.Name, requested) {
			named = append(named, hello)
		}
	}
	switch len(named) {
	case 0:
		return nil, nil
	case 1:
		return &named[0], nil
	}
	return nil, fmt.Errorf(`Several %s instances are named "%s": %s. Pass the instance id instead.`, browser, requested, describeAll(named))
}

func (s *Selector) Select(browser, requested string) (Selection, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	candidates := slices.DeleteFunc(s.connected(), func(hello wire.Hello) bool { return hello.Browser != browser || hello.InstanceID == "" })
	if requested != "" {
		return s.choose(browser, requested, candidates)
	}
	if pinned, ok := s.pinned[browser]; ok {
		if current := withID(candidates, browser, pinned.InstanceID); current != nil {
			return s.pin(*current), nil
		}
		return Selection{}, fmt.Errorf(
			"The %s instance this session was using, %s, is not connected right now. "+
				"Tab, window and group ids from it do not apply to other instances. "+
				"Connected %s instances: %s. "+
				"Wait for it to reconnect, or pass instance to switch and list tabs again.",
			browser, Describe(pinned), browser, describeAll(candidates),
		)
	}
	if len(candidates) == 1 {
		return s.pin(candidates[0]), nil
	}
	return Selection{}, nil
}

func (s *Selector) LastBrowser() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.last
}

func (s *Selector) choose(browser, requested string, candidates []wire.Hello) (Selection, error) {
	found, err := Find(candidates, browser, requested)
	switch {
	case err != nil:
		return Selection{}, err
	case found != nil:
		return s.pin(*found), nil
	case len(candidates) == 0:
		return Selection{Instance: requested}, nil
	}
	return Selection{}, fmt.Errorf(
		`No connected %s instance has the id or name "%s". Connected %s instances: %s. %s`,
		browser, requested, browser, describeAll(candidates), IdentifyHint(),
	)
}

func (s *Selector) pin(hello wire.Hello) Selection {
	s.pinned[hello.Browser] = hello
	s.last = hello.Browser
	return Selection{Instance: hello.InstanceID, AnsweredBy: &hello}
}

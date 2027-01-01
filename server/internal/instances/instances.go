package instances

import (
	"cmp"
	"fmt"
	"slices"

	"github.com/anyusedev/anybrowser/server/internal/schema"
	"github.com/anyusedev/anybrowser/server/internal/wire"
)

func Describe(hello wire.Hello) string {
	browser := cmp.Or(hello.Label, hello.Browser)
	id := cmp.Or(hello.InstanceID, "unknown")
	if hello.Name != "" {
		return fmt.Sprintf(`"%s" (%s, %s)`, hello.Name, browser, id)
	}
	return fmt.Sprintf("%s (%s)", id, browser)
}

func IdentifyHint() string {
	manifest := schema.Load()
	return fmt.Sprintf(
		"If you cannot tell which one the user means, call %s, show the user their sample tabs, ask, and save the answer with %s.",
		manifest.IdentifyInstancesTool, manifest.NameInstanceTool,
	)
}

func Label(hello wire.Hello) string {
	if hello.Label != "" {
		return hello.Label
	}
	browsers := schema.Load().Browsers
	if i := slices.IndexFunc(browsers, func(browser schema.Browser) bool { return browser.ID == hello.Browser }); i >= 0 {
		return browsers[i].Label
	}
	return hello.Browser
}

package instances

import (
	"fmt"
	"strings"

	"github.com/anyusedev/anybrowser/server/internal/availability"
	"github.com/anyusedev/anybrowser/server/internal/version"
	"github.com/anyusedev/anybrowser/server/internal/wire"
)

const (
	selfUpdatingExtensionVersion = "0.4.0"
	maxNamesInNote               = 10
	updateServer                 = " Ask the user to restart this agent session, which starts the latest server (if anybrowser is installed as a plugin, update the plugin first), then list the tools again."
)

var meanwhile = map[string]string{
	"browser_ask_user":      " Ask in your own window meanwhile.",
	"browser_chat_send":     " Continue in your own window meanwhile.",
	"browser_chat_receive":  " Continue in your own window meanwhile.",
	"browser_name_instance": " They can also name the profile on the extension setup page.",
}

type comparison struct {
	extensionIsNewer bool
	versions         string
	closing          string
	update           string
}

func updateExtension(hello wire.Hello) string {
	if hello.Browser == "safari" {
		return " Ask the user to update anybrowser from the Mac App Store."
	}
	return fmt.Sprintf(" Ask the user to quit and reopen %s, which installs the waiting extension update.", Label(hello))
}

func compare(hello wire.Hello, serverVersion string) comparison {
	extension := fmt.Sprintf("The %s extension is version %s", Label(hello), hello.ExtensionVersion)
	switch {
	case serverVersion == "":
		return comparison{versions: extension, update: updateExtension(hello)}
	case version.IsNewer(hello.ExtensionVersion, serverVersion):
		return comparison{true, fmt.Sprintf("%s, newer than this server (%s)", extension, serverVersion), ",", updateServer}
	case version.IsNewer(serverVersion, hello.ExtensionVersion):
		return comparison{false, fmt.Sprintf("%s, older than this server (%s)", extension, serverVersion), ",", updateExtension(hello)}
	}
	return comparison{versions: extension}
}

func (c comparison) lacking(newer, older string) string {
	verb := older
	if c.extensionIsNewer {
		verb = newer
	}
	return c.versions + c.closing + " and " + verb + " "
}

func MissingTool(hello wire.Hello, tool, serverVersion string) string {
	compared := compare(hello, serverVersion)
	return compared.lacking("no longer has", "does not have") + tool + "." + compared.update + meanwhile[tool]
}

func UnsupportedArguments(hello wire.Hello, tool string, unsupported []string, serverVersion string) string {
	compared := compare(hello, serverVersion)
	them := "it"
	if len(unsupported) > 1 {
		them = "them"
	}
	return fmt.Sprintf(
		"%s%s in %s. Nothing was sent to the browser. Call %s again without %s.%s",
		compared.lacking("no longer supports", "does not support"), ListOf(unsupported), tool, tool, them, compared.update,
	)
}

func GapsNote(hello wire.Hello, serverVersion string) string {
	gaps := availability.GapsOf(hello)
	names := append(gaps.Tools, gaps.Arguments...)
	if len(names) == 0 {
		return ""
	}
	listed := ListOf(names)
	if more := len(names) - maxNamesInNote; more > 0 {
		listed = fmt.Sprintf("%s and %d more that browser_status lists", strings.Join(names[:maxNamesInNote], ", "), more)
	}
	compared := compare(hello, serverVersion)
	return compared.lacking("does not have", "does not have") + listed + ". Everything else works." + compared.update
}

func UpdateNotice(hello wire.Hello) string {
	if hello.Browser == "safari" || !version.IsNewer(selfUpdatingExtensionVersion, hello.ExtensionVersion) {
		return ""
	}
	label := Label(hello)
	return fmt.Sprintf(
		"The %s extension is version %s, which cannot install updates while it is connected to an agent. Tell the user to quit and reopen %s to install the latest version.",
		label, hello.ExtensionVersion, label,
	)
}

func StatusNotice(hello wire.Hello, gaps availability.Gaps, serverVersion string) string {
	if notice := UpdateNotice(hello); notice != "" {
		return notice
	}
	if len(gaps.Tools)+len(gaps.Arguments) == 0 {
		return ""
	}
	compared := compare(hello, serverVersion)
	return compared.versions + "." + compared.update
}

func ListOf(items []string) string {
	if len(items) < 3 {
		return strings.Join(items, " and ")
	}
	last := len(items) - 1
	return strings.Join(items[:last], ", ") + " and " + items[last]
}

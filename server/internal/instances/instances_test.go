package instances

import (
	"testing"

	"github.com/anyusedev/anybrowser/server/internal/wire"
)

func TestDescribe(t *testing.T) {
	for want, hello := range map[string]wire.Hello{
		`"Work" (Chrome, aaaa1111)`: {Browser: "chrome", Label: "Chrome", InstanceID: "aaaa1111", Name: "Work"},
		"cccc3333 (Edge)":           {Browser: "chrome", Label: "Edge", InstanceID: "cccc3333"},
		"unknown (chrome)":          {Browser: "chrome"},
	} {
		if got := Describe(hello); got != want {
			t.Errorf("got %s, want %s", got, want)
		}
	}
}

package schema

import (
	"fmt"
	"regexp"
	"slices"
	"strconv"

	"google.golang.org/protobuf/encoding/protowire"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protoreflect"
	"google.golang.org/protobuf/types/dynamicpb"
)

const lifecycleOption protowire.Number = 50000

type Lifecycle struct {
	Since     string
	RemovedIn string
}

var LifecycleOf = readLifecycle

func readLifecycle(element protoreflect.Descriptor) Lifecycle {
	marked := optionBytes(element.Options().ProtoReflect().GetUnknown(), lifecycleOption)
	if marked == nil {
		return Lifecycle{}
	}
	marks := dynamicpb.NewMessage(Message("anybrowser.lifecycle.v1.Lifecycle"))
	if err := proto.Unmarshal(marked, marks); err != nil {
		panic(fmt.Errorf("read the lifecycle of %s: %w", element.FullName(), err))
	}
	text := func(name protoreflect.Name) string {
		return marks.Get(marks.Descriptor().Fields().ByName(name)).String()
	}
	return Lifecycle{Since: text("since"), RemovedIn: text("removed_in")}
}

func optionBytes(options []byte, wanted protowire.Number) []byte {
	for len(options) > 0 {
		number, _, size := protowire.ConsumeField(options)
		if size < 0 {
			return nil
		}
		if number == wanted {
			_, _, tag := protowire.ConsumeTag(options)
			value, _ := protowire.ConsumeBytes(options[tag:size])
			return value
		}
		options = options[size:]
	}
	return nil
}

var releaseNumber = regexp.MustCompile(`^(\d+)\.(\d+)\.(\d+)$`)

func releaseOf(version string) []int {
	match := releaseNumber.FindStringSubmatch(version)
	if match == nil {
		return nil
	}
	parts := make([]int, 3)
	for i := range parts {
		parts[i], _ = strconv.Atoi(match[i+1])
	}
	return parts
}

func LaterRelease(a, b string) string {
	first, second := releaseOf(a), releaseOf(b)
	if first != nil && second != nil && slices.Compare(first, second) < 0 {
		return b
	}
	return a
}

func IsInRelease(element protoreflect.Descriptor, version string) bool {
	lifecycle := LifecycleOf(element)
	if lifecycle == (Lifecycle{}) {
		return true
	}
	release := releaseOf(version)
	if release == nil {
		return true
	}
	since, removedIn := releaseOf(lifecycle.Since), releaseOf(lifecycle.RemovedIn)
	return (since == nil || slices.Compare(release, since) >= 0) && (removedIn == nil || slices.Compare(release, removedIn) < 0)
}

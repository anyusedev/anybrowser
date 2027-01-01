package version

import (
	"regexp"
	"slices"
	"strconv"
	"strings"
)

var numbers = regexp.MustCompile(`^v?(\d+)\.(\d+)\.(\d+)`)

func parse(version string) []int {
	match := numbers.FindStringSubmatch(strings.TrimSpace(version))
	if match == nil {
		return nil
	}
	parts := make([]int, 3)
	for i := range parts {
		parts[i], _ = strconv.Atoi(match[i+1])
	}
	return parts
}

func IsNewer(candidate, current string) bool {
	a, b := parse(candidate), parse(current)
	return a != nil && b != nil && slices.Compare(a, b) > 0
}

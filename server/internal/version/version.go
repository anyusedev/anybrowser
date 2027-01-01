package version

import (
	"regexp"
	"slices"
	"strconv"
	"strings"
)

var numbers = regexp.MustCompile(`^v?(\d+)\.(\d+)\.(\d+)`)

var release = regexp.MustCompile(`^(0|[1-9]\d{0,8})(\.(0|[1-9]\d{0,8})){2}$`)

func IsRelease(version string) bool { return release.MatchString(version) }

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

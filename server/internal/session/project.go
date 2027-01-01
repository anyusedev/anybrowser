package session

import (
	"context"
	"net/url"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/anyusedev/anybrowser/server/internal/wire"
)

const rootsTimeout = 5 * time.Second

func ProjectFromPath(path, home string) *wire.AgentProject {
	if path == "" || path == home || filepath.Dir(path) == path {
		return nil
	}
	return &wire.AgentProject{Name: filepath.Base(path), Path: path}
}

func pathFromURI(uri string) string {
	parsed, err := url.Parse(uri)
	if err != nil || parsed.Scheme != "file" {
		return ""
	}
	if runtime.GOOS == "windows" {
		if parsed.Host != "" && parsed.Host != "localhost" {
			return filepath.FromSlash("//" + parsed.Host + parsed.Path)
		}
		return filepath.FromSlash(strings.TrimPrefix(parsed.Path, "/"))
	}
	if parsed.Host != "" && parsed.Host != "localhost" {
		return ""
	}
	return parsed.Path
}

func projectFromRoots(roots []*mcp.Root, home string) *wire.AgentProject {
	for _, root := range roots {
		if project := ProjectFromPath(pathFromURI(root.URI), home); project != nil {
			if root.Name != "" {
				project.Name = root.Name
			}
			return project
		}
	}
	return nil
}

func (s *Server) refreshProject(connection *mcp.ServerSession) {
	capabilities := connection.InitializeParams().Capabilities
	if capabilities == nil || capabilities.RootsV2 == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), rootsTimeout)
	defer cancel()
	listed, err := connection.ListRoots(ctx, nil)
	if err != nil {
		return
	}
	project := projectFromRoots(listed.Roots, s.options.Home)
	if project == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if joined := s.find(connection); joined != nil {
		joined.identity.Project = project
		s.announce()
	}
}

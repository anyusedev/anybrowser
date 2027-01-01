package versionstest

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"crypto/sha512"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path"
	"runtime"
	"strings"
	"testing"

	"github.com/anyusedev/anybrowser/server/internal/versions"
)

type Release struct {
	Version   string
	Program   []byte
	Integrity string
}

func pack(t *testing.T, program []byte) []byte {
	t.Helper()
	var archive bytes.Buffer
	zipped := gzip.NewWriter(&archive)
	files := tar.NewWriter(zipped)
	name := "package/bin/anybrowser"
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	for _, file := range []struct {
		name    string
		content []byte
	}{{"package/package.json", []byte("{}")}, {name, program}, {"package/LICENSE", []byte("free")}} {
		if err := files.WriteHeader(&tar.Header{Name: file.name, Mode: 0o644, Size: int64(len(file.content)), Typeflag: tar.TypeReg}); err != nil {
			t.Fatal(err)
		}
		if _, err := files.Write(file.content); err != nil {
			t.Fatal(err)
		}
	}
	if err := files.Close(); err != nil {
		t.Fatal(err)
	}
	if err := zipped.Close(); err != nil {
		t.Fatal(err)
	}
	return archive.Bytes()
}

func Serve(t *testing.T, name string, latest Release) versions.Registry {
	t.Helper()
	archive := pack(t, latest.Program)
	if latest.Integrity == "" {
		sum := sha512.Sum512(archive)
		latest.Integrity = "sha512-" + base64.StdEncoding.EncodeToString(sum[:])
	}
	var address string
	registry := httptest.NewServer(http.HandlerFunc(func(answer http.ResponseWriter, request *http.Request) {
		switch strings.TrimPrefix(request.URL.Path, "/") {
		case path.Join(name, "latest"):
			_ = json.NewEncoder(answer).Encode(map[string]string{"version": latest.Version})
		case path.Join(versions.PlatformPackage(name), latest.Version):
			_ = json.NewEncoder(answer).Encode(map[string]any{
				"version": latest.Version, "dist": map[string]string{"tarball": address + "/download.tgz", "integrity": latest.Integrity},
			})
		case "download.tgz":
			_, _ = answer.Write(archive)
		default:
			http.NotFound(answer, request)
		}
	}))
	t.Cleanup(registry.Close)
	address = registry.URL
	return versions.Registry{URL: registry.URL + "/", Package: name}
}

package versions

import (
	"archive/tar"
	"cmp"
	"compress/gzip"
	"context"
	"crypto/sha512"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"runtime"
	"slices"
	"strings"
	"time"

	"github.com/anyusedev/anybrowser/server/internal/version"
)

const (
	defaultRegistry = "https://registry.npmjs.org/"
	answerTimeout   = 15 * time.Second
	downloadTimeout = 10 * time.Minute
	maxAnswer       = 1 << 20
	maxDownload     = 100 << 20
)

type Registry struct {
	URL     string
	Package string
}

type published struct {
	Version string `json:"version"`
	Dist    struct {
		Tarball   string `json:"tarball"`
		Integrity string `json:"integrity"`
	} `json:"dist"`
}

func RegistryURL() string {
	return strings.TrimRight(cmp.Or(os.Getenv("npm_config_registry"), os.Getenv("NPM_CONFIG_REGISTRY"), defaultRegistry), "/") + "/"
}

func PlatformPackage(base string) string {
	system := runtime.GOOS
	if system == "windows" {
		system = "win32"
	}
	architecture := runtime.GOARCH
	if architecture == "amd64" {
		architecture = "x64"
	}
	return fmt.Sprintf("%s-%s-%s", base, system, architecture)
}

func get(ctx context.Context, address string, limit int64, read func(io.Reader) error) error {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return err
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("%s answered %s", address, response.Status)
	}
	return read(io.LimitReader(response.Body, limit))
}

func (r Registry) describe(ctx context.Context, name, release string) (published, error) {
	ctx, cancel := context.WithTimeout(ctx, answerTimeout)
	defer cancel()
	var found published
	err := get(ctx, r.URL+name+"/"+release, maxAnswer, func(body io.Reader) error { return json.NewDecoder(body).Decode(&found) })
	if err == nil && !version.IsRelease(found.Version) {
		err = fmt.Errorf("the registry lists %s %q", name, found.Version)
	}
	return found, err
}

func (r Registry) Update(ctx context.Context, store Store, current string) (string, error) {
	latest, err := r.describe(ctx, r.Package, "latest")
	if err != nil || !version.IsNewer(latest.Version, current) || store.IsBad(latest.Version) {
		return "", err
	}
	if store.has(latest.Version) {
		return latest.Version, nil
	}
	binary, err := r.describe(ctx, PlatformPackage(r.Package), latest.Version)
	if err != nil {
		return "", err
	}
	ctx, cancel := context.WithTimeout(ctx, downloadTimeout)
	defer cancel()
	_, err = store.install(latest.Version, func(target io.Writer) error {
		return get(ctx, binary.Dist.Tarball, maxDownload, func(body io.Reader) error { return unpack(body, binary.Dist.Integrity, target) })
	})
	if err != nil {
		return "", err
	}
	return latest.Version, nil
}

func unpack(download io.Reader, integrity string, target io.Writer) error {
	hash := sha512.New()
	hashed := io.TeeReader(download, hash)
	if err := extract(hashed, target); err != nil {
		return err
	}
	if _, err := io.Copy(io.Discard, hashed); err != nil {
		return err
	}
	if got := "sha512-" + base64.StdEncoding.EncodeToString(hash.Sum(nil)); !slices.Contains(strings.Fields(integrity), got) {
		return errors.New("the download does not match the checksum in the registry")
	}
	return nil
}

func extract(archive io.Reader, target io.Writer) error {
	unzipped, err := gzip.NewReader(archive)
	if err != nil {
		return err
	}
	files := tar.NewReader(unzipped)
	for {
		header, err := files.Next()
		if errors.Is(err, io.EOF) {
			return errors.New("the download holds no program")
		}
		if err != nil {
			return err
		}
		if header.Typeflag == tar.TypeReg && header.Name == "package/bin/"+executableName() {
			_, err := io.Copy(target, io.LimitReader(files, maxDownload))
			return err
		}
	}
}

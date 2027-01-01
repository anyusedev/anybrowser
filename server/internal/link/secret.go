package link

import (
	"crypto/rand"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
)

const secretFile = "secret"

func (e Endpoint) Secret() (string, error) {
	path := filepath.Join(e.Dir, secretFile)
	secret, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		if err = e.createSecret(path); err == nil {
			secret, err = os.ReadFile(path)
		}
	}
	return string(secret), err
}

func (e Endpoint) createSecret(path string) error {
	if err := e.Prepare(); err != nil {
		return err
	}
	draft := path + "-" + rand.Text()
	defer os.Remove(draft)
	if err := os.WriteFile(draft, []byte(rand.Text()+rand.Text()), 0o600); err != nil {
		return err
	}
	if err := os.Link(draft, path); err != nil && !errors.Is(err, fs.ErrExist) {
		return err
	}
	return nil
}

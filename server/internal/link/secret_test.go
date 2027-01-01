package link

import (
	"os"
	"path/filepath"
	"sync"
	"testing"
)

func TestEveryoneReadsTheSameSecret(t *testing.T) {
	endpoint := Endpoint{Dir: filepath.Join(t.TempDir(), "new")}
	secrets := make([]string, 8)
	var readers sync.WaitGroup
	for i := range secrets {
		readers.Go(func() {
			secret, err := endpoint.Secret()
			if err != nil {
				t.Error(err)
			}
			secrets[i] = secret
		})
	}
	readers.Wait()
	for _, secret := range secrets {
		if len(secret) < 32 || secret != secrets[0] {
			t.Errorf("got %q and %q", secret, secrets[0])
		}
	}
	if files, _ := os.ReadDir(endpoint.Dir); len(files) != 1 {
		t.Errorf("got %v", files)
	}
}

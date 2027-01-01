package bridge

import (
	"fmt"
	"testing"

	"github.com/coder/websocket"

	"github.com/anyusedev/anybrowser/server/internal/wire"
)

func TestKeepsTheOrderOfCallsFromAnotherSession(t *testing.T) {
	const calls = 60
	host := startBridge(t, nil)
	extension := connectExtension(t, host, chrome(), nil)
	conn, err := dial(t, host.Status().Port, relayPath, "")
	if err != nil {
		t.Fatal(err)
	}
	for i := range calls {
		frame, err := wire.EncodeForHost(wire.RelayRequest{Request: wire.Request{ID: fmt.Sprint(i), Method: "tabs.close", Params: fmt.Appendf(nil, `{"tabIds":[%d]}`, i)}, Browser: "chrome"})
		if err != nil {
			t.Fatal(err)
		}
		if err := conn.Write(t.Context(), websocket.MessageText, frame.Data); err != nil {
			t.Fatal(err)
		}
	}
	eventually(t, "every call arrives", func() bool { return len(extension.ofType("request")) == calls })
	for i, request := range extension.ofType("request") {
		if want := fmt.Sprintf(`{"tabIds":[%d]}`, i); string(request.Params) != want {
			t.Fatalf("request %d was %s", i, request.Params)
		}
	}
}

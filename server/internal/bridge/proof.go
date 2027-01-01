package bridge

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"

	"github.com/anyusedev/anybrowser/server/internal/wire"
)

const challengeHeader = "X-Anybrowser-Challenge"

func proofOf(secret string, port int, challenge string) string {
	hash := hmac.New(sha256.New, []byte(secret))
	fmt.Fprintf(hash, "%d:%s", port, challenge)
	return hex.EncodeToString(hash.Sum(nil))
}

func (b *Bridge) prove(to *socket, challenge string) {
	if b.options.Secret == "" || challenge == "" {
		return
	}
	frame, err := wire.EncodeForHost(wire.RelayProof{Proof: proofOf(b.options.Secret, b.port, challenge)})
	if err != nil {
		b.logf("Could not prove an agent session: %v", err)
		return
	}
	to.send(frame)
}

func (b *Bridge) checkProof(from *relay, proof string) {
	if b.options.Secret != "" && hmac.Equal([]byte(proof), []byte(proofOf(b.options.Secret, b.port, from.challenge))) {
		from.proven = true
	}
}

func (b *Bridge) noteUnproven(from *relay, agent wire.AgentInfo) {
	if b.options.Secret != "" && !from.proven && from.agent == nil {
		b.logf("The agent session with server %s did not prove that it runs as this user. A later version will refuse it.", agent.ServerVersion)
	}
}

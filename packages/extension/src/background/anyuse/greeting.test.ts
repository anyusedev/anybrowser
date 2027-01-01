import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import example from '../../../../../proto/examples/anyuse-greeting.json' with { type: 'json' };
import { base64url, greet } from './greeting.ts';

class FakeSocket extends EventTarget {
  sent: string[] = [];
  send = (text: string) => void this.sent.push(text);
  receive = (data: unknown) => this.dispatchEvent(new MessageEvent('message', { data }));
}

const nonceBytes = Uint8Array.from(Buffer.from(example.auth.nonce, 'base64url'));
const sign = vi.fn(async () => example.auth.signature);
const identify = async () => ({ deviceId: example.auth.deviceId, sign });
const start = (socket: FakeSocket) => greet(socket as unknown as WebSocket, example.host, identify);

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
    (array as unknown as Uint8Array).set(nonceBytes);
    return array;
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('greet', () => {
  it('follows the example in the contract', async () => {
    const socket = new FakeSocket();
    const greeting = start(socket);
    socket.receive(JSON.stringify(example.challenge));
    await vi.waitFor(() => expect(socket.sent).toHaveLength(1));
    expect(sign).toHaveBeenCalledWith(example.signedText);
    expect(JSON.parse(socket.sent[0]!)).toEqual(example.auth);
    socket.receive(JSON.stringify(example.welcome));
    expect(await greeting).toEqual({ name: 'Work' });
  });

  it.each([['not JSON'], [new ArrayBuffer(4)], ['{"type":"challenge","nonce":"short"}'], ['{"type":"welcome","name":"Work"}']])('signs nothing after %j', async (first) => {
    sign.mockClear();
    const socket = new FakeSocket();
    const greeting = expect(start(socket)).rejects.toThrow();
    socket.receive(first);
    await greeting;
    expect(sign).not.toHaveBeenCalled();
    expect(socket.sent).toEqual([]);
  });

  it('gives up when the server says nothing', async () => {
    const greeting = expect(start(new FakeSocket())).rejects.toThrow('did not finish');
    await vi.advanceTimersByTimeAsync(15_000);
    await greeting;
  });

  it('gives up when the connection closes', async () => {
    const socket = new FakeSocket();
    const greeting = expect(start(socket)).rejects.toThrow('closed');
    socket.dispatchEvent(new Event('close'));
    await greeting;
  });
});

it('writes base64url without padding', () => {
  expect(base64url(new Uint8Array([251, 255, 190, 1]))).toBe('-_--AQ');
});

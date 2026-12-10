// A message link between pages of the same origin in one browser (tabs, windows, frames)
// over BroadcastChannel: enough to play a RollbackSession between two tabs while
// developing, or on one machine. For play across machines, give RollbackSession's `send`
// and `receive` to your own transport (WebRTC data channel, WebSocket relay...).
//
//   const link = broadcastLink('my-game', (m) => session.receive(m));
//   new RollbackSession({ ..., send: link.send });
//
// Messages are structured-cloned, so they must be plain data (RollbackMessage is).
type BroadcastLike = {
  postMessage(message: unknown): void;
  close(): void;
  onmessage: ((event: { data: unknown }) => void) | null;
};
type BroadcastLink<Message> = { send(message: Message): void; close(): void };

function broadcastLink<Message>(
  name: string,
  onMessage: (message: Message) => void,
  open: (name: string) => BroadcastLike = (n) =>
    new (
      globalThis as unknown as { BroadcastChannel: new (n: string) => BroadcastLike }
    ).BroadcastChannel(n),
): BroadcastLink<Message> {
  const channel = open(name);
  let closed = false;
  channel.onmessage = (e) => {
    if (closed) return;
    try {
      onMessage(e.data as Message);
    } catch (error) {
      console.warn('broadcastLink: message refused', error); // a bad message must not stop play
    }
  };
  return {
    send: (message) => {
      if (!closed) channel.postMessage(message);
    },
    close: () => {
      closed = true;
      channel.onmessage = null;
      channel.close();
    },
  };
}

export { broadcastLink, BroadcastLink, BroadcastLike };

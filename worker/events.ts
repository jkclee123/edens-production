// Only authenticated Worker requests reach this object. No record data travels on the socket.
export class CrewEvents implements DurableObject {
  constructor(private readonly state: DurableObjectState) {}

  async fetch(request: Request) {
    if (request.method === "POST") {
      for (const socket of this.state.getWebSockets()) {
        try {
          if (Number(socket.deserializeAttachment()) <= Date.now())
            socket.close(1008, "Expired");
          else socket.send("changed");
        } catch {
          /* Disconnected devices refetch on reconnect. */
        }
      }
      return new Response(null, { status: 204 });
    }
    if (request.headers.get("Upgrade") !== "websocket")
      return new Response(null, { status: 426 });
    const pair = new WebSocketPair();
    this.state.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment(Number(request.headers.get("X-Expires")));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
  webSocketMessage(socket: WebSocket) {
    socket.close(1008, "Read only");
  }
  webSocketClose(socket: WebSocket) {
    socket.close(1000);
  }
}

import {
  OnGatewayConnection,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { SessionSummary } from '@wa-gateway/shared';

@WebSocketGateway({
  cors: {
    origin: (origin, callback) => {
      callback(null, true);
    },
    credentials: true,
  },
})
export class EventsGateway implements OnGatewayConnection {
  private readonly logger = new Logger(EventsGateway.name);

  @WebSocketServer()
  server: Server;

  constructor(private readonly jwtService: JwtService) {}

  handleConnection(client: Socket) {
    try {
      const token =
        (client.handshake.auth?.token as string) ||
        (client.handshake.headers?.authorization || '').replace(/^Bearer\s+/i, '');

      if (!token) {
        client.disconnect(true);
        return;
      }

      this.jwtService.verify(token);
      this.logger.debug(`Admin WebSocket connected: ${client.id}`);
    } catch {
      client.disconnect(true);
    }
  }

  emitSessionUpdate(session: Partial<SessionSummary> & { sessionId: string }) {
    if (this.server) {
      this.server.emit('session:update', session);
    }
  }

  emitMessageUpdate(payload: Record<string, unknown>) {
    if (this.server) {
      this.server.emit('message:update', payload);
    }
  }
}

/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Socket } from 'socket.io-client';
import { api } from '../services/api';
import { createSocket, type RealtimeEvents } from '../services/socket';
import { useAuth } from './AuthContext';

type SocketContextValue = {
  socket: Socket<RealtimeEvents> | null;
  isConnected: boolean;
  subscribeConversation: (conversationId: string, onAck?: (ok: boolean) => void) => () => void;
};

const SocketContext = createContext<SocketContextValue | null>(null);

export function SocketProvider({ children }: { children: ReactNode }) {
  const { token, handleSessionExpired } = useAuth();
  const [connectedSocket, setConnectedSocket] = useState<Socket<RealtimeEvents> | null>(null);

  const socket = useMemo(() => (token ? createSocket(token) : null), [token]);

  useEffect(() => {
    if (!socket) return;

    let active = true;

    const onConnect = () => {
      if (active) setConnectedSocket(socket);
    };
    const onDisconnect = () => {
      if (active) setConnectedSocket((current) => (current === socket ? null : current));
    };
    const onConnectError = (socketError: Error) => {
      if (!active) return;
      setConnectedSocket((current) => (current === socket ? null : current));
      if (/unauthorized|expired|token|auth/i.test(socketError.message)) {
        void api.refreshAccessToken().then((nextToken) => {
          if (!active) return;
          if (!nextToken) {
            handleSessionExpired();
          }
        });
      }
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onConnectError);

    return () => {
      active = false;
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onConnectError);
      socket.disconnect();
    };
  }, [socket, handleSessionExpired]);

  const isConnected = Boolean(socket && connectedSocket === socket);

  const subscribeConversation = useCallback(
    (conversationId: string, onAck?: (ok: boolean) => void) => {
      if (!socket || !conversationId) {
        onAck?.(false);
        return () => {};
      }

      const emitSubscribe = () => {
        socket.emit(
          'subscribe',
          { resource: 'conversation', resourceId: conversationId },
          (ack?: { ok?: boolean }) => {
            onAck?.(Boolean(ack?.ok));
          },
        );
      };

      if (socket.connected) {
        emitSubscribe();
      }
      socket.on('connect', emitSubscribe);

      return () => {
        socket.off('connect', emitSubscribe);
        socket.emit('unsubscribe', { resource: 'conversation', resourceId: conversationId });
      };
    },
    [socket],
  );

  return (
    <SocketContext.Provider value={{ socket, isConnected, subscribeConversation }}>
      {children}
    </SocketContext.Provider>
  );
}

export function useSocket(): SocketContextValue {
  const ctx = useContext(SocketContext);
  if (!ctx) {
    throw new Error('useSocket must be used inside SocketProvider');
  }
  return ctx;
}

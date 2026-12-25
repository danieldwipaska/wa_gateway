import { io, Socket } from 'socket.io-client';

const TOKEN_KEY = 'wa_gateway_admin_token';

const DEFAULT_API_URL = import.meta.env.PROD
  ? typeof window !== 'undefined'
    ? window.location.origin
    : ''
  : 'http://localhost:4000';

export const API_BASE_URL = (
  import.meta.env.VITE_API_URL?.trim() || DEFAULT_API_URL
).replace(/\/+$/, '');

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401) {
    setToken(null);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      Array.isArray(data?.message)
        ? data.message.join(', ')
        : data?.message || data?.error || `Request failed (${res.status})`;
    throw new Error(message);
  }

  return data as T;
}

export function createGatewaySocket(): Socket | null {
  const token = getToken();
  if (!token) return null;
  return io(API_BASE_URL, {
    auth: { token },
    transports: ['websocket', 'polling'],
  });
}

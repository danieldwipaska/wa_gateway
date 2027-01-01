import { describe, expect, it, vi } from 'vitest';
import {
  BaileysAdapter,
  computeAntiBanDelayMs,
  extractMessageTimestampSeconds,
  isStaleInboundTimestamp,
} from '../src/modules/sessions/providers/baileys.adapter';

describe('BaileysAdapter anti-ban & inbound filtering helpers', () => {
  it('extracts message timestamps from seconds, milliseconds, strings, and Long objects', () => {
    expect(extractMessageTimestampSeconds(1700000000)).toBe(1700000000);
    expect(extractMessageTimestampSeconds(1700000000123)).toBe(1700000000);
    expect(extractMessageTimestampSeconds('1700000050')).toBe(1700000050);
    expect(extractMessageTimestampSeconds({ toNumber: () => 1700000100 })).toBe(
      1700000100,
    );
    expect(extractMessageTimestampSeconds({ low: 1700000200 })).toBe(
      1700000200,
    );
    expect(extractMessageTimestampSeconds(undefined)).toBe(0);
  });

  it('detects stale inbound timestamps beyond maxAgeSeconds', () => {
    const now = 1700001000;
    expect(isStaleInboundTimestamp(now - 30, now, 180)).toBe(false);
    expect(isStaleInboundTimestamp(now - 180, now, 180)).toBe(false);
    expect(isStaleInboundTimestamp(now - 181, now, 180)).toBe(true);
    expect(isStaleInboundTimestamp(0, now, 180)).toBe(false);
  });

  it('enforces a safe minimum anti-ban delay even if config specifies 0', () => {
    for (let i = 0; i < 20; i++) {
      const d = computeAntiBanDelayMs({
        minDelayMs: 0,
        maxDelayMs: 0,
        simulateTyping: false,
      });
      expect(d).toBeGreaterThanOrEqual(1000);
      expect(d).toBeLessThanOrEqual(15000);
    }
  });

  it('serializes concurrent sendMessage calls on the same session with delay even if simulateTyping is false', async () => {
    const adapter = new BaileysAdapter();
    const callTimes: number[] = [];
    const sendMessageMock = vi.fn(async () => {
      callTimes.push(Date.now());
      return { key: { id: `msg_${callTimes.length}` } };
    });
    const sendPresenceUpdateMock = vi.fn(async () => undefined);

    // Inject mock connected instance
    (
      adapter as unknown as {
        instances: Map<string, Record<string, unknown>>;
      }
    ).instances.set('test-session', {
      status: 'connected',
      sock: {
        sendMessage: sendMessageMock,
        sendPresenceUpdate: sendPresenceUpdateMock,
      },
      qrCodeDataUrl: '',
      pairingCode: '',
      reconnectAttempts: 0,
      reconnectTimer: null,
      manualStop: false,
      credsSaveChain: Promise.resolve(),
    });

    await Promise.all([
      adapter.sendMessage('test-session', {
        to: '6281234567890',
        type: 'text',
        text: 'First',
        antiBan: {
          maxMessagesPerMinute: 20,
          minDelayMs: 1000,
          maxDelayMs: 1050,
          simulateTyping: false,
          autoPauseOnDisconnect: true,
          otpTtlSeconds: 120,
        },
      }),
      adapter.sendMessage('test-session', {
        to: '6281234567890',
        type: 'text',
        text: 'Second',
        antiBan: {
          maxMessagesPerMinute: 20,
          minDelayMs: 1000,
          maxDelayMs: 1050,
          simulateTyping: false,
          autoPauseOnDisconnect: true,
          otpTtlSeconds: 120,
        },
      }),
    ]);

    expect(sendMessageMock).toHaveBeenCalledTimes(2);
    expect(sendPresenceUpdateMock).not.toHaveBeenCalled();
    expect(callTimes[1] - callTimes[0]).toBeGreaterThanOrEqual(950);
  });
});

import { describe, expect, it } from 'vitest';
import {
  decryptSecret,
  encryptSecret,
  signWebhookPayload,
  verifyWebhookSignature,
} from '../src/common/crypto.util';
import { normalizePhoneNumber, toBaileysJid } from '../src/common/phone.util';

describe('crypto & webhook signing utilities', () => {
  it('encrypts and decrypts secrets with AES-256-GCM and random IV', () => {
    const plain = 'EAAGm0PX4ZCpsBA...meta-secret-token';
    const enc1 = encryptSecret(plain);
    const enc2 = encryptSecret(plain);

    expect(enc1).toMatch(/^enc:v1:/);
    expect(enc1).not.toBe(enc2);
    expect(enc1).not.toContain(plain);
    expect(decryptSecret(enc1)).toBe(plain);
  });

  it('signs and verifies HMAC-SHA256 webhooks and rejects tampered/expired payloads', () => {
    const secret = 'whsec_test_secret_12345';
    const body = JSON.stringify({ event: 'message.inbound', text: 'hello' });
    const nowSec = Math.floor(Date.now() / 1000);

    const header = signWebhookPayload(body, secret, nowSec);
    expect(verifyWebhookSignature(body, header, secret)).toBe(true);
    expect(verifyWebhookSignature(`${body} `, header, secret)).toBe(false);
    expect(verifyWebhookSignature(body, header, 'wrong_secret')).toBe(false);

    const expiredHeader = signWebhookPayload(body, secret, nowSec - 600);
    expect(verifyWebhookSignature(body, expiredHeader, secret, 300)).toBe(false);
  });
});

describe('phone number normalization', () => {
  it('normalizes Indonesian and international numbers into E.164 digits & Baileys JIDs', () => {
    expect(normalizePhoneNumber('0812-3456-7890')).toBe('6281234567890');
    expect(normalizePhoneNumber('+62 812 3456 7890')).toBe('6281234567890');
    expect(normalizePhoneNumber('6281234567890@s.whatsapp.net')).toBe(
      '6281234567890',
    );
    expect(toBaileysJid('081234567890')).toBe('6281234567890@s.whatsapp.net');
    expect(toBaileysJid('120363025@g.us')).toBe('120363025@g.us');
    expect(normalizePhoneNumber('210582347239659@lid')).toBe(
      '210582347239659@lid',
    );
    expect(toBaileysJid('210582347239659@lid')).toBe('210582347239659@lid');
  });
});

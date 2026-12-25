import { AntiBanConfig, MessageType } from '@wa-gateway/shared';

export interface WhatsAppSendInput {
  to: string;
  type: MessageType;
  text?: string;
  mediaUrl?: string;
  mediaBase64?: string;
  mimetype?: string;
  filename?: string;
  caption?: string;
  templateName?: string;
  templateLanguage?: string;
  templateComponents?: Record<string, unknown>[];
  antiBan?: AntiBanConfig;
}

export interface WhatsAppSendResult {
  providerMessageId: string;
  raw?: Record<string, unknown>;
}

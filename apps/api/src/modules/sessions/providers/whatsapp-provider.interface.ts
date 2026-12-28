import { AntiBanConfig, MessageType } from '@wa-gateway/shared';

export interface InteractiveButtonInput {
  id: string;
  text: string;
  description?: string;
}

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
  buttons?: InteractiveButtonInput[];
  footer?: string;
  disableLinkPreview?: boolean;
  antiBan?: AntiBanConfig;
}

export interface WhatsAppSendResult {
  providerMessageId: string;
  raw?: Record<string, unknown>;
}

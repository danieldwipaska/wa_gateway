import { Injectable } from '@nestjs/common';
import { normalizePhoneNumber } from '../../../common/phone.util';
import {
  WhatsAppSendInput,
  WhatsAppSendResult,
} from './whatsapp-provider.interface';

export interface MetaCloudCredentials {
  phoneNumberId: string;
  accessToken: string;
}

@Injectable()
export class MetaCloudAdapter {
  private getBaseUrl(): string {
    const version = process.env.META_GRAPH_API_VERSION?.trim() || 'v21.0';
    return `https://graph.facebook.com/${version}`;
  }

  async testConnection(creds: MetaCloudCredentials): Promise<{
    verifiedName: string;
    displayPhoneNumber: string;
  }> {
    if (!creds.phoneNumberId || !creds.accessToken) {
      throw new Error('Meta Phone Number ID and Access Token are required');
    }

    const url = `${this.getBaseUrl()}/${encodeURIComponent(creds.phoneNumberId)}?fields=verified_name,display_phone_number`;
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${creds.accessToken}` },
      signal: AbortSignal.timeout(10_000),
    });

    const data = (await response.json().catch(() => ({}))) as {
      verified_name?: string;
      display_phone_number?: string;
      error?: { message?: string };
    };

    if (!response.ok) {
      throw new Error(
        data.error?.message || `Meta Graph API error (HTTP ${response.status})`,
      );
    }

    return {
      verifiedName: data.verified_name || '',
      displayPhoneNumber: data.display_phone_number || '',
    };
  }

  async sendMessage(
    creds: MetaCloudCredentials,
    input: WhatsAppSendInput,
  ): Promise<WhatsAppSendResult> {
    if (!creds.phoneNumberId || !creds.accessToken) {
      throw new Error('Meta Cloud API credentials are not configured');
    }

    const to = normalizePhoneNumber(input.to);
    const url = `${this.getBaseUrl()}/${encodeURIComponent(creds.phoneNumberId)}/messages`;

    let bodyPayload: Record<string, unknown>;

    if (input.type === 'text') {
      bodyPayload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'text',
        text: { body: input.text || '' },
      };
    } else if (input.type === 'image') {
      if (!input.mediaUrl) {
        throw new Error('Meta Cloud API image messages require mediaUrl');
      }
      bodyPayload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'image',
        image: {
          link: input.mediaUrl,
          caption: input.caption || input.text || undefined,
        },
      };
    } else if (input.type === 'document') {
      if (!input.mediaUrl) {
        throw new Error('Meta Cloud API document messages require mediaUrl');
      }
      bodyPayload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'document',
        document: {
          link: input.mediaUrl,
          filename: input.filename || 'document.pdf',
          caption: input.caption || undefined,
        },
      };
    } else if (input.type === 'template') {
      if (!input.templateName) {
        throw new Error('templateName is required for Meta Cloud template messages');
      }
      bodyPayload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'template',
        template: {
          name: input.templateName,
          language: { code: input.templateLanguage || 'id' },
          components: input.templateComponents || [],
        },
      };
    } else {
      throw new Error(`Unsupported message type: ${input.type}`);
    }

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(bodyPayload),
      signal: AbortSignal.timeout(15_000),
    });

    const data = (await response.json().catch(() => ({}))) as {
      messages?: Array<{ id: string }>;
      error?: { message?: string };
    };

    if (!response.ok) {
      throw new Error(
        data.error?.message || `Meta Cloud API send failed (HTTP ${response.status})`,
      );
    }

    return {
      providerMessageId: data.messages?.[0]?.id || `meta_${Date.now()}`,
      raw: data as unknown as Record<string, unknown>,
    };
  }
}

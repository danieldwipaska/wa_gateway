import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ApiKeyScope, ALL_API_KEY_SCOPES } from '@wa-gateway/shared';
import { ApiKey, ApiKeyDocument } from '../../schemas/api-key.schema';
import { generatePrefixedToken, sha256Hex } from '../../common/crypto.util';

export interface CreateApiKeyInput {
  name: string;
  allowedSessionIds?: string[];
  scopes?: ApiKeyScope[];
  rateLimitPerMinute?: number;
}

@Injectable()
export class ApiKeysService {
  constructor(
    @InjectModel(ApiKey.name)
    private readonly apiKeyModel: Model<ApiKeyDocument>,
  ) {}

  async list() {
    const docs = await this.apiKeyModel
      .find()
      .select('-keyHash')
      .sort({ createdAt: -1 })
      .lean();
    return docs;
  }

  async create(input: CreateApiKeyInput) {
    const rawKey = generatePrefixedToken('wag_live_', 24);
    const prefix = rawKey.slice(0, 14);
    const keyHash = sha256Hex(rawKey);

    const validScopes = (input.scopes || ['messages:send', 'messages:read']).filter(
      (s): s is ApiKeyScope => ALL_API_KEY_SCOPES.includes(s),
    );

    const doc = await this.apiKeyModel.create({
      name: input.name.trim(),
      prefix,
      keyHash,
      allowedSessionIds: (input.allowedSessionIds || [])
        .map((s) => s.trim())
        .filter(Boolean),
      scopes: validScopes.length ? validScopes : ['messages:send', 'messages:read'],
      rateLimitPerMinute: Math.max(1, Math.min(1000, input.rateLimitPerMinute || 60)),
      isActive: true,
    });

    const sanitized = doc.toObject() as unknown as Record<string, unknown>;
    delete sanitized.keyHash;

    return {
      apiKey: sanitized,
      // Plaintext key returned ONCE at creation time
      plainKey: rawKey,
    };
  }

  async toggleActive(id: string, isActive: boolean) {
    const updated = await this.apiKeyModel
      .findByIdAndUpdate(id, { $set: { isActive } }, { new: true })
      .select('-keyHash')
      .lean();
    if (!updated) throw new NotFoundException('API key not found');
    return updated;
  }

  async remove(id: string) {
    const res = await this.apiKeyModel.deleteOne({ _id: id });
    if (res.deletedCount === 0) throw new NotFoundException('API key not found');
    return { deleted: true };
  }
}

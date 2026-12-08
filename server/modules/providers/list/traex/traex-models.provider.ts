import { readFile } from 'node:fs/promises';

import TOML from '@iarna/toml';

import { readTraexCli, traexConfigPath } from '@/modules/providers/list/traex/traex-cli.js';
import type { IProviderModels } from '@/shared/interfaces.js';
import type { ProviderCurrentActiveModel, ProviderModelsDefinition } from '@/shared/types.js';
import { buildDefaultProviderCurrentActiveModel, readObjectRecord, readOptionalString } from '@/shared/utils.js';

const CATALOG_TTL_MS = 60_000;

/** Supplies the provider registry with the signed-in traex CLI's model catalog. */
export class TraexModelsProvider implements IProviderModels {
  private cachedCatalog?: { expiresAt: number; models: ProviderModelsDefinition };
  private pendingCatalog?: Promise<ProviderModelsDefinition>;

  async getSupportedModels(): Promise<ProviderModelsDefinition> {
    if (this.cachedCatalog && this.cachedCatalog.expiresAt > Date.now()) {
      return this.cachedCatalog.models;
    }
    this.pendingCatalog ??= this.loadModels().finally(() => { this.pendingCatalog = undefined; });
    return this.pendingCatalog;
  }

  private async loadModels(): Promise<ProviderModelsDefinition> {
    const configured = await this.readConfiguredModel();
    const options: ProviderModelsDefinition['OPTIONS'] = [];
    try {
      const { stdout } = await readTraexCli(['models', '--json']);
      const catalog: unknown = JSON.parse(stdout);
      if (!Array.isArray(catalog)) {
        throw new Error('Unexpected traex model catalog');
      }
      const knownIds = new Set<string>();
      for (const entry of catalog) {
        const model = readObjectRecord(entry);
        const name = readOptionalString(model?.name);
        const value = configured && name === configured
          ? configured
          : readOptionalString(model?.config_name) ?? name;
        if (!value || knownIds.has(value)) continue;
        knownIds.add(value);
        options.push({
          value,
          label: name ?? value,
          description: readOptionalString(model?.description),
        });
      }
      if (configured && !knownIds.has(configured)) {
        options.unshift({ value: configured, label: configured });
      }
      const models = { OPTIONS: options, DEFAULT: configured ?? options[0]?.value ?? '' };
      this.cachedCatalog = { models, expiresAt: Date.now() + CATALOG_TTL_MS };
      return models;
    } catch {
      return this.cachedCatalog?.models ?? {
        OPTIONS: configured ? [{ value: configured, label: configured }] : [],
        DEFAULT: configured ?? '',
      };
    }
  }

  private async readConfiguredModel(): Promise<string | undefined> {
    try {
      const config = TOML.parse(await readFile(traexConfigPath(), 'utf8'));
      return readOptionalString(config.model) ?? undefined;
    } catch {
      return undefined;
    }
  }

  async getCurrentActiveModel(): Promise<ProviderCurrentActiveModel> {
    const model = await this.readConfiguredModel();
    return model ? { model } : buildDefaultProviderCurrentActiveModel(await this.getSupportedModels());
  }
}

import path from 'node:path';

import { Codex } from '@openai/codex-sdk';

import { CodexForkProvider } from '@/modules/providers/list/codex/codex-fork.provider.js';
import { CodexMcpProvider } from '@/modules/providers/list/codex/codex-mcp.provider.js';
import { createCodexCompatibleRuntime } from '@/modules/providers/list/codex/codex-runtime.provider.js';
import { CodexSessionSynchronizer } from '@/modules/providers/list/codex/codex-session-synchronizer.provider.js';
import { CodexSessionsProvider } from '@/modules/providers/list/codex/codex-sessions.provider.js';
import { CodexSkillsProvider } from '@/modules/providers/list/codex/codex-skills.provider.js';
import { AbstractProvider } from '@/modules/providers/shared/base/abstract.provider.js';
import { readTraexCli, traexCommand, traexConfigPath, traexSessionsHome } from '@/modules/providers/list/traex/traex-cli.js';
import { TraexModelsProvider } from '@/modules/providers/list/traex/traex-models.provider.js';
import type { IProviderAuth } from '@/shared/interfaces.js';
import type { ProviderAuthStatus } from '@/shared/types.js';
import { probeCliVersion } from '@/shared/utils.js';

const launchTraex = () => ({ command: traexCommand(), args: [], env: process.env });

/** Registered as traex while sharing the Codex CLI's wire protocols and rollout format. */
export class TraexProvider extends AbstractProvider {
  readonly runtime = createCodexCompatibleRuntime('traex', (permissionMode) => new Codex({
    codexPathOverride: traexCommand(),
    // The shared SDK runtime already requests approval inside the workspace
    // sandbox. In Auto Approval, route those requests to traeX's reviewer.
    config: { approvals_reviewer: permissionMode === 'auto' ? 'auto_review' : 'user' },
  }));
  readonly models = new TraexModelsProvider();
  readonly sessions = new CodexSessionsProvider('traex', launchTraex);
  readonly fork = new CodexForkProvider(launchTraex);
  readonly sessionSynchronizer = new CodexSessionSynchronizer('traex', traexSessionsHome());
  readonly mcp = new CodexMcpProvider('traex', traexConfigPath);
  readonly skills = new CodexSkillsProvider('traex', () => path.dirname(traexConfigPath()));

  readonly auth: IProviderAuth = {
    checkInstalled: () => probeCliVersion(traexCommand()),
    async getStatus(): Promise<ProviderAuthStatus> {
      const { installed, version } = this.checkInstalled();
      let authenticated = false;
      if (installed) {
        try {
          const { stdout, stderr } = await readTraexCli(['login', 'status']);
          const status = `${stdout}\n${stderr}`;
          authenticated = /^logged in\b/im.test(status);
        } catch {
          // The CLI exits nonzero when logged out. Never return its raw output.
        }
      }
      return {
        provider: 'traex',
        installed,
        installedVersion: version,
        authenticated,
        email: null,
        method: authenticated ? 'cli' : null,
        error: authenticated ? undefined : installed ? 'Run traex login to sign in.' : 'traex is not installed.',
      };
    },
  };

  constructor() {
    super('traex');
  }
}

import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import type { ProviderRuntimeContext } from '@/shared/types.js';

import { TraexProvider } from '@/modules/providers/list/traex/traex.provider.js';

test('traex reads login status from stderr and keeps model discovery on stdout', {
  skip: process.platform === 'win32',
}, async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cloudcli-traex-provider-'));
  t.after(() => rm(root, { recursive: true, force: true }));

  const cliPath = path.join(root, 'traex');
  const oldPath = process.env.CLOUDCLI_TRAEX_PATH;
  const oldHome = process.env.TRAE_HOME;
  process.env.CLOUDCLI_TRAEX_PATH = cliPath;
  process.env.TRAE_HOME = root;
  t.after(() => {
    if (oldPath === undefined) delete process.env.CLOUDCLI_TRAEX_PATH;
    else process.env.CLOUDCLI_TRAEX_PATH = oldPath;
    if (oldHome === undefined) delete process.env.TRAE_HOME;
    else process.env.TRAE_HOME = oldHome;
  });

  await writeFile(cliPath, `#!/usr/bin/env node
switch (process.argv[2]) {
  case '--version': console.log('traecli 0.220.0'); break;
  case 'login': console.error('Logged in to TRAE'); break;
  case 'models':
    console.error('Model catalog loaded');
    console.log(JSON.stringify([{ name: 'Test Model', config_name: 'test-model' }]));
    break;
}
`, { mode: 0o755 });
  await writeFile(path.join(root, 'traecli.toml'), 'model = "test-model"\n');

  const provider = new TraexProvider();
  assert.deepEqual(await provider.auth.getStatus(), {
    provider: 'traex',
    installed: true,
    installedVersion: '0.220.0',
    authenticated: true,
    email: null,
    method: 'cli',
    error: undefined,
  });
  const catalog = await provider.models.getSupportedModels();
  assert.equal(catalog.DEFAULT, 'test-model');
  assert.deepEqual(catalog.OPTIONS.map(({ value, label }) => ({ value, label })), [
    { value: 'test-model', label: 'Test Model' },
  ]);
  await rm(cliPath);
  assert.equal((await provider.auth.getStatus()).installed, false);
});

test('traex auto approval uses the native reviewer in a workspace sandbox for new and resumed turns', {
  skip: process.platform === 'win32',
}, async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cloudcli-traex-approval-'));
  const cliPath = path.join(root, 'traex');
  const previousPath = process.env.CLOUDCLI_TRAEX_PATH;
  process.env.CLOUDCLI_TRAEX_PATH = cliPath;
  t.after(async () => {
    if (previousPath === undefined) delete process.env.CLOUDCLI_TRAEX_PATH;
    else process.env.CLOUDCLI_TRAEX_PATH = previousPath;
    await rm(root, { recursive: true, force: true });
  });

  // Echo the SDK's actual CLI arguments as an SDK event so the adapter's
  // subprocess boundary can be checked without a model call.
  await writeFile(cliPath, `#!/usr/bin/env node
process.stdin.resume();
console.log(JSON.stringify({ type: 'item.completed', item: {
  id: 'args', type: 'agent_message', text: JSON.stringify(process.argv.slice(2)),
} }));
`, { mode: 0o755 });

  const provider = new TraexProvider();
  for (const [permissionMode, nativeId, reviewer, policy] of [
    ['auto', null, 'auto_review', 'on-request'],
    ['auto', 'native-thread', 'auto_review', 'on-request'],
    ['default', null, 'user', 'on-request'],
    ['acceptEdits', null, 'user', 'never'],
  ] as const) {
    let args: string[] = [];
    const context: ProviderRuntimeContext = {
      resolveProviderSessionId: () => nativeId,
      resolveResumeModel: async () => 'test-model',
      getProviderModels: async () => ({ OPTIONS: [], DEFAULT: 'test-model' }),
      normalizeMessage: (message) => {
        const event = message as { message?: { content?: string } };
        args = JSON.parse(event.message?.content ?? '[]');
        return [];
      },
      isProviderInstalled: async () => true,
    };
    await provider.runtime.run('test', { permissionMode, cwd: root }, {
      isWebSocketWriter: true,
      send: () => {},
    }, context);

    assert.ok(args.includes(`approvals_reviewer="${reviewer}"`), permissionMode);
    assert.ok(args.includes(`approval_policy="${policy}"`), permissionMode);
    assert.equal(args[args.indexOf('--sandbox') + 1], 'workspace-write');
    assert.equal(args.includes('resume'), Boolean(nativeId));
  }
});

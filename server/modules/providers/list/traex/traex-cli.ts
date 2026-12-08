import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/** The traex provider and Shell tab launch the same user-installed CLI. */
export function traexCommand(): string {
  return process.env.CLOUDCLI_TRAEX_PATH?.trim() || 'traex';
}

/** The traex provider and session watcher use this directory for CLI state. */
export function traexSessionsHome(): string {
  return path.resolve(process.env.TRAE_HOME || path.join(os.homedir(), '.trae', 'cli'));
}

/** The traex model and MCP adapters share the CLI's user configuration path. */
export function traexConfigPath(): string {
  return path.join(
    process.env.TRAE_HOME ? traexSessionsHome() : path.join(os.homedir(), '.trae'),
    'traecli.toml',
  );
}

/** Runs bounded status and model discovery calls for the traex provider. */
export async function readTraexCli(args: string[]) {
  return execFileAsync(traexCommand(), args, {
    encoding: 'utf8',
    timeout: 8000,
    maxBuffer: 2 * 1024 * 1024,
    windowsHide: true,
  });
}

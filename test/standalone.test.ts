import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { shellSingleQuote } from '../src/agents/index.ts';
import { FinalVerdictSchema } from '../src/contracts/verdict.ts';
import { repoRoot } from '../src/paths.ts';

// The grader always says pass. Only the checker knows whether the work was done.
function offline(fixture = 'pass') {
  const tmp = mkdtempSync(join(realpathSync(tmpdir()), 'quorum-cli-'));
  const out = join(tmp, 'out');
  const questions = join(tmp, 'external scenarios');
  const config = join(tmp, 'profiles.yaml');
  const mock = join(import.meta.dir, 'mock-gauntlet');
  cpSync(join(repoRoot(), 'scenarios'), questions, { recursive: true });
  writeFileSync(
    config,
    'subject: {model: test, api: anthropic, api_key_env: TEST_SUBJECT_KEY, harnesses: [claude]}\n',
  );
  writeFileSync(
    join(tmp, 'gauntlet'),
    `#!/bin/sh
set -eu
if [ "$1" = --version ]; then echo mock; exit 0; fi
printf 'hi\\n' > "$QUORUM_AGENT_CWD/hello.txt"
export MOCK_GAUNTLET_FIXTURE=${shellSingleQuote(fixture)}
exec bun ${shellSingleQuote(join(mock, 'mock-gauntlet.ts'))} "$@"
`,
    { mode: 0o700 },
  );
  const cli = (args: string[], code = 0) => {
    const p = spawnSync(
      process.execPath,
      [join(repoRoot(), 'src/cli/index.ts'), ...args],
      {
        cwd: repoRoot(),
        encoding: 'utf8',
        timeout: 30000,
        env: {
          HOME: tmp,
          PATH: [
            tmp,
            mock,
            dirname(Bun.which('bun') ?? process.execPath),
            '/usr/bin',
            '/bin',
          ].join(':'),
          TEST_SUBJECT_KEY: 'fixture-only',
          ANTHROPIC_API_KEY: 'fixture-only',
          QUORUM_HOST_STATS_PROBE_FIXTURE: join(
            import.meta.dir,
            'fixtures/host-stats.json',
          ),
          QUORUM_LIVE_SPEND_LOCK: join(tmp, 'test.lock.d'),
        },
      },
    );
    expect(
      p.status,
      `${args[0]}: ${p.error?.message ?? ''} ${p.stderr} ${p.stdout}`,
    ).toBe(code);
    return p.stdout;
  };
  return {
    tmp,
    cli,
    out,
    questions,
    common: [
      '--scenarios-root',
      questions,
      '--out-root',
      out,
      '--credentials-file',
      config,
    ],
  };
}

test('CLI: create and validate an external question, run it without Superpowers, inspect verdict and costs', () => {
  const { tmp, cli, common, out, questions } = offline();
  try {
    cli(['new', 'my-task', '--scenarios-root', questions]);
    cli([
      'check',
      'my-task',
      '--scenarios-root',
      questions,
      '--update-manifests',
      '--credentials-file',
      join(tmp, 'profiles.yaml'),
    ]);
    const run = cli([
      'run',
      'hello-world',
      '--coding-agent',
      'claude',
      '--credential',
      'subject',
      ...common,
    ]);
    const id = run.match(/^run-id: (.+)$/m)?.[1] ?? '';
    expect(id).toStartWith('hello-world-');
    expect(existsSync(join(out, id, 'trajectory.json'))).toBe(true);
    const verdict = FinalVerdictSchema.parse(
      JSON.parse(cli(['show', id, '--json', '--results-root', out])),
    );
    expect(verdict.final).toBe('pass');
    expect(verdict.checks.length).toBe(4);
    expect(
      JSON.parse(cli(['costs', id, '--json', '--results-root', out])),
    ).toBeDefined();
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}, 45000);

test('CLI: a missing trace is inconclusive, not proof that Bash was never used', () => {
  const { tmp, cli, common, out } = offline('pass-no-transcript');
  try {
    cli(
      [
        'run',
        'behavioral-check',
        '--coding-agent',
        'claude',
        '--credential',
        'subject',
        ...common,
      ],
      2,
    );
    const v = FinalVerdictSchema.parse(
      JSON.parse(cli(['show', '--json', '--results-root', out])),
    );
    expect(v.final).toBe('indeterminate');
    expect(v.final_reason).toMatch(/transcript|capture/i);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}, 45000);

test('CLI: batch checks real artifacts and tool history independently of the mock grader', () => {
  const { tmp, cli, common, out } = offline();
  try {
    cli([
      'run-all',
      '--coding-agents',
      'claude',
      '--credentials',
      'subject',
      '--jobs',
      '1',
      ...common,
    ]);
    const batches = join(out, 'batches');
    const batch = join(batches, readdirSync(batches)[0] ?? '');
    const lines = readFileSync(join(batch, 'results.jsonl'), 'utf8')
      .trim()
      .split('\n');
    expect(lines).toHaveLength(3);
    for (const line of lines) {
      const row = JSON.parse(line);
      expect(row.run_id, line).toBeString();
      const v = FinalVerdictSchema.parse(
        JSON.parse(readFileSync(join(out, row.run_id, 'verdict.json'), 'utf8')),
      );
      expect(v.gauntlet?.status, v.final_reason).toBe('pass');
      expect(v.final, v.final_reason).toBe(
        row.scenario === 'hello-world' ? 'pass' : 'fail',
      );
      if (row.scenario === 'behavioral-check')
        expect(
          v.checks.some((c) => !c.passed && c.check === 'tool-not-called'),
        ).toBe(true);
      if (row.scenario === 'deterministic-check')
        expect(
          v.checks.some((c) => !c.passed && c.check === 'file-exists'),
        ).toBe(true);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}, 45000);

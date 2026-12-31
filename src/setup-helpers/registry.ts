// The dispatch table for `setup-helpers run <helper>`. Holds only the
// dispatchable (workdir-style) helpers; the two library-only entries
// addWorktree/detachHead are intentionally absent (no scenario dispatches them).
// KNOWN_HELPER_NAMES re-adds those two so `quorum check` validates against the
// full set.

import { join } from 'node:path';
import {
  createBaseRepo,
  initRepoFromFixtures,
  provisionVenv,
  recordHead,
} from './base.ts';
import type { Helper, HelperContext } from './context.ts';
import {
  addExistingWorktree,
  detachWorktreeHead,
  installCodexSuperpowersPluginHooks,
  linkGeminiExtension,
  symlinkSuperpowers,
} from './worktree.ts';

export interface RegistryEntry {
  readonly fn: Helper;
  readonly needsTemplateDir?: boolean;
  readonly needsSuperpowersRoot?: boolean;
  readonly needsScenarioDir?: boolean;
}

// createBaseRepo/recordHead have non-HelperContext signatures; wrap them as thin
// Helper adapters so they fit the uniform dispatch contract. The base-repo
// adapter throws when templateDir is unfilled (parity with the CLI requiring
// QUORUM_REPO_ROOT for a needsTemplateDir helper).
const createBaseRepoHelper: Helper = (c: HelperContext): void => {
  if (c.templateDir === undefined) {
    throw new Error('templateDir is required for create_base_repo');
  }
  createBaseRepo(c.workdir, c.templateDir);
};

const recordHeadHelper: Helper = (c: HelperContext): void => {
  recordHead(c.workdir);
};

// Chainable second step for file-based fixtures (init_repo_from_fixtures):
// provisions .venv with pytest + the workdir package installed editable, after
// the fixtures commit lands, matching the pattern the TS-authored behavior
// fixtures use internally (createClaimWithoutVerification, createReviewPushback).
const provisionVenvHelper: Helper = (c: HelperContext): void => {
  provisionVenv(c.workdir, c.run);
};

// scenarioDir is filled by runHelpers for needsScenarioDir helpers; the guard is
// parity with createBaseRepoHelper's templateDir check.
const initRepoFromFixturesHelper: Helper = (c: HelperContext): void => {
  if (c.scenarioDir === undefined) {
    throw new Error('scenarioDir is required for init_repo_from_fixtures');
  }
  initRepoFromFixtures(c.workdir, join(c.scenarioDir, 'fixtures'));
};

export const REGISTRY: Record<string, RegistryEntry> = {
  create_base_repo: { fn: createBaseRepoHelper, needsTemplateDir: true },
  init_repo_from_fixtures: {
    fn: initRepoFromFixturesHelper,
    needsScenarioDir: true,
  },
  symlink_superpowers: { fn: symlinkSuperpowers, needsSuperpowersRoot: true },
  install_codex_superpowers_plugin_hooks: {
    fn: installCodexSuperpowersPluginHooks,
    needsSuperpowersRoot: true,
  },
  add_existing_worktree: { fn: addExistingWorktree },
  detach_worktree_head: { fn: detachWorktreeHead },
  link_gemini_extension: {
    fn: linkGeminiExtension,
    needsSuperpowersRoot: true,
  },
  record_head: { fn: recordHeadHelper },
  provision_venv: { fn: provisionVenvHelper },
};

// The full helper-name set. This is the validation set `quorum check` uses;
// includes the two library-only names (add_worktree/detach_head) absent from REGISTRY.
export const KNOWN_HELPER_NAMES: ReadonlySet<string> = new Set<string>([
  ...Object.keys(REGISTRY),
  'add_worktree',
  'detach_head',
]);

/**
 * dsh-wshobson-python —— wshobson/agents 中 python-development 技能的只读引用插件。
 *
 * 装配：解析配置 → 记录上游仓库当前 HEAD → 注册技能 provider。
 * 技能来自兄弟目录 agents 的工作树（只读、不复制、不缓存），详见 `sources.js` 与 `skills.js`。
 *
 * @module dsh-wshobson-python
 */

import { existsSync } from 'node:fs';

import { createReporter, registerSkills } from './skills.js';
import { DEFAULT_SOURCES, findGitRoot, gitHeadOf, normalizeSources, PROVIDER_NAME } from './sources.js';

/** 插件名，必须与 cordis.patch.yml 中该行的 id 一致。 */
export const name = PROVIDER_NAME;

/** 宿主服务：技能注册表。 */
export const inject = ['skills'];

/**
 * 规范化插件配置。
 *
 * @param {Record<string, unknown>} [rawConfig] cordis.patch.yml 中该行的 config
 * @param {{ warn: (key: string, message: string) => void }} [report] 告警器
 * @returns {{ enabled: boolean, skills: boolean, projectScope: string | null, sources: ReturnType<typeof normalizeSources> }}
 */
export function normalizeConfig(rawConfig, report) {
  const raw = rawConfig ?? {};
  return {
    enabled: raw.enabled !== false,
    skills: raw.skills !== false,
    projectScope: typeof raw.projectScope === 'string' && raw.projectScope.length > 0 ? raw.projectScope : null,
    sources: normalizeSources(raw.sources, report),
  };
}

/**
 * 本地只读记录每个来源仓库的 HEAD，方便追溯上游版本漂移。不联网。
 *
 * @param {Array<{ id: string, dir: string }>} sources 规范化后的来源
 * @param {ReturnType<typeof createReporter>} report 告警器
 */
function logSourceHeads(sources, report) {
  const logged = new Set();

  for (const source of sources) {
    if (!existsSync(source.dir)) {
      report.warn(
        `missing:${source.dir}`,
        `wshobson-python: 来源目录不存在，已跳过 ${source.dir}`,
      );
      continue;
    }

    const repoRoot = findGitRoot(source.dir);
    if (repoRoot === undefined || logged.has(repoRoot)) continue;
    logged.add(repoRoot);

    const head = gitHeadOf(repoRoot);
    if (head !== undefined) {
      report.info(`wshobson-python: 来源 ${source.id} @ ${repoRoot} HEAD ${head}`);
    }
  }
}

/**
 * 插件装配入口。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx 宿主上下文
 * @param {Record<string, unknown>} [rawConfig] 插件配置
 */
export function apply(ctx, rawConfig) {
  const report = createReporter(ctx?.logger);
  const config = normalizeConfig(rawConfig, report);
  if (!config.enabled) return;

  logSourceHeads(config.sources, report);

  if (config.skills !== false) registerSkills(ctx, config, report);
}

export { readField, parseFrontmatter, stripFrontmatter } from './markdown.js';
export {
  createReporter,
  entryOf,
  registerSkills,
  scanSources,
  visibleRecords,
} from './skills.js';
export { DEFAULT_SOURCES, findGitRoot, gitHeadOf, normalizeSources, PACKAGE_ROOT, PROVIDER_NAME } from './sources.js';

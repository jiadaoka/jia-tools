/**
 * 技能来源解析：默认读工作区里的 agents 上游仓库（wshobson/agents）的
 * python-development 插件技能目录，允许用配置覆盖。
 *
 * 只读上游，不复制、不写入。默认暴露 16 条 Python 开发技能
 * （python-* 共 14 条，外加 async-python-patterns 与 uv-package-manager）。
 *
 * @module dsh-wshobson-python/sources
 */

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 包根目录，默认来源路径按它解析。 */
export const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** provider 名，与插件 id 一致。 */
export const PROVIDER_NAME = 'wshobson-python';

/**
 * 默认来源。`dir` 相对包根目录解析，指向 wshobson/agents 仓库里
 * python-development 插件的 skills 子目录（不是仓库根，仓库里还有其他技术栈插件）。
 *
 * - `include` / `exclude` 是技能名前缀（目录名）；默认都为空，即该目录下全部 16 条。
 * - `scopes` 是这类技能适用的项目技术栈；默认只面向 Python 项目。
 * - `rankBase` 决定该来源技能的 rank 起点，按来源内名称排序后依次递增。
 */
export const DEFAULT_SOURCES = [
  {
    id: 'wshobson-python',
    dir: '../agents/plugins/python-development/skills',
    include: [],
    exclude: [],
    scopes: ['python'],
    rankBase: 500,
  },
];

function toPrefixes(value) {
  if (typeof value === 'string') return value.length > 0 ? [value] : [];
  if (!Array.isArray(value)) return [];
  return value.filter((item) => typeof item === 'string' && item.length > 0);
}

/**
 * 把配置里的 `sources` 规整为内部来源对象。未提供或为空数组时用默认来源。
 * 无效条目跳过并 warn，不让启动失败。
 *
 * @param {unknown} rawSources 配置中的 sources
 * @param {{ warn?: (key: string, message: string) => void }} [report] 告警器
 * @returns {Array<{ id: string, dir: string, include: string[], exclude: string[], scopes: string[], rankBase: number }>}
 */
export function normalizeSources(rawSources, report) {
  const list = Array.isArray(rawSources) && rawSources.length > 0 ? rawSources : DEFAULT_SOURCES;
  const sources = [];

  list.forEach((item, index) => {
    const input = typeof item === 'string' ? { dir: item } : item;
    if (input === null || typeof input !== 'object' || typeof input.dir !== 'string' || input.dir.trim() === '') {
      report?.warn?.(`source:${index}`, `wshobson-python: 第 ${index + 1} 个来源配置无效（缺少 dir），已跳过`);
      return;
    }

    const dir = isAbsolute(input.dir) ? resolve(input.dir) : resolve(PACKAGE_ROOT, input.dir);
    const id = typeof input.id === 'string' && input.id.trim().length > 0 ? input.id.trim() : `source-${index + 1}`;
    sources.push({
      id,
      dir,
      include: toPrefixes(input.include),
      exclude: toPrefixes(input.exclude),
      scopes: Array.isArray(input.scopes)
        ? input.scopes.filter((scope) => typeof scope === 'string' && scope.length > 0)
        : ['python'],
      rankBase: Number.isFinite(input.rankBase) ? input.rankBase : 500 + index * 100,
    });
  });

  return sources;
}

/**
 * 从技能目录向上找最近的 git 仓库根（`.git` 存在）。
 *
 * @param {string} dir 起始目录
 * @returns {string | undefined} 仓库根目录
 */
export function findGitRoot(dir) {
  let current = resolve(dir);
  for (let depth = 0; depth < 4; depth += 1) {
    if (existsSync(join(current, '.git'))) return current;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return undefined;
}

/**
 * 只读获取仓库当前 HEAD 短哈希（本地 git，不联网）。失败返回 undefined。
 *
 * @param {string} repoRoot 仓库根目录
 * @returns {string | undefined} 短哈希
 */
export function gitHeadOf(repoRoot) {
  try {
    const output = execFileSync('git', ['-C', repoRoot, 'rev-parse', '--short', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000,
    });
    const head = output.trim();
    return head.length > 0 ? head : undefined;
  } catch {
    return undefined;
  }
}

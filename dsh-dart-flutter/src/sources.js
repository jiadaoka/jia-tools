/**
 * 技能来源解析：默认读工作区里的两个上游仓库，允许用配置覆盖。
 *
 * 只读上游，不复制、不写入。`dart-*` 只从 Dart 官方技能仓取；`flutter-*`
 * 只从 Flutter 插件仓取（该仓里还有 15 条 `dart-*` 同步副本，必须排除）。
 *
 * @module dsh-dart-flutter/sources
 */

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 包根目录，默认来源路径按它解析。 */
export const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** provider 名，与插件 id 一致。 */
export const PROVIDER_NAME = 'dart-flutter';

/**
 * 默认来源。`dir` 相对包根目录解析。
 *
 * - `include` / `exclude` 是技能名前缀（目录名）。
 * - `scopes` 是这类技能适用的项目技术栈；Dart 技能在 Flutter 项目里同样成立，
 *   所以 dart 来源包含 `flutter`，flutter 来源只包含 `flutter`。
 * - `rankBase` 决定该来源技能的 rank 起点，按来源内名称排序后依次递增。
 */
export const DEFAULT_SOURCES = [
  {
    id: 'dart',
    dir: '../Agent Skills for Dart/skills',
    include: ['dart-'],
    exclude: [],
    scopes: ['dart', 'flutter'],
    rankBase: 200,
  },
  {
    id: 'flutter',
    dir: '../Flutter Agent Plugins/skills',
    include: ['flutter-'],
    exclude: ['dart-'],
    scopes: ['flutter'],
    rankBase: 300,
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
      report?.warn?.(`source:${index}`, `dart-flutter: 第 ${index + 1} 个来源配置无效（缺少 dir），已跳过`);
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
        : ['dart', 'flutter'],
      rankBase: Number.isFinite(input.rankBase) ? input.rankBase : 200 + index * 100,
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

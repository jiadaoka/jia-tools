/**
 * 手动刷新默认上游仓库：`npm run refresh`。
 *
 * 上游以 git submodule 形式挂在项目根仓库里时：用
 * `git submodule update --remote` 把子模块更新到上游默认分支最新，再把新的
 * gitlink 暂存到根仓库（不自动提交，等人工确认后 commit）。
 *
 * 上游只是普通 clone（未接 submodule）时：退化为子模块内 `git pull --ff-only`。
 *
 * 不进入插件启动路径。
 */

import { execFileSync } from 'node:child_process';
import { relative } from 'node:path';

import { DEFAULT_SOURCES, findGitRoot, gitHeadOf, normalizeSources, PACKAGE_ROOT } from '../src/sources.js';

function runGit(args, options = {}) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    ...options,
  });
}

/** 插件所在根仓库（superproject）的顶层目录；不在仓库里返回 undefined。 */
function superprojectRoot() {
  try {
    return runGit(['-C', PACKAGE_ROOT, 'rev-parse', '--show-toplevel']).trim() || undefined;
  } catch {
    return undefined;
  }
}

/** 根仓库当前已登记的 submodule 路径（相对路径，正斜杠）。 */
function registeredSubmodules(superRoot) {
  try {
    const output = runGit(['-C', superRoot, 'ls-files', '--stage']);
    return output
      .split(/\r?\n/)
      .map((line) => /^160000 \S+ \d+\t(.+)$/.exec(line)?.[1])
      .filter((item) => typeof item === 'string')
      .map((item) => item.replace(/\\/g, '/'));
  } catch {
    return [];
  }
}

const sources = normalizeSources(DEFAULT_SOURCES);
const superRoot = superprojectRoot();
const submodules = superRoot === undefined ? [] : registeredSubmodules(superRoot);
const seen = new Set();
let failed = false;

for (const source of sources) {
  const repoRoot = findGitRoot(source.dir);
  if (repoRoot === undefined) {
    console.error(`wshobson-python: 来源 ${source.id} 找不到 git 仓库，跳过：${source.dir}`);
    failed = true;
    continue;
  }
  if (seen.has(repoRoot)) continue;
  seen.add(repoRoot);

  const before = gitHeadOf(repoRoot);
  const relativePath = superRoot === undefined
    ? undefined
    : relative(superRoot, repoRoot).replace(/\\/g, '/');
  const isSubmodule = relativePath !== undefined && submodules.includes(relativePath);

  try {
    if (isSubmodule) {
      runGit(['-C', superRoot, 'submodule', 'update', '--remote', '--', relativePath], { stdio: 'inherit' });
      runGit(['-C', superRoot, 'add', '--', relativePath]);
    } else {
      runGit(['-C', repoRoot, 'pull', '--ff-only'], { stdio: 'inherit' });
    }
  } catch {
    console.error(`wshobson-python: 来源 ${source.id} 更新失败：${repoRoot}`);
    failed = true;
    continue;
  }

  const after = gitHeadOf(repoRoot);
  const mode = isSubmodule ? 'submodule' : 'pull';
  console.log(`wshobson-python: ${source.id} @ ${repoRoot} (${mode}) ${before ?? '?'} -> ${after ?? '?'}`);
  if (isSubmodule && before !== after) {
    console.log(`wshobson-python: 已暂存 submodule 指针 ${relativePath}，检查后在根仓库 git commit`);
  }
}

if (failed) process.exitCode = 1;

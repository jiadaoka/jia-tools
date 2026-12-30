/**
 * 技能扫描与 provider 注册。
 *
 * 不维护静态技能清单：`list()` 每次现扫来源目录、现读 SKILL.md 的
 * frontmatter，`get()` 每次现读正文——上游新增、删除、修订即时反映。
 * 本插件只读上游，绝不写入。
 *
 * @module dsh-wshobson-python/skills
 */

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { parseFrontmatter, stripFrontmatter } from './markdown.js';
import { PROVIDER_NAME } from './sources.js';

const SKILL_SOURCE = 'bundled';

function flag(fields, keys) {
  for (const key of keys) {
    const value = fields[key];
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (normalized === 'true') return true;
      if (normalized === 'false') return false;
    }
  }
  return undefined;
}

/** 从 frontmatter 派生调用策略：默认双向可调用，尊重上游的禁用标记。 */
function invocationOf(fields) {
  const disabledModel = flag(fields, ['disable-model-invocation', 'disable_model_invocation']) === true;
  const disabledUser = flag(fields, ['user-invocable', 'user_invocable']) === false;
  return {
    modelInvocable: !disabledModel,
    userInvocable: !disabledUser,
  };
}

/**
 * 告警去重：同一个 key 只报一次，避免 `list()` 反复调用时刷屏。
 *
 * @param {unknown} logger 宿主日志器
 */
export function createReporter(logger) {
  const warned = new Set();
  const warnSink = typeof logger?.warn === 'function' ? logger.warn.bind(logger) : undefined;
  const infoSink = typeof logger?.info === 'function'
    ? logger.info.bind(logger)
    : typeof logger?.warn === 'function'
      ? logger.warn.bind(logger)
      : undefined;

  return {
    noted: warned,
    warn(key, message) {
      if (warned.has(key)) return;
      warned.add(key);
      warnSink?.(message);
    },
    info(message) {
      infoSink?.(message);
    },
  };
}

function matchesPrefixes(name, include, exclude) {
  if (include.length > 0 && !include.some((prefix) => name.startsWith(prefix))) return false;
  if (exclude.some((prefix) => name.startsWith(prefix))) return false;
  return true;
}

function compareNames(left, right) {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

/**
 * 现扫所有来源，返回内部记录（未做 projectScope 过滤）。
 *
 * 目录不存在、SKILL.md 读不到或缺少 description 时 warn 并跳过，不抛错。
 *
 * @param {Array<{ id: string, dir: string, include: string[], exclude: string[], scopes: string[], rankBase: number }>} sources
 * @param {{ warn: (key: string, message: string) => void }} report
 * @returns {Array<{ name: string, description: string, scope: string[], rank: number, sourceId: string, path: string, dir: string, modelInvocable: boolean, userInvocable: boolean }>}
 */
export function scanSources(sources, report) {
  const records = [];
  const seen = new Set();

  for (const source of sources) {
    let entries;
    try {
      entries = readdirSync(source.dir, { withFileTypes: true });
    } catch (error) {
      report.warn(
        `missing:${source.dir}`,
        `wshobson-python: 来源目录不存在或不可读，已跳过 ${source.dir}（${String(error?.message ?? error)}）`,
      );
      continue;
    }

    const names = entries
      .filter((entry) => entry.isDirectory() && matchesPrefixes(entry.name, source.include, source.exclude))
      .map((entry) => entry.name)
      .sort(compareNames);

    names.forEach((name, index) => {
      const path = join(source.dir, name, 'SKILL.md');

      if (seen.has(name)) {
        report.warn(`duplicate:${name}`, `wshobson-python: 技能名 ${name} 重复，已忽略来源 ${source.id} 中的同名条目`);
        return;
      }

      let raw;
      try {
        raw = readFileSync(path, 'utf8');
      } catch (error) {
        report.warn(`read:${path}`, `wshobson-python: 读不到 ${path}，已跳过（${String(error?.message ?? error)}）`);
        return;
      }

      const fields = parseFrontmatter(raw);
      const description = typeof fields.description === 'string' ? fields.description.trim() : '';
      if (description.length === 0) {
        report.warn(`description:${path}`, `wshobson-python: ${path} 的 frontmatter 缺少 description，模型无法路由，已跳过`);
        return;
      }

      if (typeof fields.name === 'string' && fields.name !== name) {
        report.warn(
          `name:${path}`,
          `wshobson-python: ${path} 的 frontmatter.name 为 ${fields.name}，与目录名 ${name} 不一致，以目录名为准`,
        );
      }

      const invocation = invocationOf(fields);
      seen.add(name);
      records.push({
        name,
        description,
        scope: [...source.scopes],
        rank: source.rankBase + index,
        sourceId: source.id,
        path,
        dir: dirname(path),
        modelInvocable: invocation.modelInvocable,
        userInvocable: invocation.userInvocable,
      });
    });
  }

  return records;
}

/**
 * 按项目技术栈过滤记录：未设置 projectScope 时全部可见；
 * 设置了则只保留 scope 为空或包含该值的条目。
 *
 * @param {ReturnType<typeof scanSources>} records 扫描记录
 * @param {string | null} projectScope 项目技术栈
 */
export function visibleRecords(records, projectScope) {
  if (typeof projectScope !== 'string' || projectScope.length === 0) return records;
  return records.filter((record) => record.scope.length === 0 || record.scope.includes(projectScope));
}

/** 把内部记录组装成宿主目录项。 */
export function entryOf(record) {
  return {
    name: record.name,
    description: record.description,
    invocation: {
      modelInvocable: record.modelInvocable,
      userInvocable: record.userInvocable,
    },
    provider: PROVIDER_NAME,
    source: SKILL_SOURCE,
    rank: record.rank,
    scope: [...record.scope],
    locator: { kind: 'file', path: record.path },
    resourceBase: { kind: 'directory', path: record.dir },
    path: record.path,
  };
}

/**
 * 注册技能 provider。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx 宿主上下文
 * @param {{ sources: Parameters<typeof scanSources>[0], projectScope: string | null }} config 规范化后的配置
 * @param {ReturnType<typeof createReporter>} report 告警器
 */
export function registerSkills(ctx, config, report) {
  return ctx.skills.registerProvider(() => ({
    name: PROVIDER_NAME,

    /** 目录：每次现扫，按 projectScope 过滤后返回。 */
    async list() {
      const records = scanSources(config.sources, report);
      return visibleRecords(records, config.projectScope).map(entryOf);
    },

    /** 加载：只认当前扫描到的技能名，每次现读原文件正文；文件消失返回 undefined。 */
    async get(candidate) {
      if (candidate === null || typeof candidate !== 'object' || typeof candidate.name !== 'string') return undefined;
      if (typeof candidate.provider === 'string' && candidate.provider !== PROVIDER_NAME) return undefined;

      const record = scanSources(config.sources, report).find((item) => item.name === candidate.name);
      if (record === undefined) return undefined;

      let raw;
      try {
        raw = readFileSync(record.path, 'utf8');
      } catch (error) {
        report.warn(
          `get:${record.path}`,
          `wshobson-python: 技能加载失败，已跳过 ${record.path}：${String(error?.message ?? error)}`,
        );
        return undefined;
      }

      const fields = parseFrontmatter(raw);
      const description = typeof fields.description === 'string' && fields.description.trim().length > 0
        ? fields.description.trim()
        : record.description;

      return {
        name: record.name,
        description,
        invocation: {
          modelInvocable: record.modelInvocable,
          userInvocable: record.userInvocable,
        },
        provider: PROVIDER_NAME,
        source: SKILL_SOURCE,
        resourceBase: { kind: 'directory', path: record.dir },
        path: record.path,
        content: stripFrontmatter(raw),
      };
    },
  }));
}

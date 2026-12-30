import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  apply,
  createReporter,
  DEFAULT_SOURCES,
  normalizeConfig,
  parseFrontmatter,
  PROVIDER_NAME,
  scanSources,
} from "../src/index.js";

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PYTHON_SKILLS = resolve(PACKAGE_ROOT, "../agents/plugins/python-development/skills");

const PYTHON_SKILL_NAMES = [
  "async-python-patterns",
  "python-anti-patterns",
  "python-background-jobs",
  "python-code-style",
  "python-configuration",
  "python-design-patterns",
  "python-error-handling",
  "python-observability",
  "python-packaging",
  "python-performance-optimization",
  "python-project-structure",
  "python-resilience",
  "python-resource-management",
  "python-testing-patterns",
  "python-type-safety",
  "uv-package-manager",
];

function fakeHost() {
  const providers = [];
  const warns = [];
  const infos = [];
  const ctx = {
    skills: {
      registerProvider(factory) {
        providers.push(factory);
      },
    },
    logger: {
      warn(message) {
        warns.push(String(message));
      },
      info(message) {
        infos.push(String(message));
      },
    },
  };
  return { ctx, providers, warns, infos };
}

function tempFixture(files) {
  const root = mkdtempSync(join(tmpdir(), "dsh-wshobson-python-"));
  for (const [relative, content] of Object.entries(files)) {
    const file = join(root, relative);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content, "utf8");
  }
  return root;
}

test("package.json 的挂载入口与 cordis.patch.yml 的 id 对得上", () => {
  const pkg = JSON.parse(readFileSync(join(PACKAGE_ROOT, "package.json"), "utf8"));
  assert.equal(pkg.dsh.bundle.patch, "./cordis.patch.yml");
  assert.ok(existsSync(join(PACKAGE_ROOT, pkg.dsh.bundle.patch)));
  const patch = readFileSync(join(PACKAGE_ROOT, pkg.dsh.bundle.patch), "utf8");
  assert.match(patch, /- id: wshobson-python\b/);
  assert.match(patch, /name: dsh-wshobson-python\b/);
});

test("parseFrontmatter：折叠块、字面块、引号转义、嵌套 metadata 与布尔字段", () => {
  const doc = [
    "---",
    "name: demo",
    "description: >-",
    "  First line",
    "  second line.",
    "",
    "  Second paragraph.",
    "disable-model-invocation: true",
    "metadata:",
    "  author: Demo Author",
    "  version: \"2026.12.30\"",
    "other: |-",
    "  keep",
    "  lines",
    "quoted: \"it's a \\\\ path \\u0041\"",
    "single: 'it''s ok'",
    "plain: hello",
    "  world",
    "---",
    "# Body",
  ].join("\n");

  const fields = parseFrontmatter(doc);
  assert.equal(fields.name, "demo");
  assert.equal(fields.description, "First line second line.\nSecond paragraph.");
  assert.equal(fields["disable-model-invocation"], "true");
  assert.equal(fields.metadata, undefined);
  assert.equal(fields.other, "keep\nlines");
  assert.equal(fields.quoted, "it's a \\ path A");
  assert.equal(fields.single, "it's ok");
  assert.equal(fields.plain, "hello world");
});

test("默认来源：只暴露 python-development 插件的 16 条技能", () => {
  const report = createReporter({ warn() {} });
  const records = scanSources(normalizeConfig(undefined, report).sources, report);

  assert.equal(records.length, 16, `期望 16 条，实际 ${records.length}`);
  assert.deepEqual(records.map((item) => item.name), PYTHON_SKILL_NAMES);
  assert.equal(new Set(records.map((item) => item.name)).size, records.length);
  assert.equal(new Set(records.map((item) => item.rank)).size, records.length);

  for (const record of records) {
    assert.ok(record.path.startsWith(PYTHON_SKILLS), `${record.name} 应来自 agents 仓，实际 ${record.path}`);
    assert.deepEqual(record.scope, ["python"]);
    assert.equal(record.modelInvocable, true);
    assert.equal(record.userInvocable, true);
    assert.equal(record.description.startsWith(">-"), false);
    assert.equal(record.description.startsWith(">"), false);
    assert.ok(record.description.length > 0);
  }

  // 关键描述内容正确解析
  const style = records.find((item) => item.name === "python-code-style");
  assert.ok(style.description.startsWith("Python code style"));
  const asyncPatterns = records.find((item) => item.name === "async-python-patterns");
  assert.ok(asyncPatterns.description.includes("asyncio"));
  const uv = records.find((item) => item.name === "uv-package-manager");
  assert.ok(uv.description.includes("uv package manager"));
});

test("apply 注册 provider；list 返回 16 条目录项并记录 HEAD", async () => {
  const { ctx, providers, infos } = fakeHost();
  apply(ctx, {});
  assert.equal(providers.length, 1);

  const provider = providers[0]();
  assert.equal(provider.name, PROVIDER_NAME);
  const listed = await provider.list();
  assert.equal(listed.length, 16);
  assert.deepEqual(listed.map((entry) => entry.name), PYTHON_SKILL_NAMES);
  for (const entry of listed) {
    assert.equal(entry.provider, "wshobson-python");
    assert.equal(entry.source, "bundled");
    assert.deepEqual(entry.invocation, { modelInvocable: true, userInvocable: true });
    assert.ok(existsSync(entry.locator.path), `locator 路径不存在：${entry.locator.path}`);
    assert.deepEqual(entry.scope, ["python"]);
    assert.equal(typeof entry.rank, "number");
  }
  assert.ok(infos.some((message) => message.includes("HEAD")), "启动时应记录来源 HEAD");
});

test("projectScope 过滤：python 可见，其他技术栈不可见", async () => {
  const pythonHost = fakeHost();
  apply(pythonHost.ctx, { projectScope: "python" });
  const listed = await pythonHost.providers[0]().list();
  assert.equal(listed.length, 16, "python 应可见 16 条");

  const reactHost = fakeHost();
  apply(reactHost.ctx, { projectScope: "react" });
  assert.deepEqual(await reactHost.providers[0]().list(), []);

  const disabledHost = fakeHost();
  apply(disabledHost.ctx, { enabled: false });
  assert.equal(disabledHost.providers.length, 0);

  const noSkillsHost = fakeHost();
  apply(noSkillsHost.ctx, { skills: false });
  assert.equal(noSkillsHost.providers.length, 0);
});

test("覆盖 sources 可按前缀筛选：include python- 只剩 14 条", async () => {
  const { ctx, providers } = fakeHost();
  apply(ctx, {
    sources: [{ id: "filtered", dir: PYTHON_SKILLS, include: ["python-"], exclude: [], scopes: [] }],
  });
  const listed = await providers[0]().list();
  assert.equal(listed.length, 14);
  assert.equal(listed.some((entry) => entry.name === "async-python-patterns"), false);
  assert.equal(listed.some((entry) => entry.name === "uv-package-manager"), false);
  assert.equal(listed.some((entry) => entry.name === "python-code-style"), true);

  const provider = providers[0]();
  const loaded = await provider.get(listed.find((entry) => entry.name === "python-code-style"));
  assert.ok(loaded);
  assert.equal(loaded.name, "python-code-style");
  assert.equal(loaded.provider, PROVIDER_NAME);
  assert.ok(loaded.content.length > 0);
  assert.equal(loaded.content.startsWith("---"), false, "正文应去掉 frontmatter");
});

test("get 读取正文；上游文件变化后 list/get 立即反映（无缓存）", async () => {
  const root = tempFixture({
    "skills/demo-one/SKILL.md": "---\nname: demo-one\ndescription: >-\n  first description\n---\n# Body One\n",
    "skills/demo-two/SKILL.md": "---\nname: demo-two\ndescription: second\ndisable-model-invocation: true\n---\n# Body Two\n",
  });
  try {
    const { ctx, providers } = fakeHost();
    apply(ctx, { sources: [{ id: "demo", dir: join(root, "skills"), include: ["demo-"], scopes: [] }] });
    const provider = providers[0]();

    const listed = await provider.list();
    assert.equal(listed.length, 2);
    const one = listed.find((entry) => entry.name === "demo-one");
    const two = listed.find((entry) => entry.name === "demo-two");
    assert.equal(one.description, "first description");
    assert.equal(one.invocation.modelInvocable, true);
    assert.equal(two.invocation.modelInvocable, false);

    const loaded = await provider.get(one);
    assert.ok(loaded);
    assert.equal(loaded.name, "demo-one");
    assert.equal(loaded.provider, PROVIDER_NAME);
    assert.equal(loaded.description, "first description");
    assert.equal(loaded.content, "# Body One");

    // 改写上游文件：下一次调用必须读到新内容
    writeFileSync(
      join(root, "skills", "demo-one", "SKILL.md"),
      "---\nname: demo-one\ndescription: >-\n  second description\n---\n# Body Two\n",
      "utf8",
    );
    const listedAgain = await provider.list();
    assert.equal(listedAgain.find((entry) => entry.name === "demo-one").description, "second description");
    const loadedAgain = await provider.get(one);
    assert.equal(loadedAgain.description, "second description");
    assert.equal(loadedAgain.content, "# Body Two");

    // 文件消失后 get 返回 undefined
    rmSync(join(root, "skills", "demo-one", "SKILL.md"));
    assert.equal(await provider.get(one), undefined);
    assert.equal((await provider.list()).length, 1);

    // 未知名称 / 其他 provider 的候选不加载
    assert.equal(await provider.get({ name: "not-there", provider: PROVIDER_NAME }), undefined);
    assert.equal(await provider.get({ name: "demo-one", provider: "dev" }), undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("来源目录不存在时 warn 并跳过，不抛错", async () => {
  const missing = join(tmpdir(), "dsh-wshobson-python-definitely-missing");
  const { ctx, providers, warns } = fakeHost();
  apply(ctx, {
    sources: [
      { id: "ghost", dir: missing, include: ["x-"], scopes: ["python"] },
      { id: "wshobson-python", dir: DEFAULT_SOURCES[0].dir, include: [], exclude: [], scopes: ["python"] },
    ],
  });
  const listed = await providers[0]().list();
  assert.equal(listed.length, 16);
  assert.ok(warns.some((message) => message.includes("来源目录不存在")));
});

test("同名技能只保留先出现的来源并 warn", () => {
  const report = {
    messages: [],
    warn(_key, message) {
      this.messages.push(message);
    },
  };
  const config = normalizeConfig(
    {
      sources: [
        { id: "a", dir: PYTHON_SKILLS, include: ["python-testing"] },
        { id: "b", dir: PYTHON_SKILLS, include: ["python-testing"] },
      ],
    },
    report,
  );
  const records = scanSources(config.sources, report);
  assert.equal(records.length, 1);
  assert.equal(records[0].name, "python-testing-patterns");
  assert.ok(report.messages.some((message) => message.includes("重复")));
});

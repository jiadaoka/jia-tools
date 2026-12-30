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
const DART_SKILLS = resolve(PACKAGE_ROOT, "../Agent Skills for Dart/skills");
const FLUTTER_SKILLS = resolve(PACKAGE_ROOT, "../Flutter Agent Plugins/skills");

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
  const root = mkdtempSync(join(tmpdir(), "dsh-dart-flutter-"));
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
  assert.match(patch, /- id: dart-flutter\b/);
  assert.match(patch, /name: dsh-dart-flutter\b/);
});

test("parseFrontmatter：折叠块、字面块、引号转义与普通多行", () => {
  const doc = [
    "---",
    "name: demo",
    "description: >-",
    "  First line",
    "  second line.",
    "",
    "  Second paragraph.",
    "metadata:",
    "  model: x",
    "other: |-",
    "  keep",
    "  lines",
    "quoted: \"Dart's \\\\ path \\u0041\"",
    "single: 'it''s ok'",
    "plain: hello",
    "  world",
    "---",
    "# Body",
  ].join("\n");

  const fields = parseFrontmatter(doc);
  assert.equal(fields.name, "demo");
  assert.equal(fields.description, "First line second line.\nSecond paragraph.");
  assert.equal(fields.other, "keep\nlines");
  assert.equal(fields.quoted, "Dart's \\ path A");
  assert.equal(fields.single, "it's ok");
  assert.equal(fields.plain, "hello world");
  assert.equal(fields.metadata, undefined);
});

test("解析全部上游技能：description 干净、名称与目录一致", () => {
  const report = createReporter({ warn() {} });
  const records = scanSources(normalizeConfig(undefined, report).sources, report);

  assert.equal(records.length, 25, `期望 25 条，实际 ${records.length}`);
  assert.equal(new Set(records.map((item) => item.name)).size, records.length);

  for (const record of records) {
    assert.equal(record.description.startsWith(">-"), false, `${record.name} 的 description 带上了 >-`);
    assert.equal(record.description.startsWith("|-"), false, `${record.name} 的 description 带上了 |-`);
    assert.equal(record.description.startsWith(">"), false, `${record.name} 的 description 带上了 >`);
    assert.equal(record.description.startsWith('"'), false, `${record.name} 的 description 带上了引号`);
    assert.ok(record.description.length > 0);
  }

  // 双引号里的 `\\` 还原成单个反斜杠，`\'` 还原成单引号
  const paths = records.find((item) => item.name === "dart-use-path-package");
  assert.ok(paths.description.includes(".replaceAll('\\\\', '/')"));

  const cli = records.find((item) => item.name === "dart-build-cli-app");
  assert.ok(cli.description.startsWith("Architectural patterns"));
  assert.ok(cli.description.includes("Don't use for Flutter UI widgets"));

  const ffi = records.find((item) => item.name === "dart-setup-ffi-assets");
  assert.ok(ffi.description.includes("Dart's Native Assets"));
  assert.ok(ffi.description.includes("'integrate C/C++ interop in Dart/Flutter'"));

  const checks = records.find((item) => item.name === "dart-migrate-to-checks-package");
  assert.ok(checks.description.includes("package:matcher"));
  assert.ok(checks.description.includes("package:checks"));
});

test("默认来源：dart-* 只来自 Dart 仓，flutter-* 只来自 Flutter 仓，排除同名副本", () => {
  const report = createReporter({ warn() {} });
  const records = scanSources(normalizeConfig(undefined, report).sources, report);

  const dartEntries = records.filter((item) => item.name.startsWith("dart-"));
  const flutterEntries = records.filter((item) => item.name.startsWith("flutter-"));
  assert.equal(dartEntries.length, 15);
  assert.equal(flutterEntries.length, 10);
  for (const entry of dartEntries) {
    assert.ok(entry.path.startsWith(DART_SKILLS), `${entry.name} 应来自 Dart 仓，实际 ${entry.path}`);
    assert.equal(entry.path.startsWith(FLUTTER_SKILLS), false);
    assert.deepEqual(entry.scope, ["dart", "flutter"]);
  }
  for (const entry of flutterEntries) {
    assert.ok(entry.path.startsWith(FLUTTER_SKILLS), `${entry.name} 应来自 Flutter 仓，实际 ${entry.path}`);
    assert.deepEqual(entry.scope, ["flutter"]);
  }
  assert.equal(new Set(records.map((item) => item.rank)).size, records.length);
});

test("apply 注册 provider；list 返回全部 25 条目录项", async () => {
  const { ctx, providers, infos } = fakeHost();
  apply(ctx, {});
  assert.equal(providers.length, 1);

  const provider = providers[0]();
  assert.equal(provider.name, PROVIDER_NAME);
  const listed = await provider.list();
  assert.equal(listed.length, 25);
  for (const entry of listed) {
    assert.equal(entry.provider, "dart-flutter");
    assert.equal(entry.source, "bundled");
    assert.deepEqual(entry.invocation, { modelInvocable: true, userInvocable: true });
    assert.ok(existsSync(entry.locator.path), `locator 路径不存在：${entry.locator.path}`);
    assert.ok(Array.isArray(entry.scope) && entry.scope.length > 0);
    assert.equal(typeof entry.rank, "number");
  }
  assert.ok(infos.some((message) => message.includes("HEAD")), "启动时应记录来源 HEAD");
});

test("projectScope 过滤：dart 只看 dart-*，flutter 看全部", async () => {
  const dartHost = fakeHost();
  apply(dartHost.ctx, { projectScope: "dart" });
  const dartList = await dartHost.providers[0]().list();
  assert.equal(dartList.length, 15);
  assert.ok(dartList.every((entry) => entry.name.startsWith("dart-")));

  const flutterHost = fakeHost();
  apply(flutterHost.ctx, { projectScope: "flutter" });
  const flutterList = await flutterHost.providers[0]().list();
  assert.equal(flutterList.length, 25);

  const disabledHost = fakeHost();
  apply(disabledHost.ctx, { enabled: false });
  assert.equal(disabledHost.providers.length, 0);
});

test("get 读取正文；上游文件变化后 list/get 立即反映（无缓存）", async () => {
  const root = tempFixture({
    "skills/demo-one/SKILL.md": "---\nname: demo-one\ndescription: >-\n  first description\n---\n# Body One\n",
  });
  try {
    const { ctx, providers } = fakeHost();
    apply(ctx, { sources: [{ id: "demo", dir: join(root, "skills"), include: ["demo-"], scopes: [] }] });
    const provider = providers[0]();

    const listed = await provider.list();
    assert.equal(listed.length, 1);
    assert.equal(listed[0].name, "demo-one");
    assert.equal(listed[0].description, "first description");

    const loaded = await provider.get(listed[0]);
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
    assert.equal(listedAgain[0].description, "second description");
    const loadedAgain = await provider.get(listedAgain[0]);
    assert.equal(loadedAgain.description, "second description");
    assert.equal(loadedAgain.content, "# Body Two");

    // 文件消失后 get 返回 undefined
    rmSync(join(root, "skills", "demo-one", "SKILL.md"));
    assert.equal(await provider.get(listed[0]), undefined);
    assert.deepEqual(await provider.list(), []);

    // 未知名称 / 其他 provider 的候选不加载
    assert.equal(await provider.get({ name: "not-there", provider: PROVIDER_NAME }), undefined);
    assert.equal(await provider.get({ name: "demo-one", provider: "dev" }), undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("来源目录不存在时 warn 并跳过，不抛错", async () => {
  const missing = join(tmpdir(), "dsh-dart-flutter-definitely-missing");
  const { ctx, providers, warns } = fakeHost();
  apply(ctx, {
    sources: [
      { id: "ghost", dir: missing, include: ["x-"], scopes: ["dart", "flutter"] },
      { id: "dart", dir: DEFAULT_SOURCES[0].dir, include: ["dart-"], scopes: ["dart", "flutter"] },
    ],
  });
  const listed = await providers[0]().list();
  assert.equal(listed.length, 15);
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
        { id: "a", dir: DEFAULT_SOURCES[0].dir, include: ["dart-"] },
        { id: "b", dir: DEFAULT_SOURCES[0].dir, include: ["dart-"] },
      ],
    },
    report,
  );
  const records = scanSources(config.sources, report);
  assert.equal(records.length, 15);
  assert.ok(report.messages.some((message) => message.includes("重复")));
});

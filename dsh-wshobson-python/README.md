# dsh-wshobson-python

DSH 插件：**wshobson/agents 中 `python-development` 技能的只读引用盒子**。

插件自己不保存、不复制、不同步技能正文：每次调用时直接读取工作区里 `agents` 仓库（`wshobson/agents`）的工作树，所以你只要把上游更新到最新，插件读到的就是最新（宿主进程启动后读取；本插件自身不缓存）。上游在 `jia-tools` 根仓库里以 **git submodule** 引用（GitHub 上显示为带箭头的引用文件夹），钉住上游 commit。

> 注意：`agents` 是多个插件共宿的 monorepo，本插件默认来源只指向其中的 `plugins/python-development/skills`（不是仓库根），不会把其他技术栈的技能带进来。

默认暴露 16 条 Python 开发技能：`python-code-style`、`python-anti-patterns`、`python-project-structure`、`python-type-safety`、`python-testing-patterns`、`async-python-patterns`、`python-error-handling`、`python-performance-optimization`、`python-design-patterns`、`python-resilience`、`python-observability`、`python-configuration`、`python-background-jobs`、`python-resource-management`、`python-packaging`、`uv-package-manager`。上游新增/删除技能自动出现在目录里，不维护静态清单。

## 目录

```
dsh-wshobson-python/
├── package.json          # dsh.bundle.patch 挂载入口，npm test / npm run refresh
├── cordis.patch.yml      # 宿主平面插一行 id: wshobson-python
├── src/
│   ├── index.js          # 装配：解析配置 → 记录来源 HEAD → 注册 provider
│   ├── sources.js        # 默认来源、路径解析、git HEAD 读取
│   ├── skills.js         # 扫描目录、调用策略、provider（list / get）
│   └── markdown.js       # 自带的 frontmatter 解析（支持 >- / |- / 引号转义）
├── scripts/refresh.mjs   # 手动更新上游（submodule update --remote，暂存 gitlink）
└── test/smoke.test.mjs
```

零依赖、无构建：`node >=20` 直接跑 ESM 源码。

## 配置

全部可选，写在 `cordis.patch.yml` 对应行的 `config` 下：

| 字段 | 默认 | 含义 |
|---|---|---|
| `enabled` | `true` | `false` 整体停用 |
| `skills` | `true` | `false` 只停用技能注册 |
| `projectScope` | 不设置（全部 16 条可见） | `python` → 16 条可见；其他值 → 0 条 |
| `sources` | 见 `src/sources.js` 的 `DEFAULT_SOURCES` | 覆盖来源清单，每项 `{ id, dir, include, exclude, scopes, rankBase }`；`dir` 相对本包根目录或绝对路径；`include`/`exclude` 为技能名前缀 |

默认来源：

```js
{ id: 'wshobson-python', dir: '../agents/plugins/python-development/skills', include: [], exclude: [], scopes: ['python'], rankBase: 500 }
```

技能名并非都以 `python-` 开头（`async-python-patterns`、`uv-package-manager`），只想留 `python-*` 那 14 条时在配置里覆写 `sources`，例如：

```yaml
config:
  sources:
    - id: python-only
      dir: ../agents/plugins/python-development/skills
      include: [python-]
      exclude: []
      scopes: [python]
```

插件会尊重上游的调用策略标记：`disable-model-invocation: true` 会映射为 `modelInvocable: false`，`user-invocable: false` 会映射为 `userInvocable: false`（当前 16 条均未设置，默认双向可调用）。

## 行为约定

- **只读**：不写上游任何文件；`get()` 只按当前扫描到的技能名找文件，不信任任意 locator 路径。
- **无缓存**：`list()` 每次现扫目录、现读 frontmatter；`get()` 每次现读 `SKILL.md` 正文。上游改了下次调用即生效。
- **容错**：来源目录不存在、`SKILL.md` 读不到、缺 `description` → 记 warn 并跳过，不抛错、不影响其他技能；`get()` 时文件消失返回 `undefined`。
- **同名保护**：配置导致同名重复时保留先出现的来源并 warn。
- **版本追溯**：`apply()` 时本地只读读取来源仓库的 `git rev-parse --short HEAD` 记一行日志，不联网。
- 部分技能目录带 `references/` 附带文档，`resourceBase` 指向技能目录，宿主按相对路径解析可用。

## 本地安装与依赖

```bash
# 新电脑拉项目时带上上游 submodule
git clone --recurse-submodules <jia-tools 仓库地址>
# 已经普通 clone 过：补初始化
git submodule update --init --recursive

# 工作目录在 jia-tools 根目录下，agents 目录与 dsh-wshobson-python 并排
dsh plugin --profile web add I:/project/jia-tools/dsh-wshobson-python
# 或不起 profile：dsh web --patch ./cordis.patch.yml
```

```bash
cd dsh-wshobson-python
npm test

# 手动把上游更新到远端最新：submodule update --remote，并把新 gitlink 暂存到根仓库
# 脚本不会自动 commit，检查后在根仓库 git commit
npm run refresh
```

没有初始化 submodule 时，`agents` 目录为空，插件启动只 warn 并跳过来源，不会崩溃。

## 许可证说明

上游 `wshobson/agents` 为 MIT 许可；本插件只做只读引用，不复制技能正文。

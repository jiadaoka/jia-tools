# dsh-dart-flutter

DSH 插件：**Dart / Flutter 官方技能的只读引用盒子**。

插件自己不保存、不复制、不同步技能正文：每次调用时直接读取工作区里两个上游仓库的工作树，所以你只要把上游更新到最新，插件读到的就是最新（宿主进程启动后读取；本插件自身不缓存）。两个上游在 `jia-tools` 根仓库里以 **git submodule** 引用（GitHub 上显示为带箭头的引用文件夹），钉住各自的上游 commit。

- `dart-*` 15 条：只从 `Agent Skills for Dart/skills` 取（`dart-lang/skills` 权威版）。
- `flutter-*` 10 条：只从 `Flutter Agent Plugins/skills` 取，**排除**该仓里 15 条 `dart-*` 同步副本。
- 上游新增/删除技能自动出现在目录里，不维护静态清单。

## 目录

```
dsh-dart-flutter/
├── package.json          # dsh.bundle.patch 挂载入口，npm test / npm run refresh
├── cordis.patch.yml      # 宿主平面插一行 id: dart-flutter
├── src/
│   ├── index.js          # 装配：解析配置 → 记录来源 HEAD → 注册 provider
│   ├── sources.js        # 默认来源、路径解析、git HEAD 读取
│   ├── skills.js         # 扫描目录、过滤、provider（list / get）
│   └── markdown.js       # 自带的 frontmatter 解析（支持 >- / |- / 引号转义）
├── scripts/refresh.mjs   # 手动更新两个上游（submodule update --remote，暂存 gitlink）
└── test/smoke.test.mjs
```

零依赖、无构建：`node >=20` 直接跑 ESM 源码。

## 配置

全部可选，写在 `cordis.patch.yml` 对应行的 `config` 下：

| 字段 | 默认 | 含义 |
|---|---|---|
| `enabled` | `true` | `false` 整体停用 |
| `skills` | `true` | `false` 只停用技能注册 |
| `projectScope` | 不设置（全部 25 条可见） | `dart` → 只列 `dart-*`（15 条）；`flutter` → `dart-*` + `flutter-*`（25 条，Dart 技能在 Flutter 项目里同样成立） |
| `sources` | 见 `src/sources.js` 的 `DEFAULT_SOURCES` | 覆盖来源清单，每项 `{ id, dir, include, exclude, scopes, rankBase }`；`dir` 相对本包根目录或绝对路径；`include`/`exclude` 为技能名前缀 |

默认来源：

```js
{ id: 'dart',    dir: '../Agent Skills for Dart/skills',  include: ['dart-'],    exclude: [],        scopes: ['dart', 'flutter'], rankBase: 200 }
{ id: 'flutter', dir: '../Flutter Agent Plugins/skills',  include: ['flutter-'], exclude: ['dart-'], scopes: ['flutter'],        rankBase: 300 }
```

## 行为约定

- **只读**：不写上游任何文件；`get()` 只按当前扫描到的技能名找文件，不信任任意 locator 路径。
- **无缓存**：`list()` 每次现扫目录、现读 frontmatter；`get()` 每次现读 `SKILL.md` 正文。上游改了下次调用即生效。
- **容错**：来源目录不存在、`SKILL.md` 读不到、缺 `description` → 记 warn 并跳过，不抛错、不影响其他技能；`get()` 时文件消失返回 `undefined`。
- **同名保护**：`dart-*` 只从 Dart 仓取、`flutter-*` 只从 Flutter 仓取；若配置导致同名重复，保留先出现的来源并 warn。
- **版本追溯**：`apply()` 时本地只读读取每个来源仓库的 `git rev-parse --short HEAD` 记一行日志，不联网。

## 本地安装与依赖

```bash
# 新电脑拉项目时带上两个上游 submodule
git clone --recurse-submodules <jia-tools 仓库地址>
# 已经普通 clone 过：补初始化
git submodule update --init --recursive

# 工作目录在 jia-tools 根目录下，两个上游目录与 dsh-dart-flutter 并排
dsh plugin --profile web add I:/project/jia-tools/dsh-dart-flutter
# 或不起 profile：dsh web --patch ./cordis.patch.yml
```

```bash
cd dsh-dart-flutter
npm test

# 手动把两个上游更新到远端最新：submodule update --remote，并把新 gitlink 暂存到根仓库
# 脚本不会自动 commit，检查后在根仓库 git commit
npm run refresh
```

没有初始化 submodule 时，两个上游目录为空，插件启动只 warn 并跳过对应来源，不会崩溃。

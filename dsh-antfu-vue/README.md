# dsh-antfu-vue

DSH 插件：**antfu/skills 中 Vue 生态技能的只读引用盒子**。

插件自己不保存、不复制、不同步技能正文：每次调用时直接读取工作区里 `antfu-vue` 仓库的工作树，所以你只要把上游更新到最新，插件读到的就是最新（宿主进程启动后读取；本插件自身不缓存）。上游在 `jia-tools` 根仓库里以 **git submodule** 引用（GitHub 上显示为带箭头的引用文件夹），钉住上游 commit。

默认暴露 9 条从官方文档生成的 Vue 生态技能：`vue`、`pinia`、`nuxt`、`vite`、`vitest`、`vitepress`、`unocss`、`pnpm`、`nitro`；排除 9 条 `antfu*` 个人工作流（PR 评审、issue 分流、仓库安全等）。上游新增/删除技能自动出现在目录里，不维护静态清单。

## 目录

```
dsh-antfu-vue/
├── package.json          # dsh.bundle.patch 挂载入口，npm test / npm run refresh
├── cordis.patch.yml      # 宿主平面插一行 id: antfu-vue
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
| `projectScope` | 不设置（全部 9 条可见） | `vue` / `vue3` / `nuxt` → 9 条可见；其他值 → 0 条 |
| `sources` | 见 `src/sources.js` 的 `DEFAULT_SOURCES` | 覆盖来源清单，每项 `{ id, dir, include, exclude, scopes, rankBase }`；`dir` 相对本包根目录或绝对路径；`include`/`exclude` 为技能名前缀 |

默认来源：

```js
{ id: 'antfu-vue', dir: '../antfu-vue/skills', include: [], exclude: ['antfu'], scopes: ['vue', 'vue3', 'nuxt'], rankBase: 400 }
```

想暴露全部 18 条（含 `antfu-*` 工作流），在配置里覆盖 `sources`，例如：

```yaml
config:
  sources:
    - id: all
      dir: ../antfu-vue/skills
      include: []
      exclude: []
      scopes: [vue, vue3, nuxt]
```

插件会尊重上游的调用策略标记：`disable-model-invocation: true`（如 `antfu-dispatcher`）会映射为 `modelInvocable: false`。

## 行为约定

- **只读**：不写上游任何文件；`get()` 只按当前扫描到的技能名找文件，不信任任意 locator 路径。
- **无缓存**：`list()` 每次现扫目录、现读 frontmatter；`get()` 每次现读 `SKILL.md` 正文。上游改了下次调用即生效。
- **容错**：来源目录不存在、`SKILL.md` 读不到、缺 `description` → 记 warn 并跳过，不抛错、不影响其他技能；`get()` 时文件消失返回 `undefined`。
- **同名保护**：配置导致同名重复时保留先出现的来源并 warn。
- **版本追溯**：`apply()` 时本地只读读取来源仓库的 `git rev-parse --short HEAD` 记一行日志，不联网。

## 本地安装与依赖

```bash
# 新电脑拉项目时带上上游 submodule
git clone --recurse-submodules <jia-tools 仓库地址>
# 已经普通 clone 过：补初始化
git submodule update --init --recursive

# 工作目录在 jia-tools 根目录下，antfu-vue 目录与 dsh-antfu-vue 并排
dsh plugin --profile web add I:/project/jia-tools/dsh-antfu-vue
# 或不起 profile：dsh web --patch ./cordis.patch.yml
```

```bash
cd dsh-antfu-vue
npm test

# 手动把上游更新到远端最新：submodule update --remote，并把新 gitlink 暂存到根仓库
# 脚本不会自动 commit，检查后在根仓库 git commit
npm run refresh
```

没有初始化 submodule 时，`antfu-vue` 目录为空，插件启动只 warn 并跳过来源，不会崩溃。

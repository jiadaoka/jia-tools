# AGENTS.md

本仓 `dsh-wshobson-python`：DSH 插件，把 wshobson/agents 中 `python-development` 插件的 16 条 Python 技能作为**只读引用**暴露给宿主。

## 边界

- 本插件是独立包：不 import、不读取其他插件（包括 `dsh-dart-flutter`、`dsh-antfu-vue`、`dsh-dev`），共用能力在本仓各自实现。
- 上游仓库（`../agents`，即 `wshobson/agents`）在 jia-tools 根仓库里是 git submodule，只读：不得修改、复制技能正文或提交变更；升级上游用 `npm run refresh`（`git submodule update --remote` + 暂存 gitlink），由人在根仓库 commit。
- 默认只暴露 `plugins/python-development/skills` 下 16 条；上游仓库里其他技术栈插件的技能不得纳入默认来源。
- 需要子集时通过配置覆盖 `sources`（`include` / `exclude` 前缀），不改默认代码。

## 设计约束

- 不维护静态技能清单，按目录扫描发现；`name` 取目录名，`scope` 按来源配置派生，`rank` 按来源内名称排序 + `rankBase` 生成。
- 不缓存正文与描述：`list()` 现扫现读，`get()` 现读文件；上游更新无需重建。
- `markdown.js` 自己解析 frontmatter，必须支持 `>-` / `|-` / `>` / `|` 块标量与单双引号转义，并支持 `disable-model-invocation` / `user-invocable` 字段。
- 来源目录缺失或单个技能损坏只 warn 并跳过，不能让启动失败；`get()` 文件消失返回 `undefined`。
- 只读，绝不写入上游；`get()` 只加载当前扫描到的技能名。
- 修改后跑 `npm test`，保持 smoke 断言通过；新增行为补测试。

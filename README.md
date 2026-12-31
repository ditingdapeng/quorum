# Quorum

独立的 Agent 行为评测引擎。Quorum 准备工作区，调用 Gauntlet 驱动被测 Agent，采集执行轨迹，再把评委结论和程序检查合成一个可追溯的结果。

## 离线验收

在仓库根目录运行，需要 Bun ≥ 1.3.13、Git、Bash 和常用 Unix 工具。

```bash
bun install --frozen-lockfile --ignore-scripts
bun run quorum list
bun run quorum check
bun test test/standalone.test.ts
bun run check
```

前三条安装依赖、列题、校验题目。第四条使用测试替身，不需要模型、账号或 Superpowers。最后一条执行类型检查、代码规范检查、题目校验和全部测试。

| 示例 | 检查目标 | 离线测试中的预期 |
| --- | --- | --- |
| [hello-world](scenarios/hello-world/story.md) | 文件内容精确匹配 | 写入正确文件，判 `pass` |
| [deterministic-check](scenarios/deterministic-check/story.md) | 交付可解析的 JSON | 评委认可但文件缺失，判 `fail` |
| [behavioral-check](scenarios/behavioral-check/story.md) | 只读且不使用 Bash | 使用禁止工具判 `fail`，缺少必需轨迹判 `indeterminate` |

## 真实运行

真实评测另需安装兼容的 `gauntlet`、被测 Agent CLI 和相应终端工具。运行可能执行任意代码并产生费用，限可信题目和隔离环境。不要向工作区提供生产权限。

按 [无密钥示例](credentials.example.yaml) 在根目录新建 `credentials.yaml`，核对模型、路由和各 Agent 默认配置。配置只写环境变量名，密钥由运行环境注入。没有本地配置时，`quorum check` 仅校验示例，不代表已授权运行。以 Claude 为例，`claude_api` 使用 `QUORUM_SUBJECT_API_KEY`，Gauntlet 另需评委授权和可用模型。

```bash
bun run quorum run hello-world --coding-agent claude --credential claude_api
bun run quorum show --json
bun run quorum costs --with-gauntlet
bun run quorum run-all --coding-agents claude --credentials claude_api --jobs 1
```

默认从 `scenarios/` 取题。普通本地题默认不加载 Superpowers，可用 `--superpowers-root <path>` 显式启用。批量默认跳过草稿。结果保存在 `results/`，可能包含敏感材料，不能直接发布。

## 开发与来源

[执行链与结果排查](docs/architecture.md) · [如何写题](docs/scenario-authoring.md) · [适配器边界](docs/adapter-development.md)

本项目从本地 Superpowers Evals 的 Quorum 0.1.0 提取，保留 Bun/TypeScript 源码运行方式。非官方独立发行版，不包含业务题库、生产配置、历史结果、仪表盘或云调度服务。上游快照根目录未附独立许可证，公开分发前需确认许可。

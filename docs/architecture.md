# 一次评测如何产生结论

1. [CLI](../src/cli/index.ts) 解析题目、Agent 和运行配置。[批量调度](../src/run-all/index.ts) 按题目、Agent 和凭据生成矩阵，各项在独立子进程中运行。
2. [运行器](../src/runner/index.ts) 分配结果目录和临时 HOME，执行 `setup.sh` 和 `pre()`。前置条件不成立时不能归责给 Agent。
3. Gauntlet 驱动被测 Agent。传统题由 Gauntlet-Agent 驱动并评分，对话模式可将交互与评估拆成两个角色，见 [conversation.ts](../src/runner/conversation.ts)。
4. [采集器](../src/capture/index.ts) 标准化新增会话日志。`post()` 检查工作区和工具轨迹。[合成器](../src/composer.ts) 对照检查清单和评委结论，漏执行的检查不能算通过。

| 单题结论 | 退出码 | 如何解释 |
| --- | --- | --- |
| `pass` | 0 | 评委通过，程序检查符合要求 |
| `fail` | 1 | 评委或后置检查有明确的不符合项 |
| `indeterminate` | 2 | 运行或证据不可靠，例如前置失败、评委未完成、必要轨迹缺失或缺少检查记录 |

启动前拒绝可能没有结果目录。已有结果用 `bun run quorum show <id>` 查看 `verdict.json` 的 `final_reason`、`error.stage` 和 `checks`，再对照 `trajectory.json`、`coding-agent-workdir/` 和评委记录。批次索引在 `results/batches/<batch-id>/results.jsonl`。批量命令完成不等于各题通过。缺失用量不等于零成本。

独立 CLI 在 Linux 和本地 macOS 读取资源实况。至少需要 2 GiB 可用磁盘、1 GiB 可用内存及 256 个进程位置。macOS 采用系统报告的空闲内存。资源不足时先释放资源或换隔离环境。托管配置仍遵循 Linux 约束。测试资源样本不能用于真实评测。

`src/campaign/` 与 `src/appliance/` 保留引擎需要的锁、父子进程校验和资源预检等模块，不提供托管平台命令。本地结果不等同于云端冻结证据。做版本对照时应固定题库、评委、模型和工具环境，分别记录各版本的运行 ID。

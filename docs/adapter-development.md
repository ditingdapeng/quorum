# 接入一个 Agent

只更换模型或路由时优先修改配置。新的启动协议或轨迹格式才需要新适配器。

1. 参考 [DSH 配置](../coding-agents/dsh.yaml)，在 `coding-agents/` 描述二进制、临时 HOME、日志路径、默认路由和目标操作系统。
2. 在同名 `-context/` 目录提供 `HOWTO.md` 和 `launch-agent`。在 [agents](../src/agents/index.ts) 接入启动和隔离逻辑，不要让进程继承无关凭据。
3. 在 [normalize](../src/normalize/) 把日志转成 ATIF，确认 [capture](../src/capture/index.ts) 能定位本次新增日志。用脱敏样本验证工具名、参数及调用顺序。
4. 用临时工作区和模拟 Gauntlet 验证通过、失败、缺证据，再单独验证真实 CLI。参考 [端到端测试](../test/standalone.test.ts)。

驱动与语义判分仍依赖 Gauntlet，尚未完全插件化。命令行适配不等于完整的异步业务接入，工单、消息和回执的结束条件要另行定义。

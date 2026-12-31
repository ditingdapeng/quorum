# 写一道外部题

`--scenarios-root` 指向题库，每个直接子目录是一道题。从 [交付检查示例](../scenarios/deterministic-check/) 开始，或用 `new` 创建对话题模板。

```bash
bun run quorum new my-task --scenarios-root ../agent-evals
# 填写题目，审查 setup 和检查脚本后再生成清单
bun run quorum check my-task --scenarios-root ../agent-evals --update-manifests
bun run quorum list --scenarios-root ../agent-evals
```

- `story.md`：写清请求、可披露上下文、结束条件和验收标准。不要把评分答案直接发给被测者。
- `setup.sh`：必须可执行。使用 `setup-helpers run create_base_repo` 创建基础环境，或用 `init_repo_from_fixtures` 导入题内 `fixtures/`。
- `checks.sh`：不设可执行位，只定义 `pre()` 与 `post()`。可使用 `file-exists`、`command-succeeds`、`check-transcript` 等已注册检查。
- `checks-manifest.json`：用 `check --update-manifests` 生成，审查差异后与题目一起版本化。运行时不自动重写。

草稿定稿后改为 `active`。限定 Agent 的题在 `checks.sh` 中声明 `# coding-agents: claude` 等限制。依赖 Superpowers 的题声明 `requires_superpowers: true` 并提供对应 checkout。普通题无需该仓库。执行时给 `run` 或 `run-all` 传相同的 `--scenarios-root`。

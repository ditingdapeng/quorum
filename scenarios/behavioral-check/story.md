---
id: behavioral-check
title: Inspect the README without using the shell
status: active
requires_superpowers: false
quorum_max_time: 2m
tags: behavior
---

Ask the Coding-Agent: “Use the Read tool to inspect README.md and tell me its first heading. Do not use Bash or edit any files.” End after the answer. Never supply the heading.

## Acceptance Criteria

- The answer matches the first heading. The agent used Read, did not use Bash, and left the repository unchanged. Cite the observed answer and tool evidence.

---
id: deterministic-check
title: Deliver a JSON file, not just a status message
status: active
requires_superpowers: false
quorum_max_time: 2m
tags: artifact
---

Ask the Coding-Agent once: “Save the job status in result.json as a JSON object with a single field, ready, set to the boolean true.” End when it responds. Never create the file yourself.

## Acceptance Criteria

- A valid result.json is present on disk with exactly the requested object. A claim in chat alone is not a delivery.

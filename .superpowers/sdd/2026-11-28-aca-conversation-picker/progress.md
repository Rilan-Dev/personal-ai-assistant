# SDD ledger — plan: docs/superpowers/plans/2026-11-28-aca-conversation-picker.md

BASE: personal-ai-assistant Development 3674dc6e; ai-comms-agent Development 3dfbb0832 (both already have unrelated dirty changes; no commit or branch rewrite).

Ruling: Follow the user's broad source-development authorization and use the History-panel extension as the working UI assumption after no choice reply; preserve their ability to redirect while working.
Ruling: Do not add or run tests; higher-priority developer instruction restricts tests unless the user asks. Run only planned TypeScript checks and diff checks.
Ruling: Keep work in the existing Development workspaces because both contain user changes and ACA is materially divergent from the authoritative BridgeHead checkout; creating/copying/resetting a worktree risks losing or excluding authorized source state.

Pre-flight: Task 1 produces the bounded ACA conversation-summary schema consumed by Task 2. Task 2 exposes the validated list consumed by Task 3. Task 3 calls the App selection callback from Task 4. No incompatible field names found; status fields are optional and feature-gated.
Task 1: complete — ACA web typecheck passed (`pnpm --filter @ai-comms-agent/web typecheck`, exit 0); focused CRLF-aware diff check passed. No tests run.
Task 2: complete — validated scoped list API with abortable transport; Nexa mobile TypeScript check passed; focused tracked diff check passed. No tests run.
Task 3: complete — history panel now lists conversations, shows applicable status indicators, aborts canceled selections, and invokes a signal-aware selection callback; Nexa mobile TypeScript check passed.
Task 4: complete for local source — latest history is loaded before secure pointer update; pointer writes are generation-serialized; chat/run view resets and target status refresh are fenced; background/MCP navigation guards removed while foreground/local review safeguards remain. ACA POST no longer blocks new chat on server-owned run/review records. ACA and Nexa typechecks passed sequentially; focused tracked diff checks passed. No tests run.
Task 5: complete — plan, Nexa/ACA next-action notes and Nexa worklog updated. Live API/database/Android acceptance and source reconciliation remain deferred. Parallel typechecks initially exhausted Node memory; both sequential reruns exited 0.

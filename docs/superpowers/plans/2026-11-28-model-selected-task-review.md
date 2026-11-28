# Route saved task requests through the agent

> Preserve existing user data and all unrelated dirty worktree changes.

**Goal:** Remove the fixed native phrase-to-read task executor from Nexa's saved Tasks panel. A saved request should enter the normal Chat flow, where the configured agent selects registered tools and existing approvals and Android checks remain authoritative.

**Architecture:** The Tasks panel stores and displays requests only. Its action opens Chat with the saved text in the composer; the owner still presses Send. Chat then uses the local `AgentHarness` or ACA's shared server registry. The panel cannot claim a task ran, execute a native read, or resume an old native plan. Keep current registered tool-ID executors for the exact model-selected calls they receive.

## Scope

- [x] Remove the Tasks panel's static battery/storage/status classifier and direct Run/Continue calls.
- [x] Add an explicit “Review in Chat” action that places the saved request in the composer without sending it.
- [x] Remove the now-unreachable React Native bridge and Kotlin implementation for fixed native read-plan execution; preserve proposal history, cancellation, revocation, redaction, and model-selected read journaling.
- [x] Keep legacy stored step/event history visible but inert; do not delete it or automatically replay it.
- Do not run tests. Run Nexa typecheck and Android Kotlin compile, then inspect the production source call graph and update the architecture/worklogs.

## Review checks

- No production call path maps saved free text to a native tool ID and executes it.
- Opening a saved request changes only Chat navigation and composer text.
- The owner must still send in Chat; only the configured planner can select a registered tool.
- Existing model-selected `executeRegisteredReadTool` remains available and retains durable no-replay evidence.

## Verification

- Nexa root/mobile/agent-runtime TypeScript check passed.
- Android `:app:compileDebugKotlin` passed after removing the stale goal-to-tool matcher.
- Production source scan found no fixed native review-plan or phrase-classifier entry points; the old database plan-admission bridge is removed. The internal metadata validator remains available to existing instrumentation fixtures, but no React Native production API or UI action reaches it.
- Tests, provider calls, device acceptance, migrations and deployment were not run.

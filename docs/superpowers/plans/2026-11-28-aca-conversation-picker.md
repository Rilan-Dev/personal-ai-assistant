# Nexa saved ACA conversation picker implementation plan

> **For agentic workers:** Use `superpowers:executing-plans` to implement this plan task-by-task. Tasks remain in the current session; do not delegate.

**Goal:** Let Nexa owners browse and continue saved ACA chats while durable ACA work remains bound to and continues in its original conversation.

**Architecture:** ACA remains authoritative for conversation identity, background runs, MCP review and saved context. ACA exposes bounded conversation metadata plus actor-scoped activity indicators; Nexa validates the response, persists the selected conversation securely, and renders only bounded user-facing history. Navigation never cancels or replays server work.

**Tech Stack:** ACA Next.js route, shared PostgreSQL repository, Nexa React Native/TypeScript client and UI, existing Android secure ACA session vault.

**Spec:** `docs/superpowers/specs/2026-11-28-aca-conversation-picker-design.md`

## Global Constraints

- No shell, terminal, filesystem, repository editing, or coding-agent workspace features enter Nexa.
- ACA remains the only owner of MCP connector credentials, authorization and remote tool execution.
- Conversation list responses contain no transcript text, tool arguments, checkpoint JSON, or MCP credentials.
- Selecting a conversation cannot cancel, resume, replay, or approve work.
- Foreground ACA streaming and local Android approval/unknown-outcome safeguards remain intact.
- Do not apply migrations, enable flags, change the server, deploy, or push as part of this source task.
- Do not add or run tests; use focused typechecks and diff checks only.

## Review Focus

- A mobile bearer cannot list another organization or agent's chats or activity indicators.
- A malformed or oversized list response cannot replace the selected chat or render untrusted structured payloads.
- Leaving an active ACA background run does not cancel it; returning restores its status and controls without replay.
- An unresolved MCP review remains attached to its original chat and never becomes an approval through navigation.
- Late status/history responses from an old selection cannot overwrite the currently selected conversation.

---

### Task 1: ACA bounded conversation-list endpoint

**Files:**
- Modify: `../ai-comms-agent/apps/web/src/app/api/chat/conversation/route.ts`

**Interfaces:**
- Add `conversationsOnly=true` as a GET mode, mutually exclusive with `historyOnly`, `activityOnly`, and `backgroundOnly`.
- Return `{ conversations: Array<{ id, organizationId, agentId, channel, subject, createdAt, updatedAt, lastMessageAt, activeRunStatus?, followUpStatus?, needsMcpReview? }> }` with `Cache-Control: private, no-store`.
- `activeRunStatus` is one of `queued`, `running`, `pause_requested`, `paused`, or `cancel_requested`; `followUpStatus` is `queued` or `promoted`; `needsMcpReview` is boolean. Each status field is omitted when its feature gate is off.

- [x] Add list-only query validation and return before transcript loading.
- [x] Validate the selected organization and agent through the existing authorization path.
- [x] Reuse `listChatConversations(..., 40)` and fetch run/follow-up/review indicators in at most three additional scoped queries, filtered by the current actor and returned conversation IDs.
- [x] Keep the response metadata-only, bounded, and no-store; preserve all existing GET modes.
- [x] Run `pnpm --filter @ai-comms-agent/web typecheck` and focused `git diff --check`.

### Task 2: Validated Nexa conversation-list client

**Files:**
- Modify: `apps/mobile/src/native/acaChat.ts`

**Interfaces:**
- Add `AcaChatConversationSummary` matching Task 1's response.
- Add `listAcaChatConversations(session, { organizationId, agentId }): Promise<AcaChatConversationSummary[]>`.

- [x] Build the scoped list URL using the existing ACA origin/session validation and bearer transport; support an abort signal for stale list requests.
- [x] Validate a maximum of 40 unique UUID rows, exact organization/agent/channel scope, bounded nullable subjects, valid timestamps, known run/follow-up statuses, and boolean review metadata.
- [x] Reject duplicate, cross-scope, malformed, or oversized responses without exposing raw ACA payload text; preserve the server's recency ordering based on `COALESCE(lastMessageAt, updatedAt)` and ID tie-break.
- [x] Run `npm run typecheck --prefix apps/mobile` and focused `git diff --check`.

### Task 3: Extend the History panel into a conversation picker

**Files:**
- Modify: `apps/mobile/src/components/AcaConversationHistoryPanel.tsx`

**Interfaces:**
- Add an `onSelectConversation(summary: AcaChatConversationSummary, signal: AbortSignal): Promise<void>` prop.
- Keep the current paginated text-only history viewer for the selected conversation.

- [x] Load the recent list on panel open, display the current-chat marker, subject/fallback title, last activity time, and all applicable safe run/follow-up/review badges.
- [x] Provide accessible loading, empty, failure, and selection-pending states; never render message bodies or tool payloads in list rows.
- [x] Await the parent selection callback and close only after it succeeds; keep the current conversation selected if loading or persistence fails, and abort a canceled selection.
- [x] Run `npm run typecheck --prefix apps/mobile` and focused `git diff --check`.

### Task 4: Safe conversation switching and background continuity

**Files:**
- Modify: `apps/mobile/App.tsx`
- Modify: `../ai-comms-agent/apps/web/src/app/api/chat/conversation/route.ts`

**Interfaces:**
- Add an App-level `selectAcaConversation(summary)` flow that returns only after the history page and secure session update succeed.
- Add a conversation-selection generation fence used by conversation switches, new chats, target changes, and async background/turn refreshes.

- [x] Load the target's latest 20 text-only messages before switching; verify the response matches the selected organization, agent, and conversation.
- [x] Persist the selected conversation pointer through a serialized, generation-checked secure-session write, update `acaConversationRef`, replace chat messages with the returned user/assistant rows, mark shortened messages, clear stale per-conversation UI/run state, and refresh status for the new target.
- [x] Ignore late status/history responses and stale queued pointer writes from a prior generation so they cannot switch the saved or visible conversation back.
- [x] Keep switching disabled during a foreground ACA stream or unresolved local Android approval; preserve the local unknown-outcome review gate.
- [x] Allow New Chat and conversation switching while a durable ACA run or MCP review remains in the prior conversation. ACA leaves those records server-owned and attached to the old chat; Nexa stops polling while away and restores status on return, with no cancel or replay.
- [x] Run ACA web and Nexa mobile TypeScript checks plus focused diff checks.

### Task 5: Record source status and remaining acceptance

**Files:**
- Modify: `docs/project-control/NEXT_ACTION.md`
- Modify: `docs/project-control/WORKLOG.md`
- Modify: `../ai-comms-agent/docs/project-control/NEXT_ACTION.md`

- [x] Record the exact files and changes, commands actually run, and the unverified live/device/database acceptance.
- [x] Recheck both repos' targeted diffs; do not claim runtime acceptance from typechecks.

## Deferred acceptance

After local source reconciliation to the authoritative ACA Development checkout, verify bearer scope, bounded list fields, feature-gated status indicators, list pagination, secure selection restore, run continuation across chat switching, MCP-review return path, and Android rendering against an isolated authorized ACA stack. Keep current migrations and feature flags gated until those acceptance checks and the separate release process.

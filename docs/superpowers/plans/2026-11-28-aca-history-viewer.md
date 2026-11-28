# ACA Conversation History Viewer Implementation Plan

> **For agentic workers:** Execute this plan inline, task by task. Preserve all existing dirty worktree changes.

**Goal:** Let a Nexa owner inspect the saved ACA conversation in a separate, paginated view without mixing it with device-local messages.

**Architecture:** ACA exposes a dedicated authenticated history-only GET mode that returns a bounded page of user/assistant text and stable message IDs, excluding structured checkpoint payloads and unrelated conversation lists. Nexa fetches pages only after an explicit owner action, validates the response, and renders it in a separate modal; the transcript is never copied into local chat state or local model context.

**Tech Stack:** ACA TypeScript/Postgres API, Nexa React Native/TypeScript.

**Spec:** `docs/architecture/AUTONOMOUS_ASSISTANT_IMPLEMENTATION_PLAN.md`, product boundary and Chat/voice UI workstream.

## Global Constraints

- ACA remains the source of truth for business conversation history and context.
- Every history request must pass current mobile bearer authentication, organization permission, and selected agent/conversation checks.
- Never return `content_json`, tool arguments, checkpoints, provider secrets, or other users' conversations.
- Use keyset pagination ordered by `(created_at, id)`; do not use offsets.
- Load history only after the owner opens the viewer; do not fetch it during app startup.
- Keep ACA history out of Nexa's local `messages`, encrypted BYOK transcript, and local planner context.
- Do not apply migrations, enable flags, change the remote server, or run test suites.

## Review Focus

- A malformed or foreign `beforeMessageId` must not cross conversation or tenant boundaries.
- A page must remain within response limits even when messages contain long or non-ASCII text.
- A conversation with no messages must show a useful empty state.
- Opening the viewer after a new ACA turn must refresh the newest page without duplicating existing rows.
- Changing the selected organization, agent, or conversation must clear the previous transcript from the viewer.

---

### Task 1: ACA bounded history page — complete

**Files:** `packages/db/src/conversation/repository.ts`, `packages/db/src/index.ts`, `apps/web/src/app/api/chat/conversation/route.ts`

- Add a keyset-paged repository function scoped by organization and conversation.
- Return at most 20 user/assistant rows, content capped to 6,000 characters per row, `truncated`, `hasMore`, and the oldest returned message ID as the next cursor.
- Select only message ID, role, content, timestamp, and conversation ID; omit `content_json`.
- Add mutually exclusive `historyOnly=true` routing, require the explicit conversation ID, and retain existing authorization and no-store behavior.
- Reject malformed cursors and return not-found when a cursor does not belong to the requested conversation.

### Task 2: Nexa history API client — complete

**Files:** `apps/mobile/src/native/acaChat.ts`

- Add a typed `AcaConversationHistoryPage` parser for the bounded response.
- Add `getAcaConversationHistory(session, { organizationId, agentId, conversationId, beforeMessageId? })` using the existing bearer transport and a 1 MB response cap.
- Validate UUID scope, roles, timestamps, message lengths, truncation markers, page limit, and cursor shape.

### Task 3: Separate Nexa history viewer — complete

**Files:** `apps/mobile/src/components/AcaConversationHistoryPanel.tsx`, `apps/mobile/App.tsx`

- Add an accessible owner-opened modal with a labeled ACA organization/agent/conversation boundary.
- Load the newest page on open; prepend earlier pages on demand; refresh the newest page on each open and merge by message ID.
- Render user and assistant messages with timestamps and explicit truncation labels.
- Key/reset the component by selected ACA scope and conversation ID. Do not append any history row to Nexa's local chat messages.
- Update the saved ACA conversation checkpoint in React state when the first stream event creates it, so the viewer becomes available immediately.

### Task 4: Verify source and record the boundary — source checks complete

ACA workspace `pnpm typecheck`, Nexa `npm run typecheck`, and CRLF-aware focused diff checks passed. No tests, migrations, flags, live APIs, device QA, or deployments were run. Both repository worklogs and the autonomous assistant plan record the remaining acceptance work: isolated ACA auth/cursor checks, Android rendering, and original SSE reconnection.

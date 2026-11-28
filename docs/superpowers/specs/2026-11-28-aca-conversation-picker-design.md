# Nexa saved ACA conversation picker

**Status:** Implementation direction selected by the assistant as a working assumption under the owner's broader chat-UI implementation request. The owner may still redirect the UI placement while implementation is in progress.

## Intent

Let Nexa owners find and continue saved ACA conversations from the personal assistant chat. ACA remains the source of truth for conversation identity, policy, MCP reviews, background runs and saved context. Nexa only switches the currently viewed conversation and displays a bounded user-facing transcript.

The current Nexa history panel can read pages from only the selected ACA conversation. It does not list or switch conversations. Nexa also blocks New Chat while a background run is active, even though ACA stores that run independently and can continue it after the owner leaves the conversation. That conflicts with the requested persistent background workflow.

## Goals

- Browse up to 40 recent conversations for the currently authorized ACA organization and assistant.
- Show only conversation metadata, plus a safe active-run or owner-review indicator when the corresponding server feature is enabled.
- Switch to a saved conversation and display its latest text-only history page in Nexa Chat.
- Persist the selected conversation in the secure ACA session so it is restored after app restart.
- Allow the owner to start a new conversation or switch chats while an ACA background run or MCP review remains in another conversation. The server task and review stay attached to their original conversation and are never canceled or replayed by navigation.
- Keep the existing paginated read-only history viewer for older messages.

## Non-goals and safeguards

- Do not add terminal, shell, filesystem, repository-editing, or developer-workspace tools.
- Do not move ACA credentials, MCP connectors, authorization, or execution into the Android client.
- Do not send selected history into Nexa's local BYOK model context.
- Do not include tool arguments, checkpoint JSON, message bodies, or MCP credentials in the conversation list.
- Do not cancel, resume, replay, or approve a task as a side effect of selecting a conversation.
- Keep foreground-turn, unresolved local Android approval, and unknown-outcome safeguards intact.

## Approaches

1. **Extend the existing ACA History panel (selected working assumption).** Add a recent-conversation list before the existing transcript viewer, and a parent callback that safely switches Nexa's active ACA conversation. This keeps chat navigation and transcript review in one place and reuses existing owner-scoped API calls.
2. **Add a separate top-bar conversation switcher.** This gives faster navigation but duplicates state and controls beside the current History panel.

The first approach follows the existing Nexa screen. It adapts OpenCode's recent-session ordering and OpenHands Canvas's conversation-list navigation to the personal-assistant domain; it does not copy coding-workspace concepts or bring in another UI/runtime framework.

## Proposed behavior

1. Add a lightweight `conversationsOnly=true` ACA GET mode. It returns at most 40 ordered conversation summaries and no transcript or structured message payloads. The route authorizes the requested organization and agent before reading rows.
2. When enabled, the server adds only safe, actor-scoped status metadata: the active background-run state, a queued/promoted follow-up indicator, and whether the requesting owner has an unresolved MCP review in that conversation. With those features disabled, the status fields are absent.
3. The Nexa History panel loads the list, labels the current chat, and lets the owner select another row. The selected conversation is validated against the active organization and assistant before use.
4. Nexa stores the selected conversation pointer, updates its in-memory scope, clears stale per-chat UI state, and loads the newest 20 text-only messages through the existing history endpoint. The existing panel can page older messages.
5. Background work remains server-owned when the owner switches away. Selecting that conversation again reloads its persisted run and turn activity. New Chat does not reject solely because a background run or MCP review remains in the prior conversation.
6. Switching is disabled while a foreground ACA request is actively streaming or a local Android owner approval is open. Uncertain external outcomes still require review and are never automatically retried.

## Constraints and implementation calls

- Reuse ACA's bearer identity adapter, chat repositories, history-page projection and Nexa secure session vault.
- Keep the endpoint bounded, `no-store`, and scoped to the selected assistant.
- Treat missing, malformed, duplicate, cross-agent or out-of-order response data as unavailable; retain the currently selected conversation on failure.
- Treat each conversation as its own background-run and MCP-review context. The single visible Nexa run tracker is refreshed for the newly selected conversation; the ACA worker continues independently.
- Local source and the BridgeHead Development checkout currently differ. This work stays local until source reconciliation and separate release acceptance.

## Acceptance evidence required

- ACA web and Nexa mobile TypeScript checks.
- Isolated API checks for tenant/agent scope, bounded response shape, text-only history, invalid cursors and status-field feature gates.
- Android UI acceptance for list ordering, current-chat marker, switch behavior, owner-review indicator, background-run indicator, and secure selection persistence.
- Verify a background task continues while Nexa views another chat and can be restored in its original conversation without replay.
- Verify no conversation-list payload includes message text, tool arguments, or structured checkpoint data.
- No migration is needed for the picker; existing background and MCP migrations and feature flags stay gated by their current acceptance requirements.

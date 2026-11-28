# Agentic harness source review — October 31, 2026

## 2026-11-15 — Floating overlay execution-context fix
- Rechecked LangGraph.js `HEAD` at `fa426b293b6ecccbf62b4f262475777b4bf86673`:
  `libs/langgraph-core/src/graph/state.ts` still defines `StateGraph` and its
  compile/invoke graph API. The repository `LICENSE` is MIT. The existing
  Node planner continues to reuse that stable API; this Android fix does not
  add another planner or change model tool schemas.
- Rechecked Deep Agents JS `HEAD` at
  `9eaca89a25fd050beb19b7e3f13be6f00bbb161d`:
  `libs/deepagents/src/agent.ts` still exposes `createDeepAgent`; the
  repository `LICENSE` is MIT. It is not adopted: its generic middleware and
  tool loop do not provide Android window identity or the phone's durable
  one-shot action audit.
- The fix remains in the existing Kotlin screen-action executor. Floating
  overlay execution may proceed only when the existing exact, consumed
  owner-approved step is present, Screen Assist is bound, the phone is
  unlocked, the owner has not paused actions, and a fresh external window
  target is grounded. No OS permission, approval, target validation, or
  journal fence is bypassed.

## 2026-11-06 — Dynamic Android task ingress source check
- Rechecked LangGraph.js HEAD `4030632d3d58a22601fdd1fa3be35b805a76f6a1`: `libs/langgraph-core/src/graph/state.ts` still exports `StateGraph` with node/edge construction and `.compile()`; MIT license at repository `LICENSE`. The app already uses the installed LangGraph package only in the Node planner. This milestone reuses that existing planning boundary and does not run a second graph in Android.
- Rechecked Deep Agents JS HEAD `e80b3af2c842515cf3af2bb59a1f2be8a46d266c`: `libs/deepagents/src/agent.ts` builds `createDeepAgent` with filesystem, task, subagent and summarization middleware and optional human interrupts; MIT license at repository `LICENSE`. Its generic filesystem and tool loop are not adopted for Android screen actions.
- Compared alternatives for this device task: OpenAI Agents SDK would add a second tool runner; Pydantic AI and smolagents would require a separate Python process; OpenHands focuses on development environments. None supplies Android's current-window identity, Accessibility node grounding or one-shot native action claims. Keep the existing Node planner plus Kotlin executor boundary.
- For the first Chat milestone, reuse Android's existing launcher-label lookup in `NexaPhoneVoiceTools.findLaunchableApp`, but revalidate the exact resolved package in the native Chat bridge. Do not infer an opened screen from an Intent dispatch or introduce cloud upload of the installed-app list.

## Reviewed upstream code (pinned reading snapshots)
- LangGraph.js: https://github.com/langchain-ai/langgraphjs/tree/959f041dfb8f6bbafa6af3ebb4bc20484a9290da
  - StateGraph, Annotation, START/END, and compile/invoke patterns in upstream
    quickstart docs and graph source.
  - LangGraph package imported via npm, NOT copied/vendored.
  - Upstream MIT license applies; package lock records exact installed version.
- Deep Agents JS: https://github.com/langchain-ai/deepagentsjs/tree/26f190d40f44a2bb498db73e9e98b002bb8554fe
  - `libs/deepagents/src/agent.ts` creates the agent with built-in planning,
    filesystem middleware, skills, subagent and interrupt behavior.
  - `libs/deepagents/src/permissions/enforce.ts` implements filesystem path
    permission matching, whose unmatched rule default is permissive.
  - We do NOT enable Deep Agents' generic filesystem/shell tools on a phone.
    Future adoption must wrap every plugin in an explicit deny-by-default
    capability policy, and never treat model instructions as authorization.
- Other candidates (research, not dependencies yet): OpenAI Agents SDK,
  Pydantic AI, OpenHands SDK, smolagents. Evaluate under the same benchmark
  before adopting; do not simultaneously nest several autonomous loops.

## Reused, concretely
The Node-only `services/agent-runtime` imports actual `@langchain/langgraph`
`Annotation`, `StateGraph`, `START`, `END` and calls the compiled graph.
`provider.ts` reuses the `@langchain/openai` LangChain model adapter for
schema-constrained output, instead of reimplementing provider protocol.
The model graph performs one planning/validation step. A separate
request-to-action intent gate prevents a model from converting unsupported
requests into unrelated device actions. It executes NO native
device action. Phone-side `AgentHarness` owns the bounded observe/act/verify
loop and independently checks tool arguments, in-app grants and approval.

## Why a split runtime
React Native/Hermes mobile must not bundle Node-only graph execution or
cloud provider secrets. The graph runs in a trusted backend process; the
mobile client sends opt-in requests to an owner-specified HTTPS API, receives
a single typed plan, and executes its locally allowlisted tools. Cloud model
inputs contain the user's prompt and redacted outcomes, not raw screens or
contacts. A planning-only server cannot make phone UI calls directly.

## Current limitations / open acceptance gates
- No LangGraph persistence or durable checkpointing. Graph steps are stateless;
  no sensitive phone observations are intentionally stored on the server.
  Durable encrypted on-device session storage belongs to the next milestone.
- No real provider call has been verified: tests inject a deterministic model
  to prove the actual LangGraph graph and HTTP transport loop without secrets.
- OpenAI-compatible providers must support structured output; adapt model
  providers as separate plugins and perform provider compatibility testing.
- Device-side UI intent dispatch is not screen verification.
- Android real-device voice, wake-word, accessibility, WhatsApp messaging,
  iOS/desktop system automation are out of scope for this graph milestone.
- Android signing secrets and local app API tokens must never enter Git.
- Remote planner is OFF by default; credentials are memory-only in the app.
- Third-party MCP tools remain unavailable until plugin sandbox and scopes
  are implemented and security tested.

## Upstream source reuse rule for future work
For every future harness dependency or integration, record upstream repo,
commit/tag, relevant source module, package license, purpose, capability
boundary, tests, and rollback plan. Favor maintained packages over
copy-pasted mutable framework internals. Always test tool hallucinations,
prompt injection in tool results, output validation, duplicate side-effects,
denied permissions, cancellations and incomplete observations.

## 2026-10-31 — Checkpoint replay and durable local action claims
- Reviewed upstream LangGraph checkpoint `base.ts`, `memory.ts`, and
  functional API idempotency guidance. A side effect that starts but has not
  been checkpointed can execute again on resume unless independently guarded.
- Reused existing LangGraph planning SDK, but implemented Android-specific
  encrypted reservation because a server graph checkpoint cannot atomically
  reserve a private device action.
- `packages/agent-core/src/journal.ts` defines the interface and a test-only
  in-memory implementation. `AgentJournalModule.kt` provides Android
  Keystore AES-GCM and synchronous commit of one-shot action reservations.
- Cross-platform support does not grant external side effects to the Web/iOS
  demo. Android native execution requires its secure journal.
- No deepagents filesystem/shell autonomy adopted. Phone policies remain
  explicit allowlist, fail-closed.
- Details: docs/architecture/DURABLE_ACTION_JOURNAL.md.

## 2026-10-31 — Android voice adapter source boundary
- Reviewed official SpeechRecognizer, RecognizerIntent, TextToSpeech and Voice
  APIs and prior LangGraph/DeepAgents reference source.
- Reused existing LangGraph planning and local approval/tool loop. STT fills
  editable composer only; new audio never bypasses device capability policy.
- No new autonomous agent harness, generic shell tool, or MCP microphone
  access introduced. Full design in docs/architecture/ANDROID_VOICE_PHASE.md.

## 2026-10-31 — Quick Settings invocation (no new agent loop)
- Reviewed Android TileService / StatusBarManager APIs, Android 14
  PendingIntent requirement, Android 13 user-requested tile API and
  lock-screen unlockAndRun. See docs/architecture/ASSISTANT_INVOCATION.md.
- Reused the existing MainActivity and React Native chat interface.
  No autonomous agent runtime, microphone permission escalation, filesystem
  shell tool, or model-controlled invocation was introduced.
- Default Android assistant VoiceInteractionService is still a separate
  OEM-/OS-dependent integration and has not been implemented.

## 2026-10-31 — Battery tool grounding and narrow action surface
- Reused LangGraph.js source at 959f041dfb8f6bbafa6af3ebb4bc20484a9290da
  and compared Deep Agents.js permissions at
  26f190d40f44a2bb498db73e9e98b002bb8554fe.
- Added one pure-read device.battery_status tool, not a generic Android shell
  or unrestricted device status parser. Empty args, exact owner intent,
  bounded percent, no permissions, minimal redacted observations.
- Completion is generated deterministically from validated Android readings.
  The LLM cannot substitute a fabricated battery value.
- See docs/architecture/ANDROID_BATTERY_TOOL.md.

## 2026-10-31 — Android Camera2 physical-world tool
- Reviewed Android CameraManager.setTorchMode / TorchCallback API contracts,
  especially unreliable availability, external app preemption, state events,
  and mandatory listener teardown.
- Reused LangGraph.js 959f041dfb8f6bbafa6af3ebb4bc20484a9290da's
  policy-controlled graph boundary and the existing device-side durable
  AgentHarness/Journal; compared Deep Agents.js permissions at
  26f190d40f44a2bb498db73e9e98b002bb8554fe.
- Added a narrowly typed device.set_flashlight command, no new agent loop.
  Required Android CAMERA permission + in-app hardware grant + one-shot
  approval + verified Camera2 callback before claiming success.
- Details / limitation: docs/architecture/ANDROID_FLASHLIGHT_TOOL.md.

## 2026-11-01 — Mobile UX and Android background-assist layer
- Preserved the already reviewed pinned LangGraph.js state-machine planning
  architecture from 959f041dfb8f6bbafa6af3ebb4bc20484a9290da;
  existing policy, permission checks, exact approval fingerprints and device
  journal remain the only path for any native tool execution.
- Rechecked Deep Agents.js's permission design at
  26f190d40f44a2bb498db73e9e98b002bb8554fe. No permissive
  filesystem shell or default allowlist was imported into Android.
- Added only platform integration adapters, not a competing autonomous
  planner: owner-started microphone Foreground Service and user-armed
  one-time Accessibility screen text capture. Live voice never invokes
  arbitrary Android device tools. Screen text is treated as untrusted and
  must be explicitly reviewed in the editable chat composer before Send.
- Official Android microphone FGS/Accessibility and OpenAI realtime API
  contracts: docs/architecture/MOBILE_UX_BACKGROUND_ASSIST.md.

## 2026-11-01 — Sarvam managed Voice Agents protocol and direct provider
Upstream implementation reviewed: npm sarvam-conv-ai-sdk@0.0.42,
MIT license, downloaded using npm pack and read actual
dist/modules/socket-manager.js, voice-agent.js, utils/message.js,
types/types.js and interfaces/react-native.js. Official reference:
https://docs.sarvam.ai/voice-agents/deploy/sdks/react-native

The native Android implementation reuses verified signed-URL,
PCM16, client.media.audio_chunk, server.media.audio_chunk,
interaction_connected and interruption message contracts.
The SDK's RN audio interface is JavaScript-mediated and has a
react-native-audio-api native peer; a native Android foreground
service was chosen instead so the user-started microphone is
managed by Android independently of the React Native screen.
The app does not install the upstream SDK or assume its
transcript/telemetry callback is privacy-safe: inspected upstream
sources show raw message logging on some parse errors. The native
integration intentionally excludes transcript and text handlers.

Other official model documents:
https://docs.sarvam.ai/api/token-factory/chat-completions
https://docs.sarvam.ai/api-reference/speech-to-text/transcribe
https://docs.sarvam.ai/api-reference/text-to-speech/convert

Chat uses Sarvam-105B JSON-mode completions through the existing
exact-intent Android AgentHarness and approval journal. Speech
dictation/TTS are separate explicitly user-invoked utilities,
not a new autonomous planner. The full-duplex Voice Agent does
not receive Android app or private-device tool capabilities.

## 2026-11-02 — natural-language tool policy and Sarvam live speech bridge

- Verified current LangGraph.js upstream HEAD `959f041dfb8f6bbafa6af3ebb4bc20484a9290da`, MIT. The repository already imports `@langchain/langgraph` StateGraph in `services/agent-runtime/src/graph.ts` (planning-only, no native phone execution). No extra graph runtime is added.
- Verified current Deep Agents JS upstream HEAD `296c10e2516c8b28fa795cd2cd39f37ab376dce2`, source `libs/deepagents/src/agent.ts` (agent construction/human-in-the-loop middleware), MIT. Do **not** install its filesystem/browser/shell tools onto a phone; those are not an Android permission boundary.
- Reviewed Sarvam `sarvam-conv-ai-sdk@0.0.42` (MIT), `dist/types/text.d.ts`, `dist/types/types.d.ts`, `dist/modules/socket-manager.js`. The SDK defines `server.event.transcription` with `role: "user"|"bot"` and `content`. No documented client `function_call_output` for managed CALL sessions was found; the `server.event.tool_call` event is not evidence that a mobile action may be executed. Reused only the officially typed transcript event.
- Alternative frameworks compared at the prior checkpoint (OpenAI Agents SDK, Pydantic AI, OpenHands and smolagents) remain unnecessary here. We have not nested another autonomous model loop.
- Chat now accepts polite single-step owner requests using shared `parseNativeOwnerIntent` to route the request through the existing mobile AgentHarness approval/Keystore journal; model-suggested tool IDs remain independently checked against original owner intent. Compound requests, mismatched arguments and unrecognized applications remain blocked.
- Sarvam realtime remains the owner-selected managed voice turn loop. Nexa listens for user-role transcripts and can **independently propose** a limited app-open action via `NexaVoiceIntentGate` and show Android approval. Bot transcripts, multi-action speech, unknown tools and unsupported phone actions never execute. This is a client-side guarded transcript sidecar, not a complete managed Sarvam model function-tool integration; Sarvam cannot be told the native result without a separately configured, authenticated agent API-tool/webhook bridge.
- Sarvam official documentation (reviewed November 2026): https://docs.sarvam.ai/voice-agents/build/concepts/harness and https://docs.sarvam.ai/voice-agents/build/tools/https-tool. Native mobile actions cannot be made directly from server-to-server Sarvam webhooks without an authenticated per-device command channel and owner-controlled approval.
- No new dependency or new cloud-held private device authorization introduced. The Android listener stores no transcripts, limits repeated requests and actions per session, requires an actual user approval tap to launch an app, and reports Intent dispatch as a request, not verified foreground navigation.


## 2026-11-05 — DSH Superagent task-admission baseline (source only)
- Inspected DeepSeek DSH prototype 8c32a9dc5d72c033816c6a8110b37f40cf94fba4: src/core/model.ts, tickets.ts, ports.ts, engine.ts, src/app/store.ts, effects.ts, outbox.ts, src/policy.ts. MIT licensed; no source copied.
- Inspected LangGraph.js a1d182f065d5cc8802ef6d5c2edd8ef55a9922b5 libs/checkpoint/src/base.ts; existing maintained LangGraph planning dependency remains authoritative on the server.
- Inspected Deep Agents JS 1b56802c3b6608d139f045ecf1486d53881b42b1 libs/deepagents/src/permissions/enforce.ts. Unmatched filesystem rule returns allow; NEVER import it as Android authorization.
- The existing Chat AgentHarness and Kotlin RealtimeVoiceService both own different task/approval paths. The first adaptation adds only a non-executable versioned task-plan binder to packages/agent-contracts/src/task-plan.ts. Android native execution still owns policy/approval.
- Default disabled: NEXA_TASK_V2_ENABLED=false. Models cannot inject approval/risk/evidence or an unrelated owner request. High-risk tools are denied and medium risk needs separate opt-in.
- Full inventory, policy sources and proposed encrypted v3 migration: docs/architecture/NEXA_DSH_SUPERAGENT_SOURCE_ADAPTATION_20261105.md.
- Do NOT copy DSH Node workers into Hermes, introduce generic shell/MCP control, or layer another live autonomous loop.

## 2026-11-05 — Native owner review ingress
- Adapted the previously reviewed DSH task-intake patterns in original Kotlin; no upstream code copied and no duplicate agent loop.
- Chat, Sarvam/OpenAI Voice, Android assistant role, overlay and wake fallback now share the native owner review queue.
- Native origin and exact request are bound to a one-use expiring token; only foreground owner Save creates a review-only encrypted task.
- No new authority is given to models or provider tools. General Voice, Accessibility and messaging execution remain separate and gated.

## 2026-11-06 — Voice checkpoint continuity, no alternate executor

Upstream source checked before this implementation:
- LangGraph.js checkpoint source `libs/checkpoint/src/base.ts`, pinned
  `1631fd895723c4553345ceb5d9fc425b68bda959`, MIT project.
  `CheckpointTuple.pendingWrites` and `WritesSortKey` keep ordering
  metadata; they are not Android OS side-effect authorization.
- Deep Agents JS `libs/deepagents/src/permissions/enforce.ts`, pinned
  `5f42f2df3c814bebbac445c759a34f96c10bc036`, MIT project.
  Its unmatched filesystem rule returns allow; Nexa does NOT reuse this
  as a phone permission or native step grant.
- DeepSeek DSH Superagent Prototype `src/core/engine.ts`, pinned
  `8c32a9dc5d72c033816c6a8110b37f40cf94fba4`, MIT.
  The transactional assignment and event model inspired this adaptation;
  no DSH source was copied, and no worker runtime is installed in Android.

Implementation: `NexaConversationDb.saveTask` now writes its existing
Keystore-encrypted Voice checkpoint and an AUDIT-ONLY
`agent_tasks`/`agent_task_steps` projection in one SQLite transaction.
The projection's policy `voice-checkpoint-audit-v1`, tool identifier
`legacy.voice.checkpoint`, and absence of mandates, approvals or native
observations mean it cannot be executed by the final coordinator. Voice
progress is not represented as independent screen or business verification.
Updates reject stale step indexes, mismatched sessions, changed plan
arguments and attempts to reopen terminal tasks; conflicting task policies
roll back both writes. The unified timeline coalesces the two records by
task ID and continues to show the Voice source as unverified.

This is an incremental convergence of task STORAGE and observability,
not migration of legacy Voice execution ownership. General screen/messaging
steps and shared native scheduling remain separately gated. No new
dependency, database schema version, cloud provider privilege or Android
permission was added.

## 2026-11-06 — Chat notification shade action
- Re-read current LangGraph.js source at commit `abda1bf1a74d60be563e27a293d0c9cd4e8a3215`, MIT license: `libs/langgraph-core/src/graph/state.ts`, `StateGraph` builder and `.compile()` API. The backend graph API is unchanged; this narrow phone action uses the existing `AgentHarness`, not a new graph or agent loop.
- Re-read current Deep Agents JS source at commit `e80b3af2c842515cf3af2bb59a1f2be8a46d266c`, MIT license: `libs/deepagents/src/permissions/enforce.ts`, including `decidePathAccess`. Its filesystem permission rules do not authorize Android Accessibility operations and are not adopted.
- Existing stable API reused: local `AgentHarness.run()` returns `awaiting_approval` for tools with `hasExternalSideEffect: true`; Android's existing one-use journal and owner approval remain authoritative.
- New behavior stays in the existing exact-intent allowlist, React Native native-tool registry, and Kotlin `AccessibilityService.performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS)` adapter. No framework code is copied, no new dependency is added, and no alternative harness is proposed because this request is a single typed Android action.
- Capability boundary: empty arguments, exact single owner intent, bound Screen Assist, foreground Nexa, one-time approval, and no read of SystemUI notification text. The result says Android accepted the request; actual shade visibility is verified by the device UI flow.

### Voice audit retention and startup behavior
- Process-start reconciliation marks abandoned Voice checkpoints uncertain; it does not infer external app success or automatically replay a gesture.

## 2026-11-18 screen-request routing review

- LangGraph.js upstream checked at `langchain-ai/langgraphjs` commit `7257a24f7106ca8b8f5e14da6d1d72197077d6a7`; reviewed `libs/langgraph-core/src/graph/state.ts` and its MIT license. Stable graph APIs (`StateGraph`, `compile`, and `invoke`) remain the relevant integration surface.
- Deep Agents JS upstream checked at `langchain-ai/deepagentsjs` commit `e21fb23ec369c87f79e2bb01ef116f791431d662`; reviewed `libs/deepagents/src/agent.ts`, `libs/deepagents/src/permissions/enforce.ts`, and its MIT license. Stable API reviewed: `createDeepAgent` and permission enforcement.
- No upstream source or API is adopted for the bare “open settings” routing fix. This is a local deterministic screen-planner precedence correction; the Android capability grants, per-action review, and native policy owner remain unchanged. The existing compiled graph and permission boundaries are not modified.
- Terminal voice audit goal/steps/evidence are eligible for explicit foreground owner privacy redaction. Both encrypted representations are cleared in one SQLite transaction, while identity and event/claim evidence remain for non-replay and incident history.
- A minimal metadata flag indicates redaction in Tools without exposing private Voice text.

## 2026-11-06 — Android-only observed app destination, no harness substitution
- Re-inspected LangGraph.js `langchain-ai/langgraphjs@585b78bbc8249014c6d092ff0e38699679b33034`, `libs/langgraph-core/src/graph/state.ts` (StateGraph execution/checkpoint imports; MIT), and Deep Agents JS `langchain-ai/deepagentsjs@2160d187f5d5c330ed83e575ad0f406e98bdada3`, `libs/deepagents/src/agent.ts` (agent/middleware composition; MIT).
- Neither upstream runtime can prove an Android Intent's destination package is visible. We adopt no new packages and copy no upstream code; the existing Kotlin `NexaUiActionJournal` and Android Accessibility service remain the evidence and permission boundaries. Retained rollback: remove the delayed observation call while keeping permanent claimed launch receipts. Tests cover exact-package classification, wrong-kind rejection and no replay.

## 2026-11-07 — Android owner-pause/approval race fence

Source reviewed at the implementation boundary:
- LangGraph.js, `langchain-ai/langgraphjs@03981062e9010b7454b8e9e290455d9d96306db9`, `libs/langgraph-core/src/graph/state.ts`, MIT: graph compilation and state execution remain backend planning concerns, not device-side authorization or Android Accessibility dispatch.
- Deep Agents JS, `langchain-ai/deepagentsjs@2160d187f5d5c330ed83e575ad0f406e98bdada3`, `libs/deepagents/src/agent.ts`, MIT: middleware and agent construction do not provide native Android owner approvals, app/field identity attestation, or one-time journal atomicity.
- Existing on-device `NexaUiActionJournal` and Kotlin action controllers remain authoritative. No upstream code was copied, no new dependency or second agent loop was added.

Implementation boundary: an owner-created UI review captures the native persistent Pause generation. The final one-time Android gesture/Intent uses the same native synchronization boundary as Pause and refuses a stale generation, including Pause followed by Resume. This mitigates a check/dispatch race without introducing Send, arbitrary coordinates, model approvals, automatic retries or a general autonomous device executor. Outcome receipts still distinguish Android dispatch from observed UI changes and verified business results. Rollback: revert only this bounded generation-fence milestone on Development after independent approval; preserve the durable no-replay journal and existing approvals.

## 2026-11-07 — Reviewed sequential Chat device harness

Source and boundary re-checked against the previously pinned upstream:
- `langchain-ai/langgraphjs@03981062e9010b7454b8e9e290455d9d96306db9` (MIT, `libs/langgraph-core/src/graph/state.ts`): the installed `StateGraph` and `.compile()` remain for backend planning. No graph runner or checkpoint package was copied into Android. The existing `AgentHarness` remains the one JS tool loop, with the Android Keystore/SQLite journal providing native no-replay.
- `langchain-ai/deepagentsjs@2160d187f5d5c330ed83e575ad0f406e98bdada3` (MIT, `libs/deepagents/src/agent.ts`): its middleware tool system does not authorize or ground Android gestures. Do not import generic filesystem/shell or subagent tools. No code was copied.
- Alternatives already compared (OpenAI Agents SDK, Pydantic AI, OpenHands and smolagents) would create competing executors or require non-Android runtime layers. None provides the existing verified Android foreground/window, Keystore and Accessibility checks; no added dependency was justified.

Reused project source: `packages/agent-core/src/runtime.ts` `AgentHarness` and `packages/agent-core/src/journal.ts` for bounded planning, one-time approvals and durable claims; `NexaAgentActionAudit.kt` for canonical per-session ordered step tombstones; `NexaScreenLabelTap.kt`, `NexaScreenScroll.kt`, `NexaTextInputActions.kt` and `NexaUiActionVerifier.kt` for exact target matching, safe typed text, no auto-send and evidence. `owner-sequence.ts` accepts **only** literal owner command sequences, not LLM-authored new authority, limits to six steps and validates every preceding observation before scheduling another. Each Chat screen effect receives the exact `[sessionId,callId,toolId,arguments]` approval fingerprint from the harness; Kotlin checks the previously consumed native audit approval, current owner Pause generation and writes a one-time `chat_native_ui_reserved` event before dispatch. The native UI action has a separate non-replay claim. The owner chooses each approval through the existing Chat UI; OS Accessibility permission is not bypassed.

Evidence categories: a launch Intent alone is not successful app navigation; the next step requires an exact visible package. For taps/scrolls, an observed structural/window/scroll event indicates only a UI change, **not** correct conversation or business completion. Text insertion requires the existing exact reviewed empty-field verification, never Send. Cancellation, interrupted or unknown outcomes stop the sequence; no automatic retry or replay. No screen text or message content is copied into the audit event. Rollback: revert this additive bounded planner/bridge integration on Development, retaining the original device controllers, UI action journal and recorded no-replay claims. Remaining: dynamic model-generated plans grounded in current UI, full multi-screen continuity under overlay, unified Kotlin Voice/Chat/overlay executor, recipient/chat/delivery verification and signed-device acceptance.

## 2026-11-07 - Maestro source-reuse integration (feature worktree)

- Upstream: https://github.com/mobile-dev-inc/Maestro pinned to `aaa248d7fd4ca4924444dc027af9c7a62a9be348`; Apache License 2.0, repository LICENSE; Git link at `third_party/maestro-upstream`.
- Direct source candidates (explicit compile allowlist): `maestro-client/src/main/java/maestro/Point.kt`, `Bounds.kt`, `TreeNode.kt`, `SwipeDirection.kt`, `ScrollDirection.kt`. These files have only Kotlin standard library requirements. They remain upstream-owned; do not copy/edit them.
- Investigated but NOT directly included in APK: `maestro-client/Filters.kt` (coroutines and Maestro runtime coupling), `UiElement.kt` (DeviceInfo coupling), `maestro-orchestra-models/ElementSelector.kt` (JsEngine), `maestro-client/AndroidDriver.kt` (ADB, gRPC), `maestro-android/MaestroDriverService.kt` (instrumentation/UiAutomation), and all CLI/iOS/JS runtime dependencies.
- Nexa already owns `ScreenAssistService.kt`, `NexaScreenLabelTap.kt`, `NexaScreenScroll.kt`, `NexaTextInputActions.kt`, `NexaTaskCoordinator.kt`, and `NexaUiActionJournal.kt`. Reuse these, do not add a second AccessibilityService/executor/journal/agent loop.
- Proposed direct use: compile allowlisted upstream Kotlin as `:maestro-portable` Android library; add only if successful module unit test and Android app compile. The external Maestro CLI remains an acceptance tool only. Gradle excludes ADB, GraalJS, Selenium, iOS, Netty and Java desktop services.
- Security scope: model-generated selectors and commands are untrusted; device retains risk grant, one-time claim, current window and result verification. No autonomous message send or OS bypass.
- Rollback: remove `:maestro-portable` dependency and Git submodule link in one isolated commit; existing Nexa accessibility actions remain usable, because no duplicate service is introduced.
- This is source provenance and an implementation checkpoint, not proof of emulator/physical-device acceptance.

## 2026-11-15 — Deterministic multi-messenger tool chain

Before extending the mobile tool registry, re-read current upstream source and
license files at repository HEAD:
- LangGraph.js `langchain-ai/langgraphjs@fa426b293b6ecccbf62b4f262475777b4bf86673`, MIT: `libs/langgraph-core/src/graph/state.ts`. The existing stable builder/`.compile()` API is relevant to the backend planning graph; this mobile workflow does not alter or duplicate it.
- Deep Agents JS `langchain-ai/deepagentsjs@9eaca89a25fd050beb19b7e3f13be6f00bbb161d`, MIT: `libs/deepagents/src/agent.ts` composes LangChain `createAgent` with middleware. `libs/deepagents/src/permissions/enforce.ts` implements filesystem path rules whose unmatched-path default is `allow`; these rules cannot authorize Android UI actions and are not adopted.
- Alternatives already compared (OpenAI Agents SDK, Pydantic AI, OpenHands and smolagents) do not supply the app's exact foreground/window checks, consumed owner approval, native Pause fence or durable no-replay journal. No dependency or upstream code is added.

Implementation continues to use the existing `AgentHarness`, `owner-sequence.ts`,
React Native `createAndroidTools()` registry and Kotlin `NexaAgentActionAudit`,
`NexaMessageInputActions` and `NexaUiActionJournal`. A bounded literal owner
sequence can select a known installed messenger, search for an exact contact,
review a draft and make a terminal high-risk Send request without a provider
call. Android revalidates the exact app/package, recipient header, composer,
Send control, Pause generation and one-shot receipt; unverified Send results
stop without retry, and delivery is never inferred. The static QA fixture is
synthetic and its native bridge is fake; it is not physical-device evidence.

## 2026-11-16 — safe native action failure diagnostics
- Rechecked LangGraph.js `langchain-ai/langgraphjs@fd10c3a2c7c1b4d4e6d4339c32a546b44385af89`, MIT, source `libs/langgraph-core/src/graph/state.ts`; the existing planning service still uses the stable `StateGraph` compile/invoke API. This change does not alter or add a planner.
- Rechecked Deep Agents JS `langchain-ai/deepagentsjs@9eaca89a25fd050beb19b7e3f13be6f00bbb161d`, MIT, source `libs/deepagents/src/agent.ts`; its `createDeepAgent` entry point assembles the generic agent/middleware runtime. It is not adopted and no upstream source is copied.
- The change only passes a fixed allowlist of native screen/text/messaging error codes to local UI diagnostics; exception text, screen contents, recipient text, and message content remain suppressed. Android's existing approvals, per-step audit, validation, pause fence and no-replay policy are unchanged.

## 2026-11-16 — PowerShell debug tool bridge source check
- Rechecked LangGraph.js `fa426b293b6ecccbf62b4f262475777b4bf86673`,
  `libs/langgraph-core/src/graph/state.ts`: the existing library provides
  the StateGraph compile/invoke graph API; repository license is MIT.
- Rechecked Deep Agents JS `9eaca89a25fd050beb19b7e3f13be6f00bbb161d`,
  `libs/deepagents/src/agent.ts`: it exposes `createDeepAgent` and generic
  middleware orchestration; repository license is MIT.
- The PowerShell bridge adds no planner and adopts no new upstream agent
  framework. It sends one exact request through Nexa's current mobile
  `AgentHarness`, registered Android tools, and secure action journal.
  Deep Agents filesystem/shell tools are not adopted.

## 2026-11-17 — Live screen observation handoff
- Examined current LangGraph.js `langchain-ai/langgraphjs@d49ac713823afc61f7cc0ac54168ec0d2378a36d`, `libs/langgraph-core/src/graph/state.ts`, and repository `LICENSE` (MIT). Its stable `StateGraph` builder plus compiled graph `.invoke()` API remains the existing backend planning runtime; no LangGraph code or checkpoint is added to Android.
- Examined current Deep Agents JS `langchain-ai/deepagentsjs@67d83a25ac29617c46e71a0e1f749f12a1dc53f6`, `libs/deepagents/src/agent.ts`, and repository `LICENSE` (MIT). `createDeepAgent` returns a compiled LangGraph graph and composes generic agent middleware. It is not adopted: it adds no Android Accessibility window binding, safe screen redaction, one-shot owner approval, or device-side target freshness.
- Reuse remains the existing single `AgentHarness`/direct provider loop and Kotlin Accessibility executor. No new planner, autonomous loop, package, or upstream source is adopted or copied. Safe post-action metadata is bound to a short-lived native screen snapshot; Android retains exact window/target revalidation and the existing one-time approval/journal.
- Compared OpenAI Agents SDK, Pydantic AI, OpenHands and smolagents against this task: each would add a second runtime or require a separate Python/tool bridge, while none replaces the current native owner-approval and Accessibility checks. Retain the existing stack.

## 2026-11-20 — Floating review for snapshot-bound taps

- Rechecked LangGraph.js `langchain-ai/langgraphjs@7257a24f7106ca8b8f5e14da6d1d72197077d6a7`, MIT: `docs/docs/agents/human-in-the-loop.md` documents `interrupt()` and checkpointed `Command({ resume })`; `libs/langgraph-core/src/interrupt.ts` contains the interrupt API implementation. Deep Agents JS `langchain-ai/deepagentsjs@2dd1d79860c5d1dcd83cd22c8e5171dbc6d188af`, MIT: `libs/deepagents/src/agent.ts` exposes `createDeepAgent`; `libs/deepagents/src/permissions/enforce.ts` implements its tool/file permission policy.
- No upstream code or API is adopted for this fix. Nexa keeps the existing `AgentHarness`, `NexaOverlayChatRelay` review token and Android one-use action journal. The change only admits `screen.tap_observed` into the existing floating review after strict validation of its UUID snapshot, integer target index (0–39), and safe label. Android still checks Screen Assist, owner pause, the exact snapshot/window/target, the consumed approval and the no-replay journal before dispatch.
- Root cause: the overlay had no safe summary for snapshot-bound taps, so it sent owners to full Chat for approval. Resuming there foregrounded Nexa over the external app and invalidated the visible target context. In-place review collapses the floating surface before resuming the exact task over the still-foreground external app.
- The earlier alternative comparison remains valid: OpenAI Agents SDK, Pydantic AI, OpenHands and smolagents do not replace Android's live Accessibility window binding or native one-use authorization. No dependency, copied source or additional autonomous loop is introduced.

## 2026-11-20 — Owner-selected Full Access approval mode
- Rechecked LangGraph.js `langchain-ai/langgraphjs@2ee9ecfb6c4cb402b6dae6b1d91b73df4f632e71`, MIT, source `libs/langgraph-core/src/graph/state.ts`. The existing backend still uses LangGraph's stable `StateGraph` builder and compiled `.invoke()` API for planning; this Android permission change adds no graph node, checkpoint integration or second runtime.
- Rechecked Deep Agents JS `langchain-ai/deepagentsjs@2dd1d79860c5d1dcd83cd22c8e5171dbc6d188af`, MIT, source `libs/deepagents/src/agent.ts`. `createDeepAgent` still composes a generic agent and middleware. It is not adopted; its generic permissions do not replace this phone's native app-tool allowlist, owner Pause/unlock check, OS grants or encrypted one-use action journal.
- The feature wraps the existing `AgentHarness` journal rather than adding an agent loop or copying upstream code. Full Access is an explicit local owner mode; every tool still uses its registered schema and one-use journal claim. Android and native target checks remain authoritative. Message, call and payment tools are kept on exact owner review as required by the repository security invariants.
- Existing comparisons with OpenAI Agents SDK, Pydantic AI, OpenHands and smolagents remain applicable: none removes the need for Android's device-side authorization boundary. No dependency is added.

## 2026-11-20 — Dynamic tab label grounding
- Rechecked LangGraph.js `langchain-ai/langgraphjs@2ee9ecfb6c4cb402b6dae6b1d91b73df4f632e71`, MIT, source `libs/langgraph-core/src/graph/state.ts`; its existing `StateGraph` builder and compile/invoke API remain the relevant integration surface.
- Rechecked Deep Agents JS `langchain-ai/deepagentsjs@2dd1d79860c5d1dcd83cd22c8e5171dbc6d188af`, MIT, source `libs/deepagents/src/agent.ts`; its `createDeepAgent` API composes a generic agent and middleware. Neither project supplies Android Accessibility target freshness or a device-side one-use approval journal.
- The Clock tab fix stays inside the existing `@paa/agent-core` provider parser and system prompt. It maps a role suffix such as “tab” only to one unique exact label in the current safe snapshot, then emits the existing snapshot-bound tool call. No upstream API/code, package, autonomous loop, permission grant or approval bypass is added.
- Existing comparisons against OpenAI Agents SDK, Pydantic AI, OpenHands and smolagents remain applicable; no alternative provides this phone's live window binding and native target revalidation.

## 2026-11-26 — Shared ACA background agent run integration

The current Nexa/ACA source continuation reviewed these pinned MIT repositories and adapted the following patterns to ACA's existing registry-backed runtime and Nexa's existing Chat/session boundary:

| Upstream | Pinned source | Pattern applied in this slice | Deliberately not adopted |
|---|---|---|---|
| [OpenCode](https://github.com/anomalyco/opencode/tree/ddb3817e3c94afd6257d6f7ad50db389f3f83f49) | `packages/ai/src/tool.ts`, `packages/ai/src/tool-runtime.ts`; UI `packages/session-ui/src/tools/tool-renderer.tsx`, `packages/app/src/session/timeline/message-timeline.tsx` | Schema-backed tool dispatch and lifecycle events rendered as part of the conversation; ACA's registered executor and Nexa's existing tool-activity bubble remain the execution/UI owners. | OpenCode's Bun/Effect session runtime, coding tools, SolidJS UI, filesystem/shell execution and provider-specific session model. |
| [OpenHands Agent Canvas](https://github.com/OpenHands/OpenHands/tree/6deb332c3602329306180fd7a99b3534753909df) | `src/api/event-service/event-service.api.ts`, `src/components/conversation-events/chat/event-message-components/event-group.tsx` | Persisted conversation event retrieval and grouped activity/status presentation. The actual OpenHands agent engine lives in a separate SDK/Server repository. | OpenHands Canvas, Python Agent SDK/Server, Docker workspaces, development-focused browser/terminal agents and automation service. |
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness/tree/2e39e70496aa02986ca6a820c5d497e816b69d7e) | `packages/core/agent-loop/src/agent.ts`, `packages/core/agent-loop/src/assistant-stream.ts`, `packages/core/tools/src/executor.ts` | Typed turn/tool lifecycle, cancellation at safe boundaries, actor/scope-aware tool execution and event-derived status. ACA persists a sanitized projection and keeps tool results out of activity records. | Cordis plugin host, the developer-preview Agent loop, shell/filesystem/sandbox capabilities and its incompatible session-store format. |
| [DeepSeek Harness chat UI](https://github.com/deepseek-ai/deepseek-harness/tree/2e39e70496aa02986ca6a820c5d497e816b69d7e) | `packages/client/ui-chat/src/client/chat/RunningStatus.tsx`, `packages/client/ui-chat/src/client/chat/message-chrome.ts` | An isolated one-second elapsed clock with a stable, non-ticking accessible status. Nexa adapts this into `apps/mobile/src/components/AgentElapsedClock.tsx`; foreground timing starts with the ACA request, while background timing uses ACA's persisted `startedAt`. | Browser-only React/CSS, DeepSeek's localization contracts, animations and chat-session internals. |
| [DSH Superagent Prototype](https://github.com/deepseek-ai/dsh-superagent-prototype/tree/8c32a9dc5d72c033816c6a8110b37f40cf94fba4) | `src/core/engine.ts`, `src/executor/background.ts`, `src/client/execution.tsx` | Explicit admission into a durable background task, bounded execution status and user-visible task progress. ACA's queue is single-attempt and quarantines uncertain side effects. | GitHub/Feishu polling, repository tickets, prototype workflow/runtime assumptions and its prerelease DSH dependency coupling. |

This is **source-pattern reuse, not direct source-file reuse**. ACA already owns the shared DB, registry, MCP gateway, authorization refresh and worker; Nexa reuses its existing ACA bearer session, conversation checkpoint and chat activity UI. Copying or nesting one of these frameworks would create a second execution/policy boundary or introduce development-only tools into a personal assistant. No upstream runtime package or source file from these four repositories was added to Nexa/ACA; MCP transport uses the maintained official MCP SDK. File-level provenance is recorded above for any later deliberate port.

This slice provides one-shot background execution and persisted status, plus creator-initiated restart only when no tool event exists. That action rebuilds the original request from bounded conversation history; it does not restore model state. Nexa's active local chat ID is persisted in custom.db v4, and the chat window restores up to eight encrypted user/assistant entries after process restart. The direct BYOK planner receives prior entries only from this active chat and the same provider, through the Keystore-backed bridge; the current request remains separate for authorization, and no tool/device observations or history from other chats/providers are sent. This is transcript continuity, not semantic memory. ACA now has source for explicit owner/agent-scoped lexical personal memory through its registry; migration 0079 and its feature flag remain off. Semantic/vector retrieval, user-facing memory browsing, checkpointed tool results, continuation messages and live end-to-end acceptance remain open. Migrations 0076–0079 and ACA flags remain off; see the current implementation gates in `docs/project-control/NEXT_ACTION.md` in the ACA repository.

Foreground ACA chat now retains the current progress phase in its assistant message and renders a short native status beside sanitized per-tool events. Nexa also adapts DeepSeek Harness's isolated elapsed clock: foreground turns start at the ACA request, and background tasks use ACA's persisted server start timestamp. Clock ticks are hidden from assistive announcements; the status copy remains stable. This keeps the UI native to React Native; unrecognized ACA phase values are dropped, and raw tool arguments/results are not displayed. No upstream component is copied into Nexa.

The follow-up execution guard adapts DSH's task-admission and durable-assignment boundaries: ACA now rejects another background request for a conversation that already has a queued/running task, rejects background admission while the latest foreground turn is running, rejects foreground chat while a background task is active, and claims legacy queued runs in FIFO order without concurrent workers claiming the same conversation. The guard also covers retained deterministic mailbox-report and WhatsApp review/setup paths. ACA web disables its composer during an active background run; Nexa receives a clear conflict message if another client submits anyway. This remains a port of the pattern into ACA/Nexa code; no upstream source file was copied. The four repositories' runtime and UI modules still do not fit ACA's PostgreSQL/identity boundary or Nexa's Expo/Android controls without importing incompatible execution assumptions.


## 2026-11-26 — Fresh upstream source recheck for the shared ACA gateway

- OpenCode (https://github.com/anomalyco/opencode/tree/314842df119544845441fe6f7a3dec0bba857624), MIT: reviewed packages/core/src/tool.ts and packages/core/src/session/prompt.ts for registration snapshots, lifecycle hooks, cancellation and the session tool loop.
- OpenHands (https://github.com/OpenHands/OpenHands/tree/6deb332c3602329306180fd7a99b3534753909df), MIT: current root source includes src/components/conversation-events/chat/group-events.ts and event-group.tsx for grouping live conversation events. Earlier Python SDK paths are not present at this current root commit; do not treat those pinned historical paths as current source.
- DeepSeek Harness (https://github.com/deepseek-ai/deepseek-harness/tree/4b399c39a6d1479cd84ca591b4d7c88e24d38a96), MIT: reviewed packages/core/tools/src/contracts.ts; each tool carries an explicit output schema and canonical result contract. ACA adopts only the contract-validation principle through its MCP SDK adapter.
- DSH Superagent Prototype (https://github.com/deepseek-ai/dsh-superagent-prototype/tree/8c32a9dc5d72c033816c6a8110b37f40cf94fba4), MIT: rechecked src/admission.ts and src/executor/background.ts for explicit admission and owned background-job lifecycle patterns.
- No upstream source file was copied in this slice. ACA retains its existing Postgres registry, actor/agent authorization, central executor and durable run store; no coding workspace, shell or permissive tool runtime was added.

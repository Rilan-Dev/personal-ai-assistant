# Nexa continuous assistant voice session — November 2026

## Architecture after this change

`NexaWakeWordService` remains an opt-in on-device wake detector that uses a
visible microphone foreground service. After a phrase match the service
releases the microphone and opens Android's user-selected
`VoiceInteractionSession`. The new compact voice plate appears at the
bottom of the current screen instead of filling the display with six
oversized buttons.

**Default offline mode:** NexaAssistantService owns a bounded multi-turn
speech-recognition session. Each individual Android SpeechRecognizer call is
one recognition turn. Stop and goodbye end the session locally; explicit task
requests may enter owner review without executing. Other recognized speech is
handed to Nexa Chat, where the selected provider chooses registered tools and
the normal Android or ACA authorization path applies. The retired
NexaOverlayCommands.handle phrase executor and raw owner-read bridge are
removed; the floating overlay keeps a read-only status display.
androidToolOutcomeFormatter only formats results after a model-selected tool
call; it cannot dispatch an action. A silence
window, recognition timeout, app navigation or the turn budget ends the
interaction. On hide, the session cancels recognition, shuts down TTS, releases
the mic and asks the previously armed detector to resume. A missing/offline
speech engine remains a detectable blocker, not a justification for recording
secretly or transmitting audio without consent.

**Opted-in managed live STS:** Existing OpenAI or Sarvam voice sessions are
only started automatically after a previously saved owner preference and
encrypted valid provider credentials. `RealtimeVoiceService` sends real
microphone audio over its selected provider connection, handles streamed
responses and interruption, and stays foreground with a persistent Stop
notification and Android microphone indicator. A best-effort 45-second
local speech-activity idle check stops the live call and returns to wake
listening. Noise can prevent an idle detection. A hard session cap still
applies.

## Live voice delegation and outcomes

The continuous voice service is conversational. OpenAI Realtime and the
Sarvam API voice transport can expose only the no-argument
`delegate_to_agent` function. When the model selects it, Android forwards the
exact recent owner transcript to Nexa Chat; provider-supplied tool arguments
cannot replace or expand that request. Unknown function calls are rejected.
The voice session stops after Chat accepts the handoff, and the owner reviews
progress and any approvals in the Chat UI.

The voice service has no local `PendingAppTool` executor, native approval
dispatcher, compound-device workflow, or provider tool-result resume path.
Android device operations run through the model-selected registered Android
tools in Nexa Chat. ACA integrations and MCP calls run through the shared ACA
registry and current actor/agent authorization. Provider credentials for ACA
connectors stay on the server. The old Voice approval card, result display and
native approval APIs are removed; owner approvals appear in Chat.

The Sarvam managed audio transport has no structured tool-call contract, so
it remains conversational and directs action requests to Nexa Chat. It must
not claim that it ran a tool or completed an action.

## Verification gates

- Source/TypeScript checks for transcript handoff and registered tool loops
- Android native emulator checks for voice handoff, unknown function-call
  rejection, interruption, bounded silence, assistant role/services
- Signed release APK build and signing-key identity verification
- Physical phone: compact assistant plate geometry, one-utterance STT/TTS
  reliability, Chat handoff and tool timeline, interruption, 45s idle return,
  repeated Hey Nexa invocations,
  permission revocation, app update, battery and reboot behavior

Android restrictions and OEM microphone policies remain in force. A voice
session that compiles and passes emulator tests is not equivalent to full
physical device acceptance or hardware DSP wake-word parity.

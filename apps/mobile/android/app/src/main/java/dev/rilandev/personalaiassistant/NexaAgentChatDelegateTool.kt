package dev.rilandev.personalaiassistant

import org.json.JSONArray
import org.json.JSONObject

/**
 * The realtime model can request one handoff, but never receives or executes
 * Android, ACA, or MCP tools. Nexa Chat receives the original owner transcript
 * and runs the shared registry, authorization, approval, and activity flow.
 */
internal object NexaAgentChatDelegateTool {
    const val NAME = "delegate_to_agent"

    private fun parameters(): JSONObject = JSONObject()
        .put("type", "object")
        .put("properties", JSONObject())
        .put("required", JSONArray())
        .put("additionalProperties", false)

    private const val DESCRIPTION =
        "Send the current owner-spoken request to Nexa Chat when it needs an action or connected data. " +
            "Chat will select currently registered tools, check permissions, request approval when required, " +
            "and show progress. This handoff does not execute or authorize an action."

    /** OpenAI Realtime function format. */
    fun realtimeDefinition(): JSONObject = JSONObject()
        .put("type", "function")
        .put("name", NAME)
        .put("description", DESCRIPTION)
        .put("parameters", parameters())

    /** OpenAI-compatible Chat Completions function format used by Sarvam. */
    fun chatCompletionsDefinitions(): JSONArray = JSONArray().put(
        JSONObject().put("type", "function").put("function",
            JSONObject().put("name", NAME)
                .put("description", DESCRIPTION)
                .put("parameters", parameters()))
    )
}

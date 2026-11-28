package dev.rilandev.personalaiassistant

import android.content.Context

/**
 * Trusted, bounded, no-side-effect device-fact adapter shared by the native
 * coordinator after the model-selected registry loop chooses an exact tool ID.
 *
 * Planner-supplied tool IDs never select an arbitrary Android method. Only
 * the explicit registry below can produce a native observation; this adapter
 * never parses natural-language requests.
 * This adapter never performs Accessibility, external-app actions or sending.
 */
internal object NexaTaskNativeRead {
    private enum class RegisteredRead {
        BATTERY_STATUS,
        STORAGE_STATUS,
        DEVICE_STATUS,
        VISIBLE_CONTROLS
    }
    private val registry: Map<String, RegisteredRead> = mapOf(
        "device.battery_status" to RegisteredRead.BATTERY_STATUS,
        "device.storage_status" to RegisteredRead.STORAGE_STATUS,
        "device.status" to RegisteredRead.DEVICE_STATUS,
        "get_visible_controls" to RegisteredRead.VISIBLE_CONTROLS,
        "device.visible_controls" to RegisteredRead.VISIBLE_CONTROLS
    )
    val proposedReadTools: Set<String> =
        setOf("device.status", "device.battery_status", "device.storage_status",
            "device.visible_controls")

    fun observe(context: Context, trustedToolId: String): String? {
        val registeredRead = registry[trustedToolId] ?: return null
        val result = try {
            when (registeredRead) {
                RegisteredRead.BATTERY_STATUS -> NexaPhoneVoiceTools.batteryStatus(context)
                RegisteredRead.STORAGE_STATUS -> NexaPhoneVoiceTools.storageStatus(context)
                RegisteredRead.DEVICE_STATUS -> NexaPhoneVoiceTools.deviceStatus(context)
                RegisteredRead.VISIBLE_CONTROLS -> NexaTaskScreenObservation.observe(context)
            }
        }
            catch (_:Exception) { null }
        if (result.isNullOrBlank() || result.length > 1000 ||
            result.contains("unavailable", ignoreCase=true) ||
            result.contains("did not provide", ignoreCase=true) ||
            result.contains("did not allow", ignoreCase=true) ||
            result.contains("could not", ignoreCase=true))
            return null
        return result
    }
}

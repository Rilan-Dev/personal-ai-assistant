package dev.rilandev.personalaiassistant

import android.Manifest
import android.app.role.RoleManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.PowerManager
import android.provider.Settings

/**
 * Read-only status formatter for the floating assistant UI. Tool requests from
 * the assistant go through Nexa Chat and the registered model-selected tools.
 */
internal object NexaOverlayCommands {
    fun status(context: Context): String {
        val manager = if (Build.VERSION.SDK_INT >= 29)
            context.getSystemService(RoleManager::class.java) else null
        val assistant = manager?.isRoleHeld(RoleManager.ROLE_ASSISTANT) == true
        val mic = context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) ==
            PackageManager.PERMISSION_GRANTED
        val notifications = Build.VERSION.SDK_INT < 33 ||
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED
        val power = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
        val batteryPolicy = if (Build.VERSION.SDK_INT >= 23 && power != null)
            if (power.isIgnoringBatteryOptimizations(context.packageName)) "exempted by user"
            else "Android-managed"
        else "unknown"
        val (launcher, swipes) = LauncherNavigationState.status()
        return "Overlay: " + (if (Settings.canDrawOverlays(context)) "allowed" else "disabled") +
            " · Assistant: " + (if (assistant) "selected" else "not selected") +
            "\nMicrophone: " + (if (mic) "allowed" else "off") +
            " · Notifications: " + (if (notifications) "allowed" else "off") +
            "\nHey Nexa model: " + (if (NexaWakeWordModule.modelReady(context)) "ready" else "not installed") +
            " · Wake preference: " +
            (if (NexaWakeWordService.enabled(context)) "enabled" else "disabled") +
            " · Wake listener: " + NexaWakeWordService.state +
            "\nLive voice: " + RealtimeVoiceService.status +
            " · Launcher: $launcher ($swipes swipes)" +
            "\nBattery background policy: $batteryPolicy" +
            "\nNavigation trust: "+NexaVoicePermissionPolicy.mode(context)+
            " · Accessibility: "+(if(ScreenAssistState.connected) "enabled" else "off")
    }
}

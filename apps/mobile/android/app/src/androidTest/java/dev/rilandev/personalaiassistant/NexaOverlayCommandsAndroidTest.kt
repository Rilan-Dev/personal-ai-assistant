package dev.rilandev.personalaiassistant

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class NexaOverlayCommandsAndroidTest {
    private val context: Context get() = ApplicationProvider.getApplicationContext()

    @Test fun overlayExposesReadOnlyDeviceStatus() {
        val result = NexaOverlayCommands.status(context)
        assertTrue(result.contains("Microphone:"))
        assertTrue(result.contains("Wake listener:"))
        assertTrue(result.contains("Live voice:"))
    }
}

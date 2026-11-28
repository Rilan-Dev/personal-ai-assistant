package dev.rilandev.personalaiassistant

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith

/** Saved task text cannot bypass the model-selected registered tool loop. */
@RunWith(AndroidJUnit4::class)
class NexaCrossSurfaceNativeFactsAndroidTest {
    @Test fun naturalLanguageIsNotAnExecutableNativeToolId() {
        val context=ApplicationProvider.getApplicationContext<Context>()
        assertEquals(setOf("device.status","device.battery_status",
            "device.storage_status","device.visible_controls"),
            NexaTaskNativeRead.proposedReadTools)
        for(request in listOf("check battery and check storage",
            "send a message and check storage","show visible controls")) {
            assertNull(NexaTaskNativeRead.observe(context,request))
        }
    }
}

package dev.rilandev.personalaiassistant

import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.util.UUID

/**
 * Memory-only bridge from native assistant entry points into the existing
 * React Chat send path. This object cannot select or execute a device tool.
 */
internal object NexaAssistantChatHandoff {
    private const val MAX_REQUEST = 500
    private const val REQUEST_TTL_MS = 90_000L
    private const val REQUEST_EVENT = "NexaAssistantChatRequest"
    private val lock = Any()
    private val handler = Handler(Looper.getMainLooper())

    private data class PendingRequest(
        val id: String,
        val request: String,
        val expiresAt: Long
    )

    private var reactContext: ReactApplicationContext? = null
    private var listenerReady = false
    private var pending: PendingRequest? = null

    fun attach(context: ReactApplicationContext) {
        synchronized(lock) {
            reactContext = context
            listenerReady = false
        }
    }

    fun detach(context: ReactApplicationContext) {
        synchronized(lock) {
            if (reactContext === context) {
                reactContext = null
                listenerReady = false
            }
        }
    }

    /** Open the normal app Chat surface and retain one short-lived request. */
    fun openChat(context: Context, rawRequest: String): Boolean {
        val request = rawRequest.trim()
        if (request.isEmpty() || request.length > MAX_REQUEST ||
            request.any { it == '\u0000' }) return false

        val id = UUID.randomUUID().toString()
        val now = SystemClock.elapsedRealtime()
        synchronized(lock) {
            val active = pending
            if (active != null && now < active.expiresAt) return false
            pending = PendingRequest(id, request, now + REQUEST_TTL_MS)
        }

        return try {
            context.startActivity(Intent(context, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            })
            handler.postDelayed({ expire(id) }, REQUEST_TTL_MS)
            emitIfReady(id)
            true
        } catch (_: Exception) {
            synchronized(lock) {
                if (pending?.id == id) pending = null
            }
            false
        }
    }

    /** Called only after JavaScript has installed its request event listener. */
    fun markListenerReady() {
        val id = synchronized(lock) {
            listenerReady = true
            val current = pending ?: return
            if (SystemClock.elapsedRealtime() >= current.expiresAt) {
                pending = null
                return
            }
            current.id
        }
        emitIfReady(id)
    }

    /** Consume before Chat starts; process death must never replay a tool turn. */
    fun acknowledge(id: String): Boolean = synchronized(lock) {
        if (pending?.id != id || SystemClock.elapsedRealtime() >=
            (pending?.expiresAt ?: 0L)) return@synchronized false
        pending = null
        true
    }

    private fun expire(id: String) {
        synchronized(lock) {
            val current = pending ?: return
            if (current.id == id && SystemClock.elapsedRealtime() >= current.expiresAt) {
                pending = null
            }
        }
    }

    private fun emitIfReady(id: String) {
        val target = synchronized(lock) {
            val current = pending ?: return
            if (current.id != id || !listenerReady ||
                SystemClock.elapsedRealtime() >= current.expiresAt) return
            reactContext ?: return
        }
        handler.post {
            val current = synchronized(lock) {
                val request = pending ?: return@post
                if (request.id != id || !listenerReady || reactContext !== target ||
                    SystemClock.elapsedRealtime() >= request.expiresAt) return@post
                request
            }
            try {
                val event = Arguments.createMap().apply {
                    putString("id", current.id)
                    putString("request", current.request)
                }
                target.getJSModule(
                    DeviceEventManagerModule.RCTDeviceEventEmitter::class.java
                ).emit(REQUEST_EVENT, event)
            } catch (_: Exception) {
                // Keep the request until acknowledgement or expiry. A later
                // listener-ready signal can retry delivery without execution.
            }
        }
    }
}

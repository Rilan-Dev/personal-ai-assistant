package dev.rilandev.personalaiassistant

import android.content.Context
import android.util.Base64
import android.net.Uri
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException

/**
 * BYOK, model-API-only, voice conversation. No Samvaad workspace, Agent ID,
 * remote agent dashboard or AI Comms server. One long-running Saaras realtime
 * STT WS + a Bulbul streaming TTS WS, with per-turn Sarvam-105B Conversations
 * HTTPS inference. Speech is continuous to the user; no provider-side Nexa journal. After the owner enables voice,
 * recognized turns and assistant replies are encrypted in local custom.db.
 *
 * This is a composed duplex experience, NOT an invented single STS API.
 */
internal class SarvamApiVoiceTransport(
    private val context: Context,
    private val apiKey: String,
    private val callbacks: Callbacks
) {
    interface Callbacks {
        fun connected()
        fun audio(pcm16: ByteArray)
        fun interrupted()
        /** Routes the exact owner transcript to the shared Nexa Chat agent loop. */
        fun delegateAgentTask(utterance:String):Boolean
        fun failed(reason: String)
        fun ended()
    }

    internal companion object {
        const val STT_MODEL = "saaras:v3-realtime"
        const val CHAT_MODEL = "sarvam-105b-conversations"
        const val TTS_MODEL = "bulbul:v4-flash"
        const val RATE = 16000
        fun sttUrl(): String = Uri.parse("https://api.sarvam.ai/speech-to-text-realtime/ws")
            .buildUpon()
            .appendQueryParameter("language_code","auto")
            .appendQueryParameter("model",STT_MODEL)
            .appendQueryParameter("stream_type","fast")
            .appendQueryParameter("encoding","linear16")
            .appendQueryParameter("sample_rate","16000")
            .appendQueryParameter("endpointing","vad")
            .appendQueryParameter("threshold","0.3")
            .appendQueryParameter("silence_duration_ms","650")
            .appendQueryParameter("min_speech_duration_ms","250")
            .build().toString()
        fun ttsUrl(): String =
            "wss://api.sarvam.ai/text-to-speech/ws?model=bulbul:v4-flash&send_completion_event=true"
        fun ttsConfig(): JSONObject = JSONObject().put("type","config").put("data",
            JSONObject().put("speaker","simran_en_customer")
                .put("language_code","en-IN")
                .put("output_audio_codec","linear16")
                .put("speech_sample_rate",RATE)
                .put("pace",1.0)
                .put("min_buffer_size",30)
                .put("max_chunk_length",150))
    }

    private val http = OkHttpClient.Builder()
        .connectTimeout(12,TimeUnit.SECONDS)
        .readTimeout(25,TimeUnit.SECONDS)
        .followRedirects(false).followSslRedirects(false)
        .pingInterval(20,TimeUnit.SECONDS).build()
    private val lock = Any()
    @Volatile private var running = true
    @Volatile private var sttReady = false
    @Volatile private var ttsReady = false
    @Volatile private var announced = false
    private var stt: WebSocket? = null
    private var tts: WebSocket? = null
    private var modelCall: Call? = null
    private val generation = AtomicInteger(0)
    private val ttsGeneration = AtomicInteger(0)
    private val turns = ArrayDeque<Pair<String,String>>()
    private val sessionId = "voice-sarvam-" + java.util.UUID.randomUUID().toString()
    private var pendingSpeech: String? = null
    private var pendingCompoundFragment:String?=null
    private var pendingCompoundAt=0L
    private var pendingOpenFragmentAt=0L
    private var recentUtterance = ""
    private var recentUtteranceAt = 0L
    private val heartbeat = Executors.newSingleThreadScheduledExecutor { task ->
        Thread(task,"nexa-sarvam-heartbeat").apply { isDaemon=true }
    }

    fun connect() {
        val request = Request.Builder().url(sttUrl())
            .header("api-subscription-key",apiKey).build()
        stt = http.newWebSocket(request,object: WebSocketListener() {
            override fun onOpen(ws:WebSocket,response:Response) {
                sttReady=true
                maybeReady()
            }
            override fun onMessage(ws:WebSocket,text:String) {
                if (!running || text.length>100000) return
                val event = try { JSONObject(text) } catch (_: Exception) { return }
                when(event.optString("event",event.optString("type"))) {
                    "vad.speech_start" -> interruptReply()
                    "transcript.final" -> {
                        val phrase=event.optString("text").trim()
                        if(phrase.length in 1..800) onFinal(phrase)
                    }
                    "error" -> if(event.optBoolean("is_fatal",false))
                        callbacks.failed("Saaras realtime STT rejected the session or audio")
                    "session.end" -> if(running) callbacks.ended()
                }
            }
            override fun onFailure(ws:WebSocket,t:Throwable,response:Response?) {
                if(running) callbacks.failed("Saaras realtime WebSocket connection failed")
            }
            override fun onClosed(ws:WebSocket,code:Int,reason:String) {
                if(running) callbacks.ended()
            }
        })
        openTts()
        heartbeat.scheduleAtFixedRate({
            if(running) {
                try {
                    stt?.send(JSONObject().put("event","ping").toString())
                    tts?.send(JSONObject().put("type","ping").put("data",JSONObject()).toString())
                } catch (_: Exception) {}
            }
        },20,20,TimeUnit.SECONDS)
    }

    private fun maybeReady() {
        // STT and TTS complete their handshakes on different OkHttp threads.
        // Exactly one callback may start Android AudioRecord/AudioTrack.
        val notify=synchronized(lock) {
            if(running && sttReady && ttsReady && !announced) {
                announced=true
                true
            } else false
        }
        if(notify) callbacks.connected()
    }

    private fun openTts() {
        if(!running) return
        ttsReady=false
        val marker=ttsGeneration.incrementAndGet()
        tts=http.newWebSocket(Request.Builder().url(ttsUrl())
            .header("api-subscription-key",apiKey).build(),object:WebSocketListener(){
            override fun onOpen(ws:WebSocket,response:Response) {
                if(!running || marker!=ttsGeneration.get()) { ws.close(1000,"superseded");return }
                if(!ws.send(ttsConfig().toString())) {
                    callbacks.failed("Bulbul TTS configuration could not be sent")
                    return
                }
                ttsReady=true
                maybeReady()
                synchronized(lock) {
                    val text=pendingSpeech
                    if(text!=null){pendingSpeech=null;sendSpeech(ws,text)}
                }
            }
            override fun onMessage(ws:WebSocket,text:String) {
                if(!running || marker!=ttsGeneration.get() || text.length>240000)return
                val event=try{JSONObject(text)}catch(_:Exception){return}
                if(event.optString("type")=="audio") {
                    val payload=event.optJSONObject("data") ?: return
                    val base64=payload.optString("audio")
                    if(base64.length in 1..220000) try {
                        val bytes=Base64.decode(base64,Base64.DEFAULT)
                        if(bytes.isNotEmpty() && bytes.size<=165000)callbacks.audio(bytes)
                    }catch(_:Exception){}
                } else if(event.optString("type")=="error") {
                    callbacks.failed("Bulbul streaming TTS rejected the request")
                }
            }
            override fun onFailure(ws:WebSocket,t:Throwable,response:Response?) {
                if(running && marker==ttsGeneration.get())
                    callbacks.failed("Bulbul streaming TTS WebSocket disconnected")
            }
            override fun onClosed(ws:WebSocket,code:Int,reason:String) {
                if(running && marker==ttsGeneration.get() && code!=1000)
                    callbacks.failed("Bulbul streaming TTS closed unexpectedly")
            }
        })
    }

    private fun sendSpeech(ws:WebSocket,text:String) {
        if(!running || text.isBlank())return
        val sent=ws.send(JSONObject().put("type","text")
            .put("data",JSONObject().put("text",text.take(1100))).toString())
        if(sent) ws.send(JSONObject().put("type","flush").put("data",JSONObject()).toString())
        else callbacks.failed("Voice reply could not be streamed")
    }

    private fun speak(text:String) {
        if(!running)return
        synchronized(lock) {
            val current=tts
            if(ttsReady && current!=null)sendSpeech(current,text)
            else pendingSpeech=text
        }
    }

    private fun interruptReply() {
        if(!running)return
        generation.incrementAndGet()
        synchronized(lock){
            modelCall?.cancel(); modelCall=null; pendingSpeech=null
        }
        // Bulbul has no in-band cancel. Drop old audio immediately and open
        // a clean TTS websocket for the next spoken reply.
        ttsReady=false
        ttsGeneration.incrementAndGet()
        try { tts?.close(1000,"barge-in") }catch(_:Exception){}
        tts=null
        callbacks.interrupted()
        openTts()
    }

    private fun onFinal(text:String) {
        val now=android.os.SystemClock.elapsedRealtime()
        if(NexaVoiceFragmentGate.hasPendingCompound(text)) {
            pendingCompoundFragment=text.trim().trimEnd('.','?','!')
            pendingCompoundAt=now
            NexaConversationDb.append(context,sessionId,"voice","sarvam-api","user",text)
            return // Wait briefly for the following command, not the model.
        }
        if(NexaVoiceFragmentGate.isIncomplete(text)){
            pendingOpenFragmentAt=now
            NexaConversationDb.append(context,sessionId,"voice","sarvam-api","user",text)
            return // Do not launch a fictitious app called "uh".
        }
        val compound=pendingCompoundFragment?.takeIf {
            now-pendingCompoundAt in 0..6500L
        }
        pendingCompoundFragment=null
        val restored=when {
            compound!=null -> compound+" "+text.trim()
            pendingOpenFragmentAt!=0L &&
                now-pendingOpenFragmentAt in 0..6500L &&
                !Regex("""\b(open|launch|start|read|scroll|swipe|tap|click)\b""",
                    RegexOption.IGNORE_CASE).containsMatchIn(text) ->
                    "open "+text.trim().trimEnd('.','?','!')
            else -> text
        }
        pendingOpenFragmentAt=0L
        synchronized(lock) {
            if(restored==recentUtterance && now-recentUtteranceAt<1500L)return
            recentUtterance=restored
            recentUtteranceAt=now
        }
        NexaConversationDb.append(context,sessionId,"voice","sarvam-api","user",restored)
        // The voice provider may converse, but all tool selection and
        // execution is routed through Nexa Chat's shared agent runtime.
        askModel(restored)
    }

    private fun askModel(text:String) {
        if(!running)return
        val turn=generation.incrementAndGet()
        val screenAvailable=ScreenAssistState.connected &&
            ScreenAssistService.active!=null
        val capabilities=if(screenAvailable)
            "Nexa Screen Assist is currently ENABLED on this phone."
            else "Nexa Screen Assist is currently DISABLED; request the owner enable it in Android Accessibility Settings."
        val prompt="You are Nexa, an Android personal voice assistant. "+capabilities+
            " Answer ordinary conversation naturally. When the owner requests an action"+
            " or connected data, call delegate_to_agent. Nexa Chat will receive the exact"+
            " owner transcript and use its registered tools, Android checks, ACA identity"+
            " and approval workflow. Do not execute tools, invent tool results, or claim"+
            " an action succeeded from this voice session. The delegation function has"+
            " no arguments: never paraphrase or replace the owner's request. The Chat"+
            " agent will ask for clarification or approval when needed."
        val body=JSONObject().put("model",CHAT_MODEL).put("max_tokens",230)
            .put("messages",JSONArray().put(JSONObject().put("role","system")
                .put("content",prompt)))
            .put("tools",NexaAgentChatDelegateTool.chatCompletionsDefinitions())
            .put("tool_choice","auto")
        synchronized(lock) {
            turns.addLast("user" to text.take(800))
            while(turns.size>12)turns.removeFirst()
            val messages=body.getJSONArray("messages")
            turns.forEach { (role,content) ->
                messages.put(JSONObject().put("role",role).put("content",content))
            }
        }
        completeModelTurn(turn,body,0,text)
    }

    /**
     * Tool calls are a delegation signal only. The provider cannot execute a
     * native tool or supply replacement arguments for the owner's request.
     */
    private fun completeModelTurn(turn:Int, body:JSONObject, round:Int, ownerUtterance:String) {
        if(!running || turn!=generation.get() || round>4)return
        val request=Request.Builder().url("https://api.sarvam.ai/v1/chat/completions")
            .header("api-subscription-key",apiKey)
            .post(body.toString().toRequestBody("application/json".toMediaType())).build()
        val call=http.newCall(request)
        synchronized(lock) { modelCall?.cancel(); modelCall=call }
        call.enqueue(object:Callback {
            override fun onFailure(call:Call,e:IOException) {
                if(running && turn==generation.get() && !call.isCanceled())
                    callbacks.failed("Sarvam conversation model could not be reached")
            }
            override fun onResponse(call:Call,response:Response) {
                if(!running || turn!=generation.get()){response.close();return}
                try { response.use {
                    if(!it.isSuccessful) {
                        // The exported phone logs only showed an opaque HTTP
                        // 400. Classify the bounded provider error body but
                        // never expose its free-form message or any keys.
                        val detail=NexaSarvamResponseBounds.textOrNull(it,
                            NexaSarvamResponseBounds.MAX_ERROR_BYTES).orEmpty()
                        val diagnosis=NexaSarvamChatError.classify(it.code,detail)
                        if(it.code==400 && diagnosis.safeTextOnlyRetry &&
                            round==0 && body.has("tools")) {
                            val fallback=JSONObject(body.toString())
                            fallback.remove("tools")
                            fallback.remove("tool_choice")
                            // One strictly non-executing fallback on a
                            // provider-confirmed unsupported tool schema.
                            // No device operation, no further retry on 400.
                            completeModelTurn(turn,fallback,round+1,ownerUtterance)
                            return
                        }
                        callbacks.failed(diagnosis.explanation+
                            " [code="+diagnosis.code+"]")
                        return
                    }
                    // Enforce the limit on bytes BEFORE decoding or parsing the
                    // untrusted provider reply; a huge/chunked response must
                    // never allocate an unlimited String on a small phone.
                    val raw=NexaSarvamResponseBounds.textOrNull(it,
                        NexaSarvamResponseBounds.MAX_CHAT_BYTES).orEmpty()
                    if(raw.length !in 2..140000) {
                        callbacks.failed("Sarvam conversation response was invalid");return
                    }
                    val message=JSONObject(raw).optJSONArray("choices")
                        ?.optJSONObject(0)?.optJSONObject("message")
                        ?: run {
                            callbacks.failed("Sarvam returned no conversation message");return
                        }
                    val toolCalls=message.optJSONArray("tool_calls")
                    if(toolCalls!=null && toolCalls.length()>0) {
                        if(round>=4 || toolCalls.length()!=1) {
                            speak("I cannot perform additional actions in this voice turn.")
                            return
                        }
                        val tool=toolCalls.optJSONObject(0)
                        val id=tool?.optString("id").orEmpty()
                        val function=tool?.optJSONObject("function")
                        val name=function?.optString("name").orEmpty()
                        val args=function?.optString("arguments").orEmpty()
                        if(!id.matches(Regex("[A-Za-z0-9_-]{1,128}"))) {
                            speak("That tool request was not valid.")
                            return
                        }
                        if(name==NexaAgentChatDelegateTool.NAME) {
                            if(args.isNotBlank() && args.trim()!="{}") {
                                speak("The Nexa Chat handoff request was invalid. No action was performed.")
                                return
                            }
                            val accepted=try {
                                callbacks.delegateAgentTask(ownerUtterance)
                            }catch (_:Exception){false}
                            if(!accepted)
                                speak("Nexa Chat could not accept that request. Nothing was performed; open Chat and retry.")
                            return
                        }
                        speak("That voice tool is unavailable. No action was performed.")
                        return
                    }
                    val answer=message.optString("content").trim()
                    if(answer.isBlank() || answer.length>3000) {
                        callbacks.failed("Sarvam did not return a spoken response");return
                    }
                    synchronized(lock) {
                        if(!running || turn!=generation.get())return
                        NexaConversationDb.append(context,sessionId,"voice","sarvam-api","assistant",answer.take(3000))
                        turns.addLast("assistant" to answer.take(1000))
                        while(turns.size>12)turns.removeFirst()
                        speak(answer)
                    }
                }} catch (_:Exception) {
                    if(running && turn==generation.get())
                        callbacks.failed("Sarvam conversation response could not be processed")
                }
            }
        })
    }

    fun sendAudio(pcm:ByteArray):Boolean {
        if(!running || !sttReady || pcm.isEmpty() || pcm.size>4096)return false
        val ws=stt?:return false
        if(ws.queueSize()>256*1024)return false
        return try {
            ws.send(JSONObject().put("event","audio_input")
                .put("audio",Base64.encodeToString(pcm,Base64.NO_WRAP)).toString())
        }catch(_:Exception){false}
    }

    fun close(){
        running=false
        generation.incrementAndGet()
        ttsGeneration.incrementAndGet()
        synchronized(lock){modelCall?.cancel();modelCall=null;turns.clear();pendingSpeech=null}
        heartbeat.shutdownNow()
        try { stt?.close(1000,"owner-stop") }catch(_:Exception){}
        try { tts?.close(1000,"owner-stop") }catch(_:Exception){}
        stt=null;tts=null
        http.dispatcher.executorService.shutdown()
        http.connectionPool.evictAll()
    }
}

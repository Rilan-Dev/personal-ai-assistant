package dev.rilandev.personalaiassistant

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import androidx.core.content.FileProvider
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import java.security.MessageDigest
import java.util.UUID
import java.util.Locale
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Private device-local custom.db with Android Keystore-encrypted transcript bodies. */
internal class NexaConversationDb(context: Context, databaseName: String = "custom.db") : SQLiteOpenHelper(
    context.applicationContext, databaseName, null, 6
) {
    override fun onConfigure(db: SQLiteDatabase) {
        super.onConfigure(db)
        db.setForeignKeyConstraintsEnabled(true)
    }
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("""CREATE TABLE conversation_entries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id TEXT NOT NULL,
            channel TEXT NOT NULL,
            provider TEXT NOT NULL,
            role TEXT NOT NULL,
            body BLOB NOT NULL,
            created_at INTEGER NOT NULL
        )""")
        db.execSQL("CREATE INDEX conversation_session_idx ON conversation_entries(session_id,id)")
        createTaskTables(db)
        createUiActionClaimTable(db)
        createAgentTaskTables(db)
        createChatSessionTable(db)
        createConversationContextSummaryTable(db)
    }
    private fun createTaskTables(db: SQLiteDatabase) {
        db.execSQL("""CREATE TABLE IF NOT EXISTS voice_task_checkpoints (
            task_id TEXT PRIMARY KEY,
            session_id TEXT NOT NULL,
            status TEXT NOT NULL,
            step_index INTEGER NOT NULL,
            payload BLOB NOT NULL,
            updated_at INTEGER NOT NULL
        )""")
        db.execSQL("CREATE INDEX IF NOT EXISTS voice_task_sessions ON voice_task_checkpoints(session_id,updated_at)")
    }
    /** Permanent claim tombstones are separate from the bounded UI diagnostics ledger.
     * Never prune these records merely because visible history is full.
     */
    private fun createUiActionClaimTable(db: SQLiteDatabase) {
        db.execSQL("""CREATE TABLE IF NOT EXISTS agent_action_claims (
            token_digest TEXT PRIMARY KEY NOT NULL,
            action_kind TEXT NOT NULL,
            package_digest TEXT NOT NULL,
            claimed_at INTEGER NOT NULL
        )""")
        db.execSQL("CREATE INDEX IF NOT EXISTS agent_action_claims_at ON agent_action_claims(claimed_at)")
    }
    /**
     * Additive task-coordinator storage. The active Chat/Voice engines are NOT
     * permitted to use this schema as execution authorization. Sensitive goals,
     * arguments and event detail are BLOB ciphertext written only by future
     * device-Keystore-verified stores.
     */
    private fun createAgentTaskTables(db: SQLiteDatabase) {
        db.execSQL("""CREATE TABLE IF NOT EXISTS agent_tasks (
            task_id TEXT PRIMARY KEY NOT NULL,
            session_id TEXT NOT NULL,
            origin TEXT NOT NULL,
            status TEXT NOT NULL,
            policy_version TEXT NOT NULL,
            plan_revision INTEGER NOT NULL,
            goal_cipher BLOB NOT NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        )""")
        db.execSQL("CREATE INDEX IF NOT EXISTS agent_tasks_session_idx ON agent_tasks(session_id,updated_at)")
        db.execSQL("""CREATE TABLE IF NOT EXISTS agent_task_steps (
            step_id TEXT PRIMARY KEY NOT NULL,
            task_id TEXT NOT NULL REFERENCES agent_tasks(task_id) ON DELETE CASCADE,
            ordinal INTEGER NOT NULL,
            tool_id TEXT NOT NULL,
            status TEXT NOT NULL,
            risk TEXT NOT NULL,
            expected_evidence TEXT NOT NULL,
            arguments_cipher BLOB NOT NULL,
            UNIQUE(task_id,ordinal)
        )""")
        db.execSQL("CREATE INDEX IF NOT EXISTS agent_task_steps_idx ON agent_task_steps(task_id,ordinal)")
        db.execSQL("""CREATE TABLE IF NOT EXISTS agent_task_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            task_id TEXT NOT NULL REFERENCES agent_tasks(task_id) ON DELETE CASCADE,
            step_id TEXT,
            event_kind TEXT NOT NULL,
            detail_cipher BLOB,
            created_at INTEGER NOT NULL
        )""")
        db.execSQL("CREATE INDEX IF NOT EXISTS agent_task_events_idx ON agent_task_events(task_id,id)")
        db.execSQL("""CREATE TABLE IF NOT EXISTS agent_mandates (
            mandate_id TEXT PRIMARY KEY NOT NULL,
            task_id TEXT NOT NULL UNIQUE REFERENCES agent_tasks(task_id) ON DELETE CASCADE,
            owner_request_id TEXT NOT NULL,
            scope_digest TEXT NOT NULL,
            policy_version TEXT NOT NULL,
            expires_at INTEGER NOT NULL,
            revoked_at INTEGER
        )""")
        db.execSQL("""CREATE TABLE IF NOT EXISTS agent_step_approvals (
            approval_id TEXT PRIMARY KEY NOT NULL,
            step_id TEXT NOT NULL REFERENCES agent_task_steps(step_id) ON DELETE CASCADE,
            target_digest TEXT NOT NULL,
            input_digest TEXT NOT NULL,
            state TEXT NOT NULL,
            expires_at INTEGER NOT NULL,
            consumed_at INTEGER
        )""")
        db.execSQL("CREATE INDEX IF NOT EXISTS agent_step_approvals_idx ON agent_step_approvals(step_id,state)")
        db.execSQL("""CREATE TABLE IF NOT EXISTS agent_observations (
            observation_id TEXT PRIMARY KEY NOT NULL,
            step_id TEXT NOT NULL REFERENCES agent_task_steps(step_id) ON DELETE CASCADE,
            source_kind TEXT NOT NULL,
            verdict TEXT NOT NULL,
            evidence_digest TEXT NOT NULL,
            observed_at INTEGER NOT NULL
        )""")
        db.execSQL("CREATE INDEX IF NOT EXISTS agent_observations_idx ON agent_observations(step_id,observed_at)")
    }
    private fun createChatSessionTable(db:SQLiteDatabase) {
        db.execSQL("""CREATE TABLE IF NOT EXISTS conversation_session_state (
            state_key TEXT PRIMARY KEY NOT NULL,
            session_id TEXT NOT NULL,
            updated_at INTEGER NOT NULL
        )""")
    }
    private fun createConversationContextSummaryTable(db:SQLiteDatabase) {
        db.execSQL("""CREATE TABLE IF NOT EXISTS conversation_context_summaries (
            session_id TEXT NOT NULL,
            provider TEXT NOT NULL,
            source_first_entry_id INTEGER NOT NULL DEFAULT 0,
            source_through_entry_id INTEGER NOT NULL DEFAULT 0,
            source_message_count INTEGER NOT NULL DEFAULT 0,
            source_digest TEXT NOT NULL,
            summary_cipher BLOB NOT NULL,
            status TEXT NOT NULL CHECK(status IN ('active','stale')),
            version INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY(session_id,provider)
        )""")
        db.execSQL("DROP TRIGGER IF EXISTS conversation_summary_stale_update")
        db.execSQL("""CREATE TRIGGER conversation_summary_stale_update
            AFTER UPDATE OF id,session_id,provider,channel,role,body ON conversation_entries
            BEGIN
              UPDATE conversation_context_summaries SET status='stale',version=version+1,
                updated_at=CAST(strftime('%s','now') AS INTEGER)*1000
              WHERE status='active' AND (
                (session_id=OLD.session_id AND provider=OLD.provider AND OLD.channel='chat'
                 AND OLD.role IN ('user','assistant') AND OLD.id<=source_through_entry_id) OR
                (session_id=NEW.session_id AND provider=NEW.provider AND NEW.channel='chat'
                 AND NEW.role IN ('user','assistant') AND NEW.id<=source_through_entry_id));
            END""")
        db.execSQL("DROP TRIGGER IF EXISTS conversation_summary_stale_delete")
        db.execSQL("""CREATE TRIGGER conversation_summary_stale_delete
            AFTER DELETE ON conversation_entries
            BEGIN
              UPDATE conversation_context_summaries SET status='stale',version=version+1,
                updated_at=CAST(strftime('%s','now') AS INTEGER)*1000
              WHERE status='active' AND session_id=OLD.session_id AND provider=OLD.provider
                AND OLD.channel='chat' AND OLD.role IN ('user','assistant')
                AND OLD.id<=source_through_entry_id;
            END""")
    }
    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        if (oldVersion !in 1..5 || newVersion != 6)
            throw IllegalStateException("Unsupported conversation database migration")
        if (oldVersion <= 1) createTaskTables(db) // Keep v1 conversations/keys.
        if (oldVersion <= 2) {
            createUiActionClaimTable(db)
            createAgentTaskTables(db) // New v3 structures only; no legacy rows altered.
        }
        if (oldVersion <= 3) createChatSessionTable(db)
        if (oldVersion <= 4) createConversationContextSummaryTable(db)
        if (oldVersion == 5) createConversationContextSummaryTable(db)
    }
    companion object {
        private val lock=Any()
        private val LOCAL_SUMMARY_SECRET=Regex("""(?i)(?:\b(?:api[_ -]?key|password|passwd|client[_ -]?secret|access[_ -]?token|refresh[_ -]?token)\s*[:=]\s*[^\s,;]+|\bBearer\s+[A-Za-z0-9._~+/-]{16,}|\bsk-[A-Za-z0-9]{20,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)""")
        private const val KEY_ALIAS="NEXA_Conversation_v1"
        private fun key():SecretKey {
            val store=KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            (store.getKey(KEY_ALIAS,null) as? SecretKey)?.let { return it }
            val generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore")
            generator.init(KeyGenParameterSpec.Builder(KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).build())
            return generator.generateKey()
        }
        private fun encrypt(text:String):ByteArray {
            val cipher=Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE,key())
            return cipher.iv + cipher.doFinal(text.toByteArray(StandardCharsets.UTF_8))
        }
        /** Encrypt native task arguments with the existing non-exportable Android key. */
        internal fun sealNativeTaskArguments(text:String):ByteArray = encrypt(text)
        /** Native-only plaintext recovery under the same Keystore key. */
        internal fun openNativeTaskArguments(value:ByteArray):String = decrypt(value)
        private fun decrypt(bytes:ByteArray):String {
            require(bytes.size>28)
            val cipher=Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE,key(),GCMParameterSpec(128,bytes.copyOfRange(0,12)))
            return String(cipher.doFinal(bytes.copyOfRange(12,bytes.size)),StandardCharsets.UTF_8)
        }
        /** Kotlin-only dependency inspection. Never return unsealed values to
         * JavaScript, providers, logging, or Android Accessibility commands.
         */
        internal fun unsealNativeTaskArguments(bytes:ByteArray):String = decrypt(bytes)

        /** Atomically retain a one-shot native UI action identity before dispatch.
         * Failure (including storage/Keystore errors) fails closed. A claimed
         * token is not released when the diagnostic ledger trims old records.
         */
        fun reserveUiActionClaim(context:Context,tokenDigest:String,kind:String,
                                 packageDigest:String,reviewedInputDigest:String?=null,
                                 origin:String="overlay"):Boolean {
            if(!tokenDigest.matches(Regex("[0-9a-f]{64}")) ||
                !packageDigest.matches(Regex("[0-9a-f]{64}")) ||
                kind !in setOf("tap","scroll_up","scroll_down","scroll_left",
                    "scroll_right","message_fill","message_send","text_fill","app_launch",
                    "nav_back","nav_home","nav_notifications") ||
                origin !in setOf("chat","live-voice","assistant-role","overlay") ||
                (kind in setOf("message_fill","message_send","text_fill") &&
                    !Regex("[0-9a-f]{64}").matches(reviewedInputDigest.orEmpty())) ||
                (kind !in setOf("message_fill","message_send","text_fill") && reviewedInputDigest!=null))return false
            return try { synchronized(lock) {
                val helper=NexaConversationDb(context)
                try {
                    // Preserve the existing unique no-replay tombstone and
                    // create its audit-only task identity in ONE transaction.
                    // Neither record authorizes execution: approval remains
                    // entirely with the existing native UI action controller.
                    val db=helper.writableDatabase
                    db.beginTransaction()
                    try {
                        val now=System.currentTimeMillis()
                        val inserted=db.compileStatement(
                            "INSERT OR IGNORE INTO agent_action_claims(token_digest,action_kind," +
                                "package_digest,claimed_at) VALUES(?,?,?,?)"
                        ).use { statement ->
                            statement.bindString(1,tokenDigest)
                            statement.bindString(2,kind)
                            statement.bindString(3,packageDigest)
                            statement.bindLong(4,now)
                            statement.executeInsert()
                        }
                        if(inserted==-1L)return@synchronized false
                        check(NexaUiTaskAudit.createInTransaction(
                            db,tokenDigest,kind,packageDigest,now,reviewedInputDigest,origin))
                        db.setTransactionSuccessful()
                        true
                    } finally {db.endTransaction()}
                } finally {helper.close()}
            }} catch (_:Exception) {false}
        }
        /**
         * A v3 Task is only a recorded PROPOSAL. This API grants no capability
         * and never accepts a model-authored authorization or executable status.
         * Reusing the same task ID fails closed instead of replacing the goal.
         */
        fun saveProposedAgentTask(context:Context,taskId:String,sessionId:String,
                                  origin:String,policyVersion:String,goal:String):Boolean {
            if(!taskId.matches(Regex("[A-Za-z0-9][A-Za-z0-9_-]{7,99}")) ||
                !sessionId.matches(Regex("[A-Za-z0-9_-]{1,100}")) ||
                origin !in setOf("chat","live-voice","assistant-role","overlay") ||
                !policyVersion.matches(Regex("[A-Za-z0-9][A-Za-z0-9._-]{0,79}")) ||
                goal.isBlank() || goal.length>500 ||
                goal.any {it == '\u0000' || (it.code < 32 && it != '\n' && it != '\t')})
                return false
            return try { synchronized(lock) {
                val helper=NexaConversationDb(context)
                try {
                    val db=helper.writableDatabase
                    // Encrypt before opening the database transaction; never
                    // persist an unencrypted goal or a partial event.
                    val ciphertext=encrypt(goal)
                    db.beginTransaction()
                    try {
                        val now=System.currentTimeMillis()
                        val inserted=db.compileStatement(
                            "INSERT OR IGNORE INTO agent_tasks(task_id,session_id,origin,status,policy_version,plan_revision,goal_cipher,created_at,updated_at) VALUES(?,?,?,'proposed',?,1,?,?,?)"
                        ).use { statement ->
                            statement.bindString(1,taskId)
                            statement.bindString(2,sessionId)
                            statement.bindString(3,origin)
                            statement.bindString(4,policyVersion)
                            statement.bindBlob(5,ciphertext)
                            statement.bindLong(6,now)
                            statement.bindLong(7,now)
                            statement.executeInsert()
                        }
                        if(inserted==-1L)return@synchronized false
                        db.compileStatement(
                            "INSERT INTO agent_task_events(task_id,step_id,event_kind,created_at) VALUES(?,NULL,'proposed',?)"
                        ).use {statement ->
                            statement.bindString(1,taskId)
                            statement.bindLong(2,now)
                            statement.executeInsert()
                        }
                        db.setTransactionSuccessful()
                        true
                    } finally {db.endTransaction()}
                } finally {helper.close()}
            }} catch (_:Exception) {false}
        }

        /**
         * Owner-only proposal lifecycle. Cancellation is a compare-and-swap:
         * a terminal proposal cannot be resumed, re-approved, or overwritten.
         * An append-only event and the state change commit together.
         * This API NEVER dispatches an Android action.
         */
        fun cancelProposedAgentTask(context:Context,taskId:String,requiredPolicyVersion:String?=null):Boolean {
            if(!taskId.matches(Regex("[A-Za-z0-9][A-Za-z0-9_-]{7,99}")))return false
            if(requiredPolicyVersion!=null &&
                !requiredPolicyVersion.matches(Regex("[A-Za-z0-9][A-Za-z0-9._-]{0,79}")))return false
            return try { synchronized(lock) {
                val helper=NexaConversationDb(context)
                try {
                    val db=helper.writableDatabase
                    db.beginTransaction()
                    try {
                        val now=System.currentTimeMillis()
                        val updated=db.compileStatement(
                            if(requiredPolicyVersion==null)
                                "UPDATE agent_tasks SET status='cancelled',updated_at=? WHERE task_id=? AND status='proposed'"
                            else
                                "UPDATE agent_tasks SET status='cancelled',updated_at=? WHERE task_id=? AND status='proposed' AND policy_version=? AND origin IN ('chat','live-voice','assistant-role','overlay') AND session_id LIKE 'owner-%'"
                        ).use { statement ->
                            statement.bindLong(1,now)
                            statement.bindString(2,taskId)
                            if(requiredPolicyVersion!=null)statement.bindString(3,requiredPolicyVersion)
                            statement.executeUpdateDelete()
                        }
                        if(updated!=1)return@synchronized false
                        // Cancellation of a review-only plan is a durable fence:
                        // no associated pending step may remain eligible for
                        // future coordinator scheduling.
                        db.execSQL(
                            "UPDATE agent_task_steps SET status='cancelled' WHERE task_id=? AND status IN ('planned','pending','awaiting_approval')",
                            arrayOf(taskId)
                        )
                        db.compileStatement(
                            "INSERT INTO agent_task_events(task_id,step_id,event_kind,created_at) VALUES(?,NULL,'owner_cancelled',?)"
                        ).use { statement ->
                            statement.bindString(1,taskId)
                            statement.bindLong(2,now)
                            statement.executeInsert()
                        }
                        db.setTransactionSuccessful()
                        true
                    } finally {db.endTransaction()}
                } finally {helper.close()}
            }} catch (_:Exception) {false}
        }

        /**
         * Privacy retention: wipe a cancelled manual proposal's encrypted goal
         * without removing the immutable task/event identity or replay tombstones.
         * A pending or already redacted proposal cannot be silently erased.
         */
        fun redactCancelledOwnerProposal(context:Context,taskId:String):Boolean {
            if(!taskId.matches(Regex("task-[0-9a-f-]{36}")))return false
            return try{synchronized(lock){
                val helper=NexaConversationDb(context)
                try{
                    val db=helper.writableDatabase
                    db.beginTransaction()
                    try{
                        val current=db.rawQuery(
                            "SELECT goal_cipher FROM agent_tasks WHERE task_id=? " +
                                "AND origin IN ('chat','live-voice','assistant-role','overlay') AND session_id LIKE 'owner-%' AND status='cancelled' " +
                                "AND policy_version IN ('owner-review-v1','owner-preview-v1')",
                            arrayOf(taskId)
                        ).use{cursor->
                            if(!cursor.moveToFirst())return@synchronized false
                            decrypt(cursor.getBlob(0))
                        }
                        if(current=="[details cleared]")return@synchronized false
                        val now=System.currentTimeMillis()
                        val changed=db.compileStatement(
                            "UPDATE agent_tasks SET goal_cipher=?,updated_at=? WHERE task_id=? " +
                                "AND status='cancelled' AND origin IN ('chat','live-voice','assistant-role','overlay') AND session_id LIKE 'owner-%' " +
                                "AND policy_version IN ('owner-review-v1','owner-preview-v1')"
                        ).use{stmt->
                            stmt.bindBlob(1,encrypt("[details cleared]"))
                            stmt.bindLong(2,now)
                            stmt.bindString(3,taskId)
                            stmt.executeUpdateDelete()
                        }
                        if(changed!=1)return@synchronized false
                        db.execSQL(
                            "INSERT INTO agent_task_events(task_id,step_id,event_kind,created_at) " +
                                "VALUES(?,NULL,'owner_redacted',?)",
                            arrayOf(taskId,now)
                        )
                        db.setTransactionSuccessful()
                        true
                    }finally{db.endTransaction()}
                }finally{helper.close()}
            }}catch(_:Exception){false}
        }

        /** Owner-triggered redaction after FINAL termination. Do not delete
         * task IDs, policy, mandates, approvals, observations or replay records.
         * In-flight/approved action data is never cleared by this endpoint.
         */
        fun redactFinishedOwnerTask(context:Context,taskId:String):Boolean{
            if(!taskId.matches(Regex("task-[0-9a-f-]{36}")))return false
            return try{synchronized(lock){
                val helper=NexaConversationDb(context)
                try{
                    val db=helper.writableDatabase
                    db.beginTransaction()
                    try{
                        val current=db.rawQuery(
                            "SELECT goal_cipher FROM agent_tasks WHERE task_id=? "+
                                "AND session_id LIKE 'owner-%' "+
                                "AND origin IN ('chat','live-voice','assistant-role','overlay') "+
                                "AND policy_version IN ('owner-review-v1','owner-preview-v1') "+
                                "AND status IN ('completed','uncertain','failed')",
                            arrayOf(taskId)
                        ).use{cursor->
                            if(!cursor.moveToFirst())return@synchronized false
                            decrypt(cursor.getBlob(0))
                        }
                        if(current=="[details cleared]")return@synchronized false
                        val now=System.currentTimeMillis()
                        val changed=db.compileStatement(
                            "UPDATE agent_tasks SET goal_cipher=?,updated_at=? WHERE task_id=? "+
                                "AND session_id LIKE 'owner-%' "+
                                "AND origin IN ('chat','live-voice','assistant-role','overlay') "+
                                "AND policy_version IN ('owner-review-v1','owner-preview-v1') "+
                                "AND status IN ('completed','uncertain','failed')"
                        ).use{stmt->
                            stmt.bindBlob(1,encrypt("[details cleared]"))
                            stmt.bindLong(2,now)
                            stmt.bindString(3,taskId)
                            stmt.executeUpdateDelete()
                        }
                        if(changed!=1)return@synchronized false
                        db.execSQL(
                            "INSERT INTO agent_task_events(task_id,step_id,event_kind,created_at) "+
                                "VALUES(?,NULL,'owner_redacted_terminal',?)",
                            arrayOf(taskId,now)
                        )
                        db.setTransactionSuccessful()
                        true
                    }finally{db.endTransaction()}
                }finally{helper.close()}
            }}catch(_:Exception){false}
        }

        /** A foreground-only caller may obtain these locally decrypted owner
         * summaries. Never include them in model tool observations or telemetry.
         */
        fun agentTaskHistory(context:Context,limit:Int,
                             manualOnly:Boolean=false):JSONArray {
            // Reconcile stale claims before taking the DB history mutex.
            // Paused reviewed tasks remain owner-resumable; uncertain ones do not.
            if(manualOnly)NexaTaskCoordinator.recoverStaleInFlight(context)
            return synchronized(lock) {
            val results=JSONArray()
            val helper=NexaConversationDb(context)
            try {
                helper.readableDatabase.rawQuery(
                    if(manualOnly)
                        "SELECT task_id,session_id,origin,status,policy_version,goal_cipher,created_at,updated_at,plan_revision FROM agent_tasks WHERE session_id LIKE 'owner-%' AND origin IN ('chat','live-voice','assistant-role','overlay') AND policy_version IN ('owner-review-v1','owner-preview-v1') ORDER BY updated_at DESC LIMIT ?"
                    else
                        "SELECT task_id,session_id,origin,status,policy_version,goal_cipher,created_at,updated_at,plan_revision FROM agent_tasks ORDER BY updated_at DESC LIMIT ?",
                    arrayOf(limit.coerceIn(1,200).toString())
                ).use { cursor ->
                    while(cursor.moveToNext()) {
                        val text=try{decrypt(cursor.getBlob(5))}
                            catch (_:Exception){"[encrypted task unavailable]"}
                        results.put(JSONObject().put("taskId",cursor.getString(0))
                            .put("sessionId",cursor.getString(1))
                            .put("origin",cursor.getString(2))
                            .put("status",cursor.getString(3))
                            .put("policyVersion",cursor.getString(4))
                            .put("goal",text)
                            .put("createdAt",cursor.getLong(6))
                            .put("updatedAt",cursor.getLong(7))
                            .put("revision",cursor.getInt(8)))
                    }
                }
            } finally {helper.close()}
            results
            }
        }

        fun append(context:Context, session:String, channel:String, provider:String,
                   role:String, text:String) {
            if (text.isBlank() || text.length>12000 || session.length !in 1..100 ||
                channel !in setOf("chat","voice","tool") ||
                role !in setOf("user","assistant","tool") || provider.length>45) return
            try { synchronized(lock) {
                val db=NexaConversationDb(context)
                try {
                    db.writableDatabase.compileStatement(
                        "INSERT INTO conversation_entries(session_id,channel,provider,role,body,created_at) VALUES(?,?,?,?,?,?)"
                    ).use { statement ->
                        statement.bindString(1,session)
                        statement.bindString(2,channel)
                        statement.bindString(3,provider)
                        statement.bindString(4,role)
                        statement.bindBlob(5,encrypt(text))
                        statement.bindLong(6,System.currentTimeMillis())
                        statement.executeInsert()
                    }
                } finally { db.close() }
            }} catch (_:Exception) {
                // Storage errors must never terminate live microphone/model streaming.
            }
        }
        fun activeChatSession(context:Context):String = synchronized(lock) {
            val helper=NexaConversationDb(context)
            try {
                val db=helper.writableDatabase
                val current=db.rawQuery(
                    "SELECT session_id FROM conversation_session_state WHERE state_key='active_chat'",
                    null
                ).use { cursor->if(cursor.moveToFirst())cursor.getString(0) else null }
                if(current!=null&&current.matches(Regex("[A-Za-z0-9_-]{1,100}")))return@synchronized current
                val created="chat-"+UUID.randomUUID().toString()
                db.execSQL("INSERT OR REPLACE INTO conversation_session_state(state_key,session_id,updated_at) VALUES('active_chat',?,?)",
                    arrayOf<Any>(created,System.currentTimeMillis()))
                created
            } finally {helper.close()}
        }
        fun startNewChatSession(context:Context):String = synchronized(lock) {
            val created="chat-"+UUID.randomUUID().toString()
            val helper=NexaConversationDb(context)
            try {
                helper.writableDatabase.execSQL(
                    "INSERT OR REPLACE INTO conversation_session_state(state_key,session_id,updated_at) VALUES('active_chat',?,?)",
                    arrayOf<Any>(created,System.currentTimeMillis())
                )
                created
            } finally {helper.close()}
        }
        /** Encrypted durable checkpoint. Write before any dependent native action.
         * Only the owner-created task and verified observations are persisted.
         */
        /**
         * Atomically checkpoint the existing multi-action Voice cursor and
         * mirror its non-executable metadata into the canonical v3 task ledger.
         * Progress is NOT evidence that an external app action succeeded.
         *
         * Never move a checkpoint backwards, replace its original request,
         * change its step topology, or reopen a terminal Voice task.
         */
        fun saveTask(context:Context,taskId:String,sessionId:String,status:String,
                     stepIndex:Int,request:String,steps:List<String>,evidence:String=""):Boolean {
            if(!taskId.matches(Regex("[A-Za-z0-9-]{8,100}")) ||
                sessionId.length !in 1..100 || stepIndex !in 0..steps.size ||
                steps.isEmpty() || steps.size>8 || steps.any{it.length !in 1..160} ||
                request.length !in 1..500 || evidence.length>350 ||
                status !in setOf("planned","awaiting_approval","executing","verifying",
                    "verified","failed","uncertain","cancelled","completed"))return false
            return try { synchronized(lock) {
                val helper=NexaConversationDb(context)
                try {
                    val db=helper.writableDatabase
                    val payload=JSONObject().put("request",request)
                        .put("steps",JSONArray(steps)).put("evidence",evidence)
                    // Perform all Keystore operations before starting the
                    // transaction, so one write never exposes partial state.
                    val checkpointCipher=encrypt(payload.toString())
                    val goalCipher=encrypt(request)
                    val argsCipher=encrypt("{}")
                    db.beginTransaction()
                    try {
                        data class Prior(val session:String,val status:String,
                                         val index:Int,val payload:ByteArray)
                        val old=db.rawQuery(
                            "SELECT session_id,status,step_index,payload "+
                                "FROM voice_task_checkpoints WHERE task_id=?",
                            arrayOf(taskId)
                        ).use { row ->
                            if(row.moveToFirst())Prior(
                                row.getString(0),row.getString(1),
                                row.getInt(2),row.getBlob(3)) else null
                        }
                        if(old!=null){
                            if(old.session!=sessionId || stepIndex<old.index ||
                                old.status in setOf("completed","cancelled","failed","uncertain"))
                                return@synchronized false
                            // A reused task identity cannot silently swap
                            // recipient/app/goal or previously saved step text.
                            val prior=JSONObject(decrypt(old.payload))
                            val oldSteps=prior.optJSONArray("steps")
                                ?:return@synchronized false
                            val unchanged=oldSteps.length()==steps.size &&
                                (0 until oldSteps.length()).all {
                                    oldSteps.optString(it)==steps[it]
                                }
                            if(prior.optString("request")!=request || !unchanged)
                                return@synchronized false
                        }
                        val now=System.currentTimeMillis()
                        db.compileStatement(
                            "INSERT OR REPLACE INTO voice_task_checkpoints("+
                                "task_id,session_id,status,step_index,payload,updated_at) "+
                                "VALUES(?,?,?,?,?,?)"
                        ).use { statement ->
                            statement.bindString(1,taskId)
                            statement.bindString(2,sessionId)
                            statement.bindString(3,status)
                            statement.bindLong(4,stepIndex.toLong())
                            statement.bindBlob(5,checkpointCipher)
                            statement.bindLong(6,now)
                            check(statement.executeInsert()!=-1L)
                        }
                        NexaLegacyVoiceTaskMirror.writeInTransaction(
                            db,taskId,sessionId,status,stepIndex,steps.size,
                            goalCipher,argsCipher,now
                        )
                        db.setTransactionSuccessful()
                        true
                    }finally{db.endTransaction()}
                } finally {helper.close()}
            }} catch (_:Exception) {false}
        }
        fun taskHistory(context:Context,limit:Int):JSONArray = synchronized(lock) {
            val rows=JSONArray()
            val helper=NexaConversationDb(context)
            try {
                helper.readableDatabase.rawQuery(
                    "SELECT task_id,session_id,status,step_index,payload,updated_at FROM voice_task_checkpoints ORDER BY updated_at DESC,rowid DESC LIMIT ?",
                    arrayOf(limit.coerceIn(1,1000).toString())
                ).use { c ->
                    while(c.moveToNext()) {
                        val body=try{ JSONObject(decrypt(c.getBlob(4))) }
                            catch (_:Exception){ JSONObject().put("unavailable",true) }
                        rows.put(JSONObject().put("taskId",c.getString(0))
                            .put("sessionId",c.getString(1)).put("status",c.getString(2))
                            .put("stepIndex",c.getInt(3)).put("goal",body.optString("request"))
                            .put("steps",body.optJSONArray("steps")?:JSONArray())
                            .put("lastEvidence",body.optString("evidence"))
                            .put("updatedAt",c.getLong(5)))
                    }
                }
            } finally { helper.close() }
            val chronological=JSONArray()
            for(i in rows.length()-1 downTo 0)chronological.put(rows.getJSONObject(i))
            chronological
        }
        fun history(context:Context, limit:Int):JSONArray = synchronized(lock) {
            val rows=JSONArray()
            val helper=NexaConversationDb(context)
            try {
                helper.readableDatabase.rawQuery(
                    "SELECT id,session_id,channel,provider,role,body,created_at FROM conversation_entries ORDER BY id DESC LIMIT ?",
                    arrayOf(limit.coerceIn(1,10000).toString())
                ).use { cursor ->
                    while(cursor.moveToNext()){
                        val item=JSONObject()
                            .put("id",cursor.getLong(0))
                            .put("sessionId",cursor.getString(1))
                            .put("channel",cursor.getString(2))
                            .put("provider",cursor.getString(3))
                            .put("role",cursor.getString(4))
                            .put("createdAt",cursor.getLong(6))
                        val value=try { decrypt(cursor.getBlob(5)) }
                            catch (_:Exception) { "[encrypted entry unavailable]" }
                        rows.put(item.put("text",value))
                    }
                }
            } finally { helper.close() }
            val chronological=JSONArray()
            for(i in rows.length()-1 downTo 0) chronological.put(rows.getJSONObject(i))
            chronological
        }
        /** Return only a small, active-chat transcript window to the foreground
         * local planner. Other sessions, voice turns, tool rows and task data
         * never cross this bridge. A resumed turn can exclude its prior
         * unfinished request and all following status messages.
         */
        fun chatContext(context:Context,session:String,provider:String,
                        excludeLatestRequest:String,limit:Int):JSONArray {
            if(!session.matches(Regex("[A-Za-z0-9_-]{1,100}")) ||
                provider.length>45 || provider.any{!it.isLetterOrDigit()&&it !in "._-"} ||
                excludeLatestRequest.length>2000)return JSONArray()
            return synchronized(lock) {
                val entries=ArrayList<Pair<String,String>>()
                val helper=NexaConversationDb(context)
                try {
                    helper.readableDatabase.rawQuery(
                        "SELECT role,body FROM conversation_entries WHERE session_id=? "+
                            "AND (?='' OR provider=?) "+
                            "AND channel='chat' AND role IN ('user','assistant') "+
                            "ORDER BY id DESC LIMIT ?",
                        arrayOf(session,provider,provider,limit.coerceIn(1,32).toString())
                    ).use { cursor ->
                        while(cursor.moveToNext()) {
                            val text=try { decrypt(cursor.getBlob(1)) }
                                catch (_:Exception) { continue }
                            if(text.isNotBlank())entries.add(cursor.getString(0) to text)
                        }
                    }
                } finally { helper.close() }
                entries.reverse()
                if(excludeLatestRequest.isNotBlank()) {
                    val pending=entries.indexOfLast { it.first=="user" && it.second==excludeLatestRequest }
                    if(pending>=0)entries.subList(pending,entries.size).clear()
                }
                val selected=entries.takeLast(8)
                val result=JSONArray()
                var remaining=3600
                for((role,raw) in selected) {
                    if(remaining<=0)break
                    val text=raw.take(minOf(900,remaining))
                    if(text.isBlank())continue
                    result.put(JSONObject().put("role",role).put("text",text))
                    remaining-=text.length
                }
                result
            }
        }
        /**
         * Bounded local BYOK context plus one source page for background
         * compaction. Transcript and summary ciphertext stay in SQLite; only
         * the bounded rows and an authenticated-decrypted summary cross RN.
         */
        fun conversationContextBundle(context:Context,session:String,provider:String,
                                      excludeLatestRequest:String):JSONObject {
            val empty=JSONObject().put("recent",JSONArray()).put("summary",JSONObject.NULL)
                .put("summaryVersion",0).put("summaryStatus","none")
                .put("summaryThroughId","0").put("summaryFirstId","0")
                .put("summarySourceCount",0).put("summaryDigest",summaryDigestRoot())
                .put("sourceMessages",JSONArray()).put("scanThroughId","0")
                .put("hasMoreSources",false)
            if(!validChatSummaryScope(session,provider)||excludeLatestRequest.length>2000)return empty
            return try { synchronized(lock) {
                val helper=NexaConversationDb(context)
                try {
                    val db=helper.writableDatabase
                    data class Entry(val id:Long,val role:String,val body:ByteArray,val text:String?)
                    val entries=ArrayList<Entry>()
                    db.rawQuery("SELECT id,role,body FROM conversation_entries WHERE session_id=? AND provider=? "+
                        "AND channel='chat' AND role IN ('user','assistant') ORDER BY id DESC LIMIT 256",
                        arrayOf(session,provider)).use { cursor ->
                        while(cursor.moveToNext()) {
                            val body=cursor.getBlob(2)
                            val text=try {decrypt(body)} catch (_:Exception) {null}
                            entries.add(Entry(cursor.getLong(0),cursor.getString(1),body,text))
                        }
                    }
                    val pendingId=if(excludeLatestRequest.isBlank())null else
                        entries.firstOrNull{it.role=="user"&&it.text==excludeLatestRequest}?.id
                    if(excludeLatestRequest.isNotBlank()&&pendingId==null)return@synchronized empty
                    val prior=entries.filter{it.text!=null&&(pendingId==null||it.id<pendingId)}
                    val recentRows=prior.take(8)
                    val recent=JSONArray()
                    for(entry in recentRows.asReversed())recent.put(JSONObject()
                        .put("id",entry.id.toString()).put("role",entry.role).put("text",entry.text))
                    val cutoffId=if(prior.size>8)recentRows.lastOrNull()?.id?:0L else 0L

                    var status="none";var version=0;var throughId=0L;var firstId=0L
                    var sourceCount=0;var digest=summaryDigestRoot();var summaryText:String?=null
                    val old=db.rawQuery("SELECT source_first_entry_id,source_through_entry_id,"+
                        "source_message_count,source_digest,summary_cipher,status,version "+
                        "FROM conversation_context_summaries WHERE session_id=? AND provider=?",
                        arrayOf(session,provider)).use { cursor ->
                        if(cursor.moveToFirst()) {
                            firstId=cursor.getLong(0);throughId=cursor.getLong(1)
                            sourceCount=cursor.getInt(2);digest=cursor.getString(3)
                            status=cursor.getString(5);version=cursor.getInt(6)
                            if(status=="active") {
                                summaryText=try {decrypt(cursor.getBlob(4))}
                                    catch (_:Exception) {null}
                                val validSummary=try{summaryText?.let{JSONObject(it).optInt("version")==1}==true}
                                    catch(_:Exception){false}
                                if(summaryText==null||summaryText!!.length>12_000||!validSummary) {
                                    db.execSQL("UPDATE conversation_context_summaries SET status='stale',version=version+1,updated_at=? "+
                                        "WHERE session_id=? AND provider=? AND status='active'",
                                        arrayOf<Any>(System.currentTimeMillis(),session,provider))
                                    status="stale";version+=1;summaryText=null
                                }
                            }
                            true
                        } else false
                    }
                    if(!old){status="none";version=0;throughId=0;firstId=0;sourceCount=0
                        digest=summaryDigestRoot();summaryText=null}
                    // A restored old request must never receive a summary that
                    // includes transcript rows created after that request.
                    val usableSummary=summaryText?.takeIf{status=="active"&&cutoffId>0&&throughId<cutoffId}
                    val baseThrough=if(status=="active")throughId else 0L
                    val sources=JSONArray();var scanThrough=baseThrough
                    if(cutoffId>baseThrough) {
                        db.rawQuery("SELECT id,role,body FROM conversation_entries WHERE session_id=? AND provider=? "+
                            "AND channel='chat' AND role IN ('user','assistant') AND id>? AND id<? "+
                            "ORDER BY id ASC LIMIT 64",arrayOf(session,provider,baseThrough.toString(),cutoffId.toString())).use { cursor ->
                            var validCount=0
                            while(cursor.moveToNext()) {
                                val id=cursor.getLong(0);val role=cursor.getString(1);val body=cursor.getBlob(2)
                                scanThrough=id
                                val text=try {decrypt(body)} catch (_:Exception) {null}
                                if(!text.isNullOrBlank()&&!LOCAL_SUMMARY_SECRET.containsMatchIn(text)&&validCount<16) {
                                    sources.put(JSONObject().put("id",id.toString()).put("role",role).put("text",text.take(1600)))
                                    validCount++
                                }
                                if(validCount>=16)break
                            }
                        }
                    }
                    val hasMore=if(cutoffId>scanThrough)db.rawQuery(
                        "SELECT 1 FROM conversation_entries WHERE session_id=? AND provider=? AND channel='chat' "+
                            "AND role IN ('user','assistant') AND id>? AND id<? LIMIT 1",
                        arrayOf(session,provider,scanThrough.toString(),cutoffId.toString())
                    ).use{it.moveToFirst()} else false
                    val summaryValue:Any=usableSummary?:JSONObject.NULL
                    JSONObject().put("recent",recent).put("summary",summaryValue)
                        .put("summaryVersion",version).put("summaryStatus",status)
                        .put("summaryThroughId",throughId.toString()).put("summaryFirstId",firstId.toString())
                        .put("summarySourceCount",sourceCount).put("summaryDigest",digest)
                        .put("sourceMessages",sources).put("scanThroughId",scanThrough.toString())
                        .put("hasMoreSources",hasMore)
                } finally {helper.close()}
            }} catch (_:Exception) {empty}
        }

        /** Compare-and-swap one encrypted source page into the continuity summary. */
        fun saveConversationContextSummary(context:Context,session:String,provider:String,
            expectedVersion:Int,expectedStatus:String,expectedThroughId:String,
            scanThroughId:String,summaryJson:String):Boolean {
            if(!validChatSummaryScope(session,provider)||expectedVersion !in 0..1_000_000||
                expectedStatus !in setOf("none","active","stale")||summaryJson.length !in 1..10_000)
                return false
            val expectedThrough=expectedThroughId.toLongOrNull()?:return false
            val scanThrough=scanThroughId.toLongOrNull()?:return false
            if(expectedThrough<0||scanThrough<=0)return false
            val summary=try{JSONObject(summaryJson)}catch(_:Exception){return false}
            if(summary.optInt("version")!=1)return false
            val items=summary.optJSONArray("entries")?:return false
            if(items.length()>36)return false
            val citations=LinkedHashSet<Long>()
            val unsafe=Regex("(?i)(\\b(?:api[_ -]?key|password|passwd|client[_ -]?secret|access[_ -]?token|refresh[_ -]?token)\\s*[:=]\\s*[^\\s,;]+|\\bBearer\\s+[A-Za-z0-9._~+/-]{16,}|\\bsk-[A-Za-z0-9]{20,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)")
            for(i in 0 until items.length()) {
                val item=items.optJSONObject(i)?:return false
                if(item.optString("category") !in setOf("preference","project","decision","open_question","historical"))return false
                val text=item.optString("text")
                if(text.isBlank()||text.length>600||unsafe.containsMatchIn(text))return false
                val ids=item.optJSONArray("sourceMessageIds")?:return false
                if(ids.length() !in 1..4)return false
                for(j in 0 until ids.length()) {
                    val raw=ids.optString(j)
                    val id=raw.toLongOrNull()?:return false
                    if(id<=0||id>scanThrough) return false
                    citations.add(id)
                }
            }
            val encrypted=try{encrypt(summary.toString())}catch(_:Exception){return false}
            return try{synchronized(lock){
                val helper=NexaConversationDb(context)
                try {
                    val db=helper.writableDatabase
                    db.beginTransaction()
                    try {
                        data class State(val first:Long,val through:Long,val count:Int,
                                         val digest:String,val status:String,val version:Int,
                                         val summaryCipher:ByteArray)
                        val old=db.rawQuery("SELECT source_first_entry_id,source_through_entry_id,"+
                            "source_message_count,source_digest,status,version,summary_cipher "+
                            "FROM conversation_context_summaries WHERE session_id=? AND provider=?",
                            arrayOf(session,provider)).use{cursor->if(cursor.moveToFirst())State(
                                cursor.getLong(0),cursor.getLong(1),cursor.getInt(2),cursor.getString(3),
                                cursor.getString(4),cursor.getInt(5),cursor.getBlob(6))else null}
                        if(old==null) {
                            if(expectedVersion!=0||expectedStatus!="none"||expectedThrough!=0L)return@synchronized false
                        } else if(old.version!=expectedVersion||old.status!=expectedStatus||
                            old.through!=expectedThrough)return@synchronized false
                        val resetting=expectedStatus=="stale"
                        val baseThrough=if(resetting)0L else old?.through?:0L
                        val baseFirst=if(resetting)0L else old?.first?:0L
                        val baseCount=if(resetting)0 else old?.count?:0
                        var chained=if(resetting||old==null)summaryDigestRoot() else old.digest
                        var first=baseFirst;var count=baseCount;var lastSeen=baseThrough
                        val addedIds=LinkedHashSet<Long>()
                        val modelVisibleSourceIds=LinkedHashSet<Long>()
                        db.rawQuery("SELECT id,role,body FROM conversation_entries WHERE session_id=? AND provider=? "+
                            "AND channel='chat' AND role IN ('user','assistant') AND id>? AND id<=? ORDER BY id ASC",
                            arrayOf(session,provider,baseThrough.toString(),scanThrough.toString())).use{cursor->
                            while(cursor.moveToNext()) {
                                val id=cursor.getLong(0);val role=cursor.getString(1);val body=cursor.getBlob(2)
                                chained=summaryDigestNext(chained,id,role,body)
                                if(first==0L)first=id
                                count++;lastSeen=id;addedIds.add(id)
                                val text=try{decrypt(body)}catch(_:Exception){null}
                                if(modelVisibleSourceIds.size<16&&!text.isNullOrBlank()&&
                                    !LOCAL_SUMMARY_SECRET.containsMatchIn(text))modelVisibleSourceIds.add(id)
                            }
                        }
                        if(lastSeen!=scanThrough||addedIds.isEmpty())return@synchronized false
                        val priorCitationIds=LinkedHashSet<Long>()
                        if(!resetting&&old!=null) {
                            val previous=try{JSONObject(decrypt(old.summaryCipher))}catch(_:Exception){return@synchronized false}
                            val previousItems=previous.optJSONArray("entries")?:return@synchronized false
                            for(i in 0 until previousItems.length()) {
                                val refs=previousItems.optJSONObject(i)?.optJSONArray("sourceMessageIds")?:continue
                                for(j in 0 until refs.length())refs.optString(j).toLongOrNull()?.let{priorCitationIds.add(it)}
                            }
                        }
                        val allowed=priorCitationIds+modelVisibleSourceIds
                        if(citations.any{it !in allowed})return@synchronized false
                        db.rawQuery("SELECT id FROM conversation_entries WHERE session_id=? AND provider=? "+
                            "AND channel='chat' AND role IN ('user','assistant') AND id<=? ORDER BY id ASC LIMIT 1",
                            arrayOf(session,provider,scanThrough.toString())).use{cursor->
                            if(cursor.moveToFirst()&&first!=cursor.getLong(0)) {
                                if(baseFirst==0L)first=cursor.getLong(0)
                            }
                        }
                        val nextVersion=(old?.version?:0)+1
                        val now=System.currentTimeMillis()
                        db.compileStatement("INSERT OR REPLACE INTO conversation_context_summaries("+
                            "session_id,provider,source_first_entry_id,source_through_entry_id,"+
                            "source_message_count,source_digest,summary_cipher,status,version,updated_at) "+
                            "VALUES(?,?,?,?,?,?,?,'active',?,?)").use{statement->
                            statement.bindString(1,session);statement.bindString(2,provider)
                            statement.bindLong(3,first);statement.bindLong(4,scanThrough)
                            statement.bindLong(5,count.toLong());statement.bindString(6,chained)
                            statement.bindBlob(7,encrypted);statement.bindLong(8,nextVersion.toLong())
                            statement.bindLong(9,now)
                            check(statement.executeInsert()!=-1L)
                        }
                        db.setTransactionSuccessful();true
                    }finally{db.endTransaction()}
                }finally{helper.close()}
            }}catch(_:Exception){false}
        }

        private fun validChatSummaryScope(session:String,provider:String)=
            session.matches(Regex("[A-Za-z0-9_-]{1,100}"))&&provider.isNotBlank()&&provider.length<=45&&
                provider.all{it.isLetterOrDigit()||it in "._-"}
        private fun summaryDigestRoot():String=summaryHex(MessageDigest.getInstance("SHA-256")
            .digest("Nexa-local-chat-summary-v1".toByteArray(StandardCharsets.UTF_8)))
        private fun summaryDigestNext(previous:String,id:Long,role:String,body:ByteArray):String {
            val digest=MessageDigest.getInstance("SHA-256")
            digest.update(previous.toByteArray(StandardCharsets.US_ASCII));digest.update(0.toByte())
            digest.update(id.toString().toByteArray(StandardCharsets.US_ASCII));digest.update(0.toByte())
            digest.update(role.toByteArray(StandardCharsets.US_ASCII));digest.update(0.toByte())
            digest.update(body)
            return summaryHex(digest.digest())
        }
        private fun summaryHex(bytes:ByteArray)=bytes.joinToString(""){"%02x".format(it)}
        /** Return true only when this provider-scoped chat has messages beyond
         * the normal eight-message prompt window. A resumed request is treated
         * as the boundary, and later assistant/status rows are excluded.
         */
        fun hasEarlierChatContext(context:Context,session:String,provider:String,
                                  excludeLatestRequest:String):Boolean {
            if(!session.matches(Regex("[A-Za-z0-9_-]{1,100}")) ||
                provider.isBlank() || provider.length>45 ||
                provider.any{!it.isLetterOrDigit()&&it !in "._-"} ||
                excludeLatestRequest.length>2000)return false
            return try { synchronized(lock) {
                val entries=ArrayList<Pair<String,String>>()
                val helper=NexaConversationDb(context)
                try {
                    helper.readableDatabase.rawQuery(
                        "SELECT role,body FROM conversation_entries WHERE session_id=? AND provider=? "+
                            "AND channel='chat' AND role IN ('user','assistant') "+
                            "ORDER BY id DESC LIMIT 64",
                        arrayOf(session,provider)
                    ).use { cursor ->
                        while(cursor.moveToNext()) {
                            val text=try { decrypt(cursor.getBlob(1)) }
                                catch (_:Exception) { continue }
                            if(text.isNotBlank())entries.add(cursor.getString(0) to text)
                        }
                    }
                } finally { helper.close() }
                val boundary=if(excludeLatestRequest.isBlank())-1 else
                    entries.indexOfFirst { it.first=="user" && it.second==excludeLatestRequest }
                if(excludeLatestRequest.isNotBlank()&&boundary<0)return@synchronized false
                val prior=if(boundary>=0)entries.drop(boundary+1) else entries
                if(prior.size>8)return@synchronized true
                var remaining=3600
                for((_,text) in prior.take(8).asReversed()){
                    if(remaining<=0)return@synchronized true
                    val included=minOf(900,remaining)
                    if(text.length>included)return@synchronized true
                    remaining-=included
                }
                false
            }} catch (_:Exception) {false}
        }
        /** Search bounded encrypted local transcript rows for same-chat,
         * same-provider context older than the current request. Only matching
         * user/assistant text crosses the native bridge; it remains untrusted.
         */
        fun searchEarlierChatContext(context:Context,session:String,provider:String,
                                     currentRequest:String,query:String,limit:Int):JSONArray {
            val empty=JSONArray()
            if(!session.matches(Regex("[A-Za-z0-9_-]{1,100}")) ||
                provider.isBlank() || provider.length>45 ||
                provider.any{!it.isLetterOrDigit()&&it !in "._-"} ||
                currentRequest.isBlank() || currentRequest.length>2000 ||
                query.trim().length<2 || query.length>300 || limit !in 1..5)return empty
            val stopWords=setOf("a","an","and","are","about","did","do","for","from",
                "how","i","in","is","it","me","my","of","on","or","please",
                "say","said","tell","that","the","to","was","we","what","when",
                "where","which","who","why","with","you","your")
            val terms=query.lowercase(Locale.ROOT)
                .split(Regex("[^\\p{L}\\p{N}]+"))
                .filter{it.length>=2&&it !in stopWords}.distinct().take(8)
            if(terms.isEmpty())return empty
            val currentTerms=currentRequest.lowercase(Locale.ROOT)
                .split(Regex("[^\\p{L}\\p{N}]+"))
                .filter{it.length>=2&&it !in stopWords}.toSet()
            if(terms.none{it in currentTerms})return empty
            val secretAssignment=Regex("""(?i)\b(?:password|passcode|pin|otp|one[- ]time code|verification code|api key|secret|access token|refresh token|private key)\b.{0,24}(?:is|:|=)\s*\S+""")
            val credentialToken=Regex("""(?i)\b(?:sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,})\b""")
            fun hasCredentialLikeMaterial(text:String)=
                secretAssignment.containsMatchIn(text)||credentialToken.containsMatchIn(text)
            data class Entry(val id:Long,val role:String,val text:String)
            return try { synchronized(lock) {
                val entries=ArrayList<Entry>()
                val helper=NexaConversationDb(context)
                try {
                    helper.readableDatabase.rawQuery(
                        "SELECT id,role,body FROM conversation_entries WHERE session_id=? AND provider=? "+
                            "AND channel='chat' AND role IN ('user','assistant') "+
                            "ORDER BY id DESC LIMIT 501",
                        arrayOf(session,provider)
                    ).use { cursor ->
                        while(cursor.moveToNext()) {
                            val text=try { decrypt(cursor.getBlob(2)) }
                                catch (_:Exception) { continue }
                            if(text.isNotBlank())entries.add(Entry(cursor.getLong(0),cursor.getString(1),text))
                        }
                    }
                } finally { helper.close() }
                val boundary=entries.indexOfFirst { it.role=="user"&&it.text==currentRequest }
                if(boundary<0)return@synchronized empty
                val matches=entries.drop(boundary+1).take(500).mapNotNull { entry ->
                    if(hasCredentialLikeMaterial(entry.text))return@mapNotNull null
                    val normalized=entry.text.lowercase(Locale.ROOT)
                        .split(Regex("[^\\p{L}\\p{N}]+"))
                        .filter{it.isNotBlank()}.toSet()
                    val score=terms.count{it in normalized}
                    if(score==0)null else {
                        val phraseBonus=if(terms.size>1&&terms.all{it in normalized})4 else 0
                        Triple(entry,score*10+phraseBonus,entry.id)
                    }
                }.sortedWith(compareByDescending<Triple<Entry,Int,Long>>{it.second}
                    .thenByDescending{it.third}).take(limit)
                var remaining=3600
                val result=JSONArray()
                for((entry,_,_) in matches){
                    if(remaining<=0)break
                    val text=entry.text.take(minOf(900,remaining))
                    if(text.isBlank())continue
                    result.put(JSONObject().put("role",entry.role).put("text",text))
                    remaining-=text.length
                }
                result
            }} catch (_:Exception) {empty}
        }
        fun export(context:Context):String =
            JSONObject().put("schemaVersion",3).put("source","Nexa custom.db")
                .put("exportedAt",System.currentTimeMillis())
                .put("entries",history(context,10000))
                .put("tasks",taskHistory(context,1000))
                .put("agentTasks",agentTaskHistory(context,200))
                .put("androidProcessExits",NexaCrashDiagnostics.recent(context,12)).toString(2)
    }
}
class NexaConversationModule(private val reactContext:ReactApplicationContext):
    ReactContextBaseJavaModule(reactContext) {
    override fun getName()="PAAConversationHistory"
    @ReactMethod fun appendEntry(session:String,channel:String,provider:String,role:String,
                                 text:String,promise:Promise) {
        NexaConversationDb.append(reactContext,session,channel,provider,role,text)
        promise.resolve(true)
    }
    @ReactMethod fun recentEntries(limit:Int,promise:Promise) {
        try { promise.resolve(NexaConversationDb.history(reactContext,limit.coerceIn(1,200)).toString()) }
        catch (_:Exception) { promise.reject("HISTORY_READ","Cannot read local conversation history") }
    }
    @ReactMethod fun recentChatContext(session:String,provider:String,
                                       excludeLatestRequest:String,limit:Int,promise:Promise) {
        try {
            promise.resolve(NexaConversationDb.chatContext(
                reactContext,session,provider,excludeLatestRequest,limit.coerceIn(1,32)
            ).toString())
        } catch (_:Exception) {
            promise.reject("CHAT_CONTEXT_READ","Cannot read active chat context")
        }
    }
    @ReactMethod fun conversationContextBundle(session:String,provider:String,
        excludeLatestRequest:String,promise:Promise) {
        try {promise.resolve(NexaConversationDb.conversationContextBundle(
            reactContext,session,provider,excludeLatestRequest).toString())}
        catch (_:Exception) {promise.reject("CHAT_CONTEXT_BUNDLE","Cannot read encrypted chat context")}
    }
    @ReactMethod fun saveConversationContextSummary(session:String,provider:String,
        expectedVersion:Int,expectedStatus:String,expectedThroughId:String,
        scanThroughId:String,summaryJson:String,promise:Promise) {
        try {promise.resolve(NexaConversationDb.saveConversationContextSummary(
            reactContext,session,provider,expectedVersion,expectedStatus,expectedThroughId,
            scanThroughId,summaryJson))}
        catch (_:Exception) {promise.reject("CHAT_SUMMARY_WRITE","Cannot save encrypted chat summary")}
    }
    @ReactMethod fun hasEarlierChatContext(session:String,provider:String,
                                          excludeLatestRequest:String,promise:Promise) {
        try { promise.resolve(NexaConversationDb.hasEarlierChatContext(
            reactContext,session,provider,excludeLatestRequest)) }
        catch (_:Exception) { promise.resolve(false) }
    }
    @ReactMethod fun searchEarlierChatContext(session:String,provider:String,
        currentRequest:String,query:String,limit:Int,promise:Promise) {
        try { promise.resolve(NexaConversationDb.searchEarlierChatContext(
            reactContext,session,provider,currentRequest,query,limit).toString()) }
        catch (_:Exception) { promise.reject("CHAT_HISTORY_SEARCH","Cannot search earlier local chat") }
    }
    @ReactMethod fun getActiveChatSession(promise:Promise) {
        try { promise.resolve(NexaConversationDb.activeChatSession(reactContext)) }
        catch (_:Exception) { promise.reject("CHAT_SESSION_READ","Cannot restore the active local chat") }
    }
    @ReactMethod fun beginNewChatSession(promise:Promise) {
        try { promise.resolve(NexaConversationDb.startNewChatSession(reactContext)) }
        catch (_:Exception) { promise.reject("CHAT_SESSION_WRITE","Cannot start a new local chat") }
    }
    @ReactMethod fun recentTasks(limit:Int,promise:Promise) {
        try { promise.resolve(NexaConversationDb.taskHistory(reactContext,limit.coerceIn(1,200)).toString()) }
        catch (_:Exception) { promise.reject("TASK_HISTORY","Cannot read local task history") }
    }
    /**
     * Explicit in-foreground owner action. The Android service mints the task
     * identity; neither provider/model text nor another app can select an ID.
     * This saves encrypted review-only data, never a runnable mandate.
     */
    @ReactMethod fun createOwnerTaskProposal(goal:String,promise:Promise) {
        if(reactContext.currentActivity?.hasWindowFocus()!=true) {
            promise.reject("NOT_FOREGROUND","Open Nexa to save a task proposal")
            return
        }
        val text=goal.trim()
        if(text.length !in 1..500 || text.any {
            it == '\u0000' || (it.code<32 && it!='\n' && it!='\t')
        }) {
            promise.reject("TASK_INVALID","Enter a short task description")
            return
        }
        try {
            val id="task-"+UUID.randomUUID().toString()
            val session="owner-"+UUID.randomUUID().toString()
            if(!NexaConversationDb.saveProposedAgentTask(
                reactContext,id,session,"chat","owner-review-v1",text
            )) {
                promise.reject("TASK_NOT_SAVED","The encrypted task could not be saved")
                return
            }
            promise.resolve(id)
        }catch (_:Exception) {
            promise.reject("TASK_NOT_SAVED","The encrypted task could not be saved")
        }
    }
    /** Owner explicitly pressed Save on a task surfaced by Sarvam/OpenAI,
     * Android assistant role, or overlay. Only Android can mint the source
     * handoff token; the goal must exactly match the original spoken/typed
     * request. No pending action/mandate is created.
     */
    @ReactMethod fun createOwnerTaskFromHandoff(
        token:String,goal:String,promise:Promise
    ) {
        if(reactContext.currentActivity?.hasWindowFocus()!=true) {
            promise.reject("NOT_FOREGROUND","Open Nexa to save this request")
            return
        }
        try {
            val id=NexaOwnerTaskReview.saveViewed(reactContext,token,goal)
            if(id==null)promise.reject("HANDOFF_EXPIRED",
                "Task handoff expired or was already saved. Review a new request.")
            else promise.resolve(id)
        }catch (_:Exception) {
            promise.reject("TASK_NOT_SAVED","Could not store the encrypted task")
        }
    }

    /** Explicit owner cancellation of an unpersisted cross-surface draft. */
    @ReactMethod fun discardOwnerTaskHandoff(token:String,promise:Promise) {
        if(reactContext.currentActivity?.hasWindowFocus()!=true) {
            promise.reject("NOT_FOREGROUND","Open Nexa to discard the task review")
            return
        }
        try {
            promise.resolve(NexaOwnerTaskReview.discardViewed(token))
        }catch (_:Exception) {
            promise.reject("HANDOFF_DISCARD","Could not discard task review")
        }
    }

    /** Consume a voice-origin request into the existing owner review UI.
     * It does not create, approve or execute a task.
     */
    @ReactMethod fun consumePendingOwnerTaskReview(promise:Promise) {
        if(reactContext.currentActivity?.hasWindowFocus()!=true) {
            promise.reject("NOT_FOREGROUND","Open Nexa to review the spoken task")
            return
        }
        promise.resolve(NexaOwnerTaskReview.takeEnvelope()?.toString())
    }
    /**
     * Correct an unexecuted owner proposal using optimistic revision locking.
     * Any old tentative plan steps are invalidated transactionally.
     */
    @ReactMethod fun reviseOwnerTaskProposal(
        taskId:String,expectedRevision:Int,goal:String,promise:Promise
    ) {
        if(reactContext.currentActivity?.hasWindowFocus()!=true) {
            promise.reject("NOT_FOREGROUND","Open Nexa to correct the task")
            return
        }
        try {
            promise.resolve(NexaTaskLifecycle.reviseOwnerProposal(
                reactContext,taskId,expectedRevision,goal))
        }catch (_:Exception) {
            promise.reject("TASK_REVISION","Task revision could not be saved")
        }
    }

    /** Owner task detail is metadata-only: no stored arguments or approvals. */
    @ReactMethod fun ownerTaskReviewDetail(taskId:String,promise:Promise) {
        if(reactContext.currentActivity?.hasWindowFocus()!=true) {
            promise.reject("NOT_FOREGROUND","Open Nexa to inspect the task")
            return
        }
        try {
            val detail=NexaTaskLifecycle.ownerReviewDetail(reactContext,taskId)
            if(detail==null)promise.reject("TASK_NOT_FOUND","Task detail unavailable")
            else promise.resolve(detail.toString())
        }catch (_:Exception) {
            promise.reject("TASK_DETAIL","Could not read the task timeline")
        }
    }

    /** Decrypted only to an owner-visible foreground app; never a model tool. */
    @ReactMethod fun recentOwnerTaskProposals(limit:Int,promise:Promise) {
        if(reactContext.currentActivity?.hasWindowFocus()!=true) {
            promise.reject("NOT_FOREGROUND","Open Nexa to review local tasks")
            return
        }
        try {
            promise.resolve(NexaConversationDb.agentTaskHistory(
                reactContext,limit.coerceIn(1,50),manualOnly=true
            ).toString())
        } catch (_:Exception) {
            promise.reject("TASK_LIST","Cannot read encrypted task proposals")
        }
    }
    /** A canceled proposal cannot execute, be resumed or be uncanceled. */
    @ReactMethod fun cancelOwnerTaskProposal(taskId:String,promise:Promise) {
        if(reactContext.currentActivity?.hasWindowFocus()!=true) {
            promise.reject("NOT_FOREGROUND","Open Nexa to cancel a proposal")
            return
        }
        try {
            // Read-only migration compatibility for previously saved preview
            // requests. Both allowed policies must be owner-created chat notes.
            val cancelled=NexaConversationDb.cancelProposedAgentTask(
                reactContext,taskId,"owner-review-v1") ||
                NexaConversationDb.cancelProposedAgentTask(
                    reactContext,taskId,"owner-preview-v1")
            promise.resolve(cancelled)
        }catch (_:Exception) {
            promise.reject("TASK_CANCEL","Cannot persist proposal cancellation")
        }
    }

    /**
     * Read-only index of native tasks and legacy Voice checkpoints.
     * No legacy checkpoint may become authorization for a native action.
     */
    /** Owner-only redaction of a TERMINAL Voice task's private content.
     * Does not erase audit events, claims or task identities; never executes.
     */
    @ReactMethod fun redactTerminalLegacyVoiceTask(taskId:String,promise:Promise) {
        if(reactContext.currentActivity?.hasWindowFocus()!=true) {
            promise.reject("NOT_FOREGROUND","Open Nexa to clear Voice task details")
            return
        }
        try {
            promise.resolve(NexaLegacyVoiceTaskMirror.redactTerminal(reactContext,taskId))
        }catch (_:Exception) {
            promise.reject("VOICE_REDACTION","Could not clear Voice task details")
        }
    }

    @ReactMethod fun recentUnifiedTaskTimeline(limit:Int,promise:Promise) {
        if(reactContext.currentActivity?.hasWindowFocus()!=true) {
            promise.reject("NOT_FOREGROUND","Open Nexa to inspect your task timeline")
            return
        }
        try {
            promise.resolve(NexaUnifiedTaskTimeline.recent(
                reactContext,limit.coerceIn(1,60)).toString())
        }catch (_:Exception) {
            promise.reject("TASK_INDEX","Unified task timeline unavailable")
        }
    }

    /** Clear a cancelled owner task's encrypted description without deleting
     * the permanent identity, event history or action-replay evidence.
     */
    @ReactMethod fun clearCancelledOwnerTaskDetails(taskId:String,promise:Promise) {
        if(reactContext.currentActivity?.hasWindowFocus()!=true) {
            promise.reject("NOT_FOREGROUND","Open Nexa before clearing task details")
            return
        }
        try {
            promise.resolve(NexaConversationDb.redactCancelledOwnerProposal(
                reactContext,taskId))
        } catch (_:Exception) {
            promise.reject("TASK_REDACT","Unable to confirm encrypted task redaction")
        }
    }

    /** Owner-only privacy action for completed or uncertain task details.
     * Preserves immutable execution evidence and permanent replay fences.
     */
    @ReactMethod fun clearFinishedOwnerTaskDetails(taskId:String,promise:Promise) {
        if(reactContext.currentActivity?.hasWindowFocus()!=true) {
            promise.reject("NOT_FOREGROUND","Open Nexa before clearing task details")
            return
        }
        try {
            promise.resolve(NexaConversationDb.redactFinishedOwnerTask(
                reactContext,taskId))
        } catch (_:Exception) {
            promise.reject("TASK_REDACT","Could not verify terminal task redaction")
        }
    }

    /** Native task status is private to the focused owner UI. */
    @ReactMethod fun recentNativeTaskTimeline(limit:Int,promise:Promise) {
        if(reactContext.currentActivity?.hasWindowFocus()!=true) {
            promise.reject("NOT_FOREGROUND","Open Nexa to inspect task history")
            return
        }
        try {
            promise.resolve(NexaTaskCoordinator.recentOwnerTimeline(
                reactContext,limit.coerceIn(1,50)).toString())
        }catch (_:Exception) {
            promise.reject("TASK_TIMELINE","Native task history unavailable")
        }
    }
    /** Owner revocation is persisted and fences any concurrent result. */
    @ReactMethod fun revokeNativeTask(taskId:String,promise:Promise) {
        if(reactContext.currentActivity?.hasWindowFocus()!=true) {
            promise.reject("NOT_FOREGROUND","Open Nexa before cancelling a task")
            return
        }
        try {
            promise.resolve(NexaTaskCoordinator.revokeOwnerTask(reactContext,taskId))
        }catch (_:Exception) {
            promise.reject("TASK_REVOKE","Native task cancellation unavailable")
        }
    }

    @ReactMethod fun recentAndroidProcessExits(promise:Promise) {
        try {promise.resolve(NexaCrashDiagnostics.recent(reactContext,12).toString())}
        catch (_:Exception) {promise.reject("EXIT_REPORT","Cannot read Android process exits")}
    }
    @ReactMethod fun shareAndroidProcessExits(promise:Promise) {
        if(reactContext.currentActivity?.hasWindowFocus()!=true) {
            promise.reject("NOT_FOREGROUND","Open Nexa to export Android crash diagnostics")
            return
        }
        try {
            val directory=File(reactContext.cacheDir,"conversation-exports").apply {mkdirs()}
            val file=File(directory,"nexa-android-exits-"+System.currentTimeMillis()+".json")
            file.writeText(NexaCrashDiagnostics.ownerExport(reactContext),
                StandardCharsets.UTF_8)
            val uri=FileProvider.getUriForFile(reactContext,
                reactContext.packageName+".conversationprovider",file)
            val intent=Intent(Intent.ACTION_SEND).apply {
                type="application/json"
                putExtra(Intent.EXTRA_STREAM,uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                clipData=ClipData.newUri(reactContext.contentResolver,
                    "Nexa Android crash diagnostics",uri)
            }
            reactContext.currentActivity?.startActivity(
                Intent.createChooser(intent,"Share Nexa Android crash diagnostics"))
            promise.resolve(true)
        } catch (_:Exception) {
            promise.reject("EXIT_EXPORT","Could not share Android crash diagnostics")
        }
    }
    @ReactMethod fun copyAllHistory(promise:Promise) {
        if (reactContext.currentActivity?.hasWindowFocus()!=true) {
            promise.reject("NOT_FOREGROUND","Open Nexa to copy private conversation history")
            return
        }
        try {
            val content=NexaConversationDb.export(reactContext)
            val clipboard=reactContext.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            clipboard.setPrimaryClip(ClipData.newPlainText("Nexa conversation history",content))
            promise.resolve(true)
        } catch (_:Exception) { promise.reject("HISTORY_COPY","Could not copy local history") }
    }
    @ReactMethod fun shareAllHistory(promise:Promise) {
        if (reactContext.currentActivity?.hasWindowFocus()!=true) {
            promise.reject("NOT_FOREGROUND","Open Nexa to export private conversation history")
            return
        }
        try {
            val exportDir=File(reactContext.cacheDir,"conversation-exports").apply { mkdirs() }
            val file=File(exportDir,"nexa-conversations-"+System.currentTimeMillis()+".json")
            file.writeText(NexaConversationDb.export(reactContext),StandardCharsets.UTF_8)
            val uri=FileProvider.getUriForFile(reactContext,
                reactContext.packageName+".conversationprovider",file)
            val intent=Intent(Intent.ACTION_SEND).apply {
                type="application/json"
                putExtra(Intent.EXTRA_STREAM,uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                clipData=ClipData.newUri(reactContext.contentResolver,"Nexa private conversation export",uri)
            }
            reactContext.currentActivity?.startActivity(
                Intent.createChooser(intent,"Share Nexa conversation history"))
            promise.resolve(true)
        } catch (_:Exception) { promise.reject("HISTORY_EXPORT","Could not export local conversations") }
    }
}

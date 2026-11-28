import { useRef, useState } from 'react';
import {
  ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { AcaSession } from '../native/acaEmail';
import { getAcaConversationHistory, listAcaChatConversations, type AcaChatConversationSummary, type AcaConversationHistoryMessage } from '../native/acaChat';

type Props = {
  session: AcaSession;
  conversationId: string;
  organizationLabel: string;
  agentLabel: string;
  onSelectConversation(summary: AcaChatConversationSummary, signal: AbortSignal): Promise<void>;
};

function conversationStatuses(summary: AcaChatConversationSummary): string[] {
  const statuses: string[] = [];
  if (summary.activeRunStatus === 'paused') statuses.push('Background task paused');
  else if (summary.activeRunStatus) statuses.push('Background task running');
  if (summary.followUpStatus === 'queued') statuses.push('Next task queued');
  else if (summary.followUpStatus === 'promoted') statuses.push('Next task starting');
  if (summary.needsMcpReview) statuses.push('Owner review needed');
  return statuses;
}

export function AcaConversationHistoryPanel({ session, conversationId, organizationLabel, agentLabel, onSelectConversation }: Props) {
  const [visible, setVisible] = useState(false);
  const [view, setView] = useState<'conversations' | 'history'>('conversations');
  const [conversations, setConversations] = useState<AcaChatConversationSummary[]>([]);
  const [listBusy, setListBusy] = useState(false);
  const [listError, setListError] = useState('');
  const [selectionBusy, setSelectionBusy] = useState<string | null>(null);
  const [selectionError, setSelectionError] = useState('');
  const [messages, setMessages] = useState<AcaConversationHistoryMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [beforeMessageId, setBeforeMessageId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const list = useRef<FlatList<AcaConversationHistoryMessage>>(null);
  const generation = useRef(0);
  const inFlight = useRef(false);
  const listInFlight = useRef(false);
  const listAbort = useRef<AbortController | null>(null);
  const selectionAbort = useRef<AbortController | null>(null);
  const scrollToNewest = useRef(false);

  const close = () => {
    generation.current += 1;
    listAbort.current?.abort();
    listAbort.current = null;
    selectionAbort.current?.abort();
    selectionAbort.current = null;
    inFlight.current = false;
    listInFlight.current = false;
    setBusy(false);
    setListBusy(false);
    setSelectionBusy(null);
    setVisible(false);
  };

  const loadConversations = async () => {
    if (listInFlight.current) return;
    listInFlight.current = true;
    setListBusy(true);
    setListError('');
    setSelectionError('');
    const requestGeneration = generation.current;
    const controller = new AbortController();
    listAbort.current = controller;
    try {
      const items = await listAcaChatConversations(session, {
        organizationId: session.organizationId,
        agentId: session.agentId,
        signal: controller.signal,
      });
      if (requestGeneration === generation.current) setConversations(items);
    } catch (cause) {
      if (requestGeneration === generation.current && !controller.signal.aborted) {
        setListError(cause instanceof Error ? cause.message : 'ACA conversations are unavailable.');
      }
    } finally {
      if (requestGeneration === generation.current) {
        listInFlight.current = false;
        listAbort.current = null;
        setListBusy(false);
      }
    }
  };

  const loadPage = async (cursor?: string, replace = false) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    const requestGeneration = generation.current;
    try {
      const page = await getAcaConversationHistory(session, {
        organizationId: session.organizationId,
        agentId: session.agentId,
        conversationId,
        ...(cursor ? { beforeMessageId: cursor } : {}),
      });
      if (requestGeneration !== generation.current) return;
      if (replace) {
        scrollToNewest.current = true;
        setMessages(page.messages);
      } else {
        setMessages(current => {
          const currentIds = new Set(current.map(message => message.id));
          return [...page.messages.filter(message => !currentIds.has(message.id)), ...current];
        });
      }
      setHasMore(page.hasMore);
      setBeforeMessageId(page.nextBeforeMessageId);
    } catch (cause) {
      if (requestGeneration === generation.current) {
        setError(cause instanceof Error ? cause.message : 'ACA conversation history is unavailable.');
      }
    } finally {
      if (requestGeneration === generation.current) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  };

  const open = () => {
    generation.current += 1;
    inFlight.current = false;
    listInFlight.current = false;
    setView('conversations');
    setConversations([]);
    setListError('');
    setSelectionError('');
    setSelectionBusy(null);
    setMessages([]);
    setHasMore(false);
    setBeforeMessageId(null);
    setError('');
    setVisible(true);
    void loadConversations();
  };

  const showCurrentHistory = () => {
    setView('history');
    setMessages([]);
    setHasMore(false);
    setBeforeMessageId(null);
    setError('');
    void loadPage(undefined, true);
  };

  const selectConversation = async (summary: AcaChatConversationSummary) => {
    if (selectionBusy) return;
    const requestGeneration = generation.current;
    const controller = new AbortController();
    selectionAbort.current = controller;
    setSelectionBusy(summary.id);
    setSelectionError('');
    try {
      await onSelectConversation(summary, controller.signal);
      if (requestGeneration === generation.current) close();
    } catch (cause) {
      if (requestGeneration === generation.current) {
        setSelectionError(cause instanceof Error ? cause.message : 'Could not open this ACA conversation.');
      }
    } finally {
      if (selectionAbort.current === controller) selectionAbort.current = null;
      if (requestGeneration === generation.current) setSelectionBusy(null);
    }
  };

  const onContentSizeChange = () => {
    if (!scrollToNewest.current) return;
    list.current?.scrollToEnd({ animated: false });
    scrollToNewest.current = false;
  };

  const renderMessage = ({ item }: { item: AcaConversationHistoryMessage }) => (
    <View style={[styles.message, item.role === 'user' ? styles.userMessage : styles.assistantMessage]}>
      <View style={styles.messageMeta}>
        <Text style={styles.role}>{item.role === 'user' ? 'You' : agentLabel}</Text>
        <Text style={styles.time}>{new Date(item.createdAt).toLocaleString()}</Text>
      </View>
      <Text selectable style={styles.body}>{item.content}</Text>
      {item.truncated && <Text style={styles.truncated}>This message is shortened in the history view.</Text>}
    </View>
  );

  return (
    <>
      <View style={styles.launcher}>
        <View style={styles.launcherCopy}>
          <Text style={styles.launcherTitle}>ACA conversations</Text>
          <Text style={styles.launcherSubtitle}>{organizationLabel} · {agentLabel} · saved separately from Nexa device chat</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`View ACA conversation history for ${agentLabel}`}
          onPress={open} style={({ pressed }) => [styles.openButton, pressed && styles.pressed]}>
          <Text style={styles.openButtonText}>Chats & history</Text>
        </Pressable>
      </View>
      <Modal visible={visible} animationType="slide" onRequestClose={close}>
        <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
          <View style={styles.header}>
            <View style={styles.headerCopy}>
              <Text style={styles.title}>{view === 'conversations' ? 'Saved ACA conversations' : 'ACA conversation history'}</Text>
              <Text style={styles.subtitle}>{organizationLabel} · {agentLabel}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close ACA conversation history"
              onPress={close} style={styles.closeButton}>
              <Text style={styles.closeText}>Close</Text>
            </Pressable>
          </View>
          {view === 'conversations' ? <>
            <Text style={styles.notice}>Background tasks and owner reviews stay with their original chat when you switch conversations. List rows contain no message text.</Text>
            {listError ? <Text accessibilityRole="alert" style={styles.error}>{listError}</Text> : null}
            {selectionError ? <Text accessibilityRole="alert" style={styles.error}>{selectionError}</Text> : null}
            <FlatList
              data={conversations}
              keyExtractor={item => item.id}
              contentContainerStyle={styles.listContent}
              renderItem={({ item }) => {
                const current = item.id === conversationId;
                const statuses = conversationStatuses(item);
                const statusLabel = statuses.join('. ');
                const opening = selectionBusy === item.id;
                return <Pressable accessibilityRole="button"
                  accessibilityLabel={`${current ? 'View history for current' : 'Open'} conversation ${item.subject?.trim() || 'New conversation'}${statusLabel ? `. ${statusLabel}` : ''}`}
                  accessibilityState={{ selected: current, busy: opening }}
                  disabled={selectionBusy !== null || listBusy}
                  onPress={() => current ? showCurrentHistory() : void selectConversation(item)}
                  style={({ pressed }) => [styles.conversationCard, current && styles.currentConversationCard, pressed && styles.pressed]}>
                  <View style={styles.conversationHeading}>
                    <Text numberOfLines={2} style={styles.conversationTitle}>{item.subject?.trim() || 'New conversation'}</Text>
                    {current && <Text style={styles.currentBadge}>Current</Text>}
                  </View>
                  <Text style={styles.conversationTime}>{item.lastMessageAt
                    ? new Date(item.lastMessageAt).toLocaleString()
                    : `Created ${new Date(item.createdAt).toLocaleString()}`}</Text>
                  {statuses.map(status => <Text key={status} style={styles.conversationStatus}>{status}</Text>)}
                  <Text style={styles.conversationAction}>{opening ? 'Opening…' : current ? 'View transcript' : 'Open conversation'}</Text>
                </Pressable>;
              }}
              ListEmptyComponent={listBusy ? (
                <View style={styles.empty}><ActivityIndicator color="#A5B4FC"/><Text style={styles.emptyText}>Loading saved conversations…</Text></View>
              ) : listError ? undefined : (
                <View style={styles.empty}><Text style={styles.emptyText}>No saved ACA conversations were found.</Text></View>
              )}
            />
          </> : <>
            <Pressable accessibilityRole="button" accessibilityLabel="Back to saved ACA conversations"
              onPress={() => setView('conversations')} style={styles.backButton}>
              <Text style={styles.olderText}>←  Saved conversations</Text>
            </Pressable>
            <Text style={styles.notice}>Read-only server history. It stays separate from Nexa’s on-device messages and is not sent to Nexa’s local model.</Text>
            {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
            <FlatList
              ref={list}
              data={messages}
              keyExtractor={message => message.id}
              renderItem={renderMessage}
              contentContainerStyle={styles.listContent}
              maintainVisibleContentPosition={{ minIndexForVisible: 1 }}
              onContentSizeChange={onContentSizeChange}
              ListHeaderComponent={hasMore && beforeMessageId ? (
                <Pressable accessibilityRole="button" disabled={busy} onPress={() => void loadPage(beforeMessageId)}
                  style={({ pressed }) => [styles.olderButton, pressed && !busy && styles.pressed]}>
                  {busy ? <ActivityIndicator size="small" color="#A5B4FC" /> : null}
                  <Text style={styles.olderText}>{busy ? 'Loading earlier messages…' : 'Load earlier messages'}</Text>
                </Pressable>
              ) : undefined}
              ListEmptyComponent={busy ? (
                <View style={styles.empty}><ActivityIndicator color="#A5B4FC"/><Text style={styles.emptyText}>Loading ACA history…</Text></View>
              ) : error ? undefined : (
                <View style={styles.empty}><Text style={styles.emptyText}>This ACA conversation has no saved messages yet.</Text></View>
              )}
            />
          </>}
        </SafeAreaView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  launcher: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: '#303A50', borderRadius: 16, backgroundColor: '#141B29', padding: 13 },
  launcherCopy: { flex: 1, gap: 3 },
  launcherTitle: { color: '#E6EBF5', fontSize: 13, fontWeight: '700' },
  launcherSubtitle: { color: '#95A3BC', fontSize: 11, lineHeight: 15 },
  openButton: { borderRadius: 10, backgroundColor: '#283858', minHeight: 38, justifyContent: 'center', paddingHorizontal: 14 },
  openButtonText: { color: '#DCE6FF', fontSize: 12, fontWeight: '700' },
  conversationCard: { borderRadius: 14, borderWidth: 1, borderColor: '#2B354A', backgroundColor: '#141B29', padding: 13, gap: 6 },
  currentConversationCard: { borderColor: '#536597', backgroundColor: '#19233A' },
  conversationHeading: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  conversationTitle: { flex: 1, color: '#E6EBF5', fontSize: 13, fontWeight: '700', lineHeight: 18 },
  currentBadge: { color: '#BFD0FF', fontSize: 10, fontWeight: '700', borderRadius: 8, overflow: 'hidden', backgroundColor: '#2B3B60', paddingHorizontal: 8, paddingVertical: 3 },
  conversationTime: { color: '#8593AB', fontSize: 10 },
  conversationStatus: { color: '#FBD38D', fontSize: 11, lineHeight: 15 },
  conversationAction: { color: '#C4D2F2', fontSize: 11, fontWeight: '700', marginTop: 2 },
  backButton: { alignSelf: 'flex-start', minHeight: 38, justifyContent: 'center', paddingHorizontal: 18 },
  pressed: { opacity: 0.75 },
  screen: { flex: 1, backgroundColor: '#0B1020' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: '#273047' },
  headerCopy: { flex: 1, gap: 4 },
  title: { color: '#F2F5FB', fontSize: 18, fontWeight: '700' },
  subtitle: { color: '#9DAAC2', fontSize: 12 },
  closeButton: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 12 },
  closeText: { color: '#B9C8E8', fontSize: 13, fontWeight: '700' },
  notice: { color: '#9DAAC2', fontSize: 12, lineHeight: 18, paddingHorizontal: 18, paddingVertical: 12 },
  error: { color: '#FCA5A5', fontSize: 13, lineHeight: 18, paddingHorizontal: 18, paddingBottom: 10 },
  listContent: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 24, gap: 12, flexGrow: 1 },
  olderButton: { minHeight: 42, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, borderRadius: 12, borderWidth: 1, borderColor: '#35425F', backgroundColor: '#151D2F', marginBottom: 4 },
  olderText: { color: '#C4D2F2', fontSize: 12, fontWeight: '600' },
  message: { borderRadius: 16, borderWidth: 1, padding: 13, gap: 8, maxWidth: '96%' },
  userMessage: { alignSelf: 'flex-end', backgroundColor: '#1C2D4A', borderColor: '#34496D' },
  assistantMessage: { alignSelf: 'flex-start', backgroundColor: '#141B29', borderColor: '#2B354A' },
  messageMeta: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  role: { color: '#C9D8F6', fontSize: 11, fontWeight: '700', flexShrink: 1 },
  time: { color: '#8593AB', fontSize: 10 },
  body: { color: '#E4EAF5', fontSize: 14, lineHeight: 20 },
  truncated: { color: '#AAB5C9', fontSize: 11, lineHeight: 15 },
  empty: { flex: 1, minHeight: 180, alignItems: 'center', justifyContent: 'center', gap: 10 },
  emptyText: { color: '#9DAAC2', fontSize: 13, textAlign: 'center', lineHeight: 19 },
});

import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { acaErrorExplanation, type AcaChatToolActivity } from '../native/acaChat';
import { AgentElapsedClock } from './AgentElapsedClock';

type ToolActivityItem =
  | { kind: 'single'; key: string; activity: AcaChatToolActivity }
  | { kind: 'group'; key: string; activities: AcaChatToolActivity[] };

// OpenHands Canvas uses the same two-event threshold for compacting adjacent
// tool activity. Keep in-flight and failed actions as standalone rows so the
// current step and any issue stay visible while completed work is collapsed.
const MIN_GROUP_SIZE = 2;
const RECENT_ACTIVITY_COUNT = 5;

function durationLabel(value: number | undefined): string | null {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return null;
  if (value < 1_000) return '<1s';
  if (value < 60_000) {
    const seconds = value / 1_000;
    return `${seconds.toFixed(seconds < 10 ? 1 : 0).replace(/\.0$/, '')}s`;
  }
  const minutes = Math.floor(value / 60_000);
  const seconds = Math.floor(value / 1_000) % 60;
  return seconds ? `${minutes}m ${seconds}s` : `${minutes}m`;
}

function groupToolActivity(activities: readonly AcaChatToolActivity[]): ToolActivityItem[] {
  const items: ToolActivityItem[] = [];
  let successfulRun: AcaChatToolActivity[] = [];
  const flushSuccessfulRun = () => {
    if (successfulRun.length >= MIN_GROUP_SIZE) {
      // Activity IDs remain stable when ACA replaces a started event with its
      // completion, following OpenHands' stable group-key approach.
      items.push({ kind: 'group', key: `group:${successfulRun[0]!.id}`, activities: successfulRun });
    } else {
      for (const activity of successfulRun) items.push({ kind: 'single', key: `tool:${activity.id}`, activity });
    }
    successfulRun = [];
  };

  for (const activity of activities) {
    if (activity.state === 'completed' && activity.ok === true) {
      successfulRun.push(activity);
      continue;
    }
    flushSuccessfulRun();
    items.push({ kind: 'single', key: `tool:${activity.id}`, activity });
  }
  flushSuccessfulRun();
  return items;
}

// OpenCode's context-group label summarizes unique tool families and their
// count. Nexa applies that pattern only to ACA's safe display labels, never
// model arguments or tool results.
function completedGroupSummary(activities: readonly AcaChatToolActivity[]): string {
  const names = [...new Set(activities.map(activity => activity.label.trim()).filter(Boolean))];
  const shown = names.slice(0, 2).map(name => name.length > 36 ? `${name.slice(0, 35)}…` : name);
  const more = names.length > shown.length ? `, +${names.length - shown.length} more` : "";
  return `${activities.length} completed steps${shown.length ? ` · ${shown.join(", ")}${more}` : ""}`;
}

function ActivityRow({ activity }: { activity: AcaChatToolActivity }) {
  const duration = durationLabel(activity.durationMs);
  const status = activity.state === 'started'
    ? 'Working…'
    : activity.state === 'unknown'
      ? `Outcome unknown · ${acaErrorExplanation('tool_outcome_unknown')}`
      : activity.ok
        ? `Completed${duration ? ` · ${duration}` : ''}`
        : `Needs attention · ${acaErrorExplanation(activity.errorCode)}${duration ? ` · ${duration}` : ''}`;
  return (
    <View accessible accessibilityLabel={`${activity.label}. ${status}`} style={styles.row}>
      {activity.state === 'started'
        ? <ActivityIndicator size="small" color="#a5b4fc" />
        : <Text style={[styles.mark, activity.state === 'completed' && activity.ok ? styles.ok : styles.failed]}>
          {activity.state === 'completed' && activity.ok ? '✓' : '!'}</Text>}
      <View style={styles.textWrap}>
        <Text style={styles.label} numberOfLines={1}>{activity.label}</Text>
        <View style={styles.statusRow}>
          <Text style={styles.status}>{status}</Text>
          {activity.state === 'started' && activity.startedAtMs !== undefined &&
            <AgentElapsedClock startedAtMs={activity.startedAtMs} />}
        </View>
      </View>
    </View>
  );
}

function CompletedActivityGroup({ activities }: { activities: AcaChatToolActivity[] }) {
  const [expanded, setExpanded] = useState(false);
  const summary = completedGroupSummary(activities);
  return (
    <View style={styles.group}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${expanded ? 'Hide' : 'Show'} ${summary}`}
        accessibilityState={{ expanded }}
        onPress={() => setExpanded(value => !value)}
        style={styles.groupButton}
      >
        <Text style={[styles.mark, styles.ok]}>✓</Text>
        <Text style={styles.groupLabel} numberOfLines={1}>{summary}</Text>
        <Text style={styles.disclosure}>{expanded ? 'Hide' : 'Details'}</Text>
      </Pressable>
      {expanded && <View style={styles.groupDetails}>
        {activities.map(activity => <ActivityRow key={activity.id} activity={activity} />)}
      </View>}
    </View>
  );
}

export function ToolActivityTimeline({ activities }: { activities: readonly AcaChatToolActivity[] }) {
  const [showEarlier,setShowEarlier]=useState(false);
  const visible = showEarlier ? activities : activities.slice(-RECENT_ACTIVITY_COUNT);
  if (!activities.length) return null;
  return (
    <View style={styles.container} accessibilityLabel="Agent tool activity">
      {activities.length>RECENT_ACTIVITY_COUNT&&<Pressable accessibilityRole="button"
        accessibilityLabel={showEarlier?`Show latest ${RECENT_ACTIVITY_COUNT} tool steps`:`Show ${activities.length-RECENT_ACTIVITY_COUNT} earlier tool steps`}
        accessibilityState={{expanded:showEarlier}} style={styles.historyButton}
        onPress={()=>setShowEarlier(value=>!value)}>
        <Text style={styles.historyLabel}>{showEarlier?`Show latest ${RECENT_ACTIVITY_COUNT} steps`:`Show ${activities.length-RECENT_ACTIVITY_COUNT} earlier steps`}</Text>
      </Pressable>}
      {groupToolActivity(visible).map(item => item.kind === 'single'
        ? <ActivityRow key={item.key} activity={item.activity} />
        : <CompletedActivityGroup key={item.key} activities={item.activities} />)}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginTop: 11, gap: 7, borderLeftWidth: 1, borderLeftColor: '#39435B', paddingLeft: 10 },
  historyButton: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center', paddingHorizontal: 8 },
  historyLabel: { fontSize: 11, fontWeight: '600', color: '#A5B4FC' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 28 },
  mark: { width: 18, textAlign: 'center', fontSize: 14, fontWeight: '700' },
  ok: { color: '#86EFAC' },
  failed: { color: '#FCA5A5' },
  textWrap: { flex: 1 },
  statusRow: { flexDirection: 'row', alignItems: 'center' },
  label: { fontSize: 12, fontWeight: '600', color: '#D5DDF0' },
  status: { fontSize: 11, color: '#92A1BD', marginTop: 1 },
  group: { gap: 4 },
  groupButton: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 8 },
  groupLabel: { flex: 1, fontSize: 12, fontWeight: '600', color: '#D5DDF0' },
  disclosure: { fontSize: 11, color: '#A5B4FC' },
  groupDetails: { marginLeft: 8, gap: 6, borderLeftWidth: 1, borderLeftColor: '#39435B', paddingLeft: 9 },
});

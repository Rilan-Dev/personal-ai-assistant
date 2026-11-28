import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import type { AcaSession } from '../native/acaEmail';
import { decideAcaMcpToolApproval, getAcaMcpToolApprovals, type AcaMcpApprovalDecisionType, type AcaMcpToolApproval, type AcaMcpToolApprovalStatus } from '../native/acaChat';

type Props = {
  session: AcaSession;
  conversationId: string;
  refreshKey: string;
};

function statusLabel(status: AcaMcpToolApprovalStatus): string {
  return ({ pending: 'Waiting for your review', executing: 'Executing once', completed: 'Completed', rejected: 'Declined',
    expired: 'Expired', failed: 'Failed before dispatch', outcome_unknown: 'Outcome needs inspection' })[status];
}

function jsonText(value: unknown): string {
  try { return JSON.stringify(value, null, 2); }
  catch { return '[Unable to display this JSON value]'; }
}

export function AcaMcpApprovalReview({ session, conversationId, refreshKey }: Props) {
  const [approvals, setApprovals] = useState<AcaMcpToolApproval[]>([]);
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const items = await getAcaMcpToolApprovals(session, {
          organizationId: session.organizationId, agentId: session.agentId, conversationId, signal: controller.signal,
        });
        if (stopped) return;
        setApprovals(items);
        setError('');
        if (items.some(item => item.status === 'pending' || item.status === 'executing')) timer = setTimeout(() => void poll(), 4000);
      } catch {
        if (!stopped && !controller.signal.aborted) setError('ACA approval status is unavailable. Check the connected account and owner access.');
      }
    };
    void poll();
    return () => { stopped = true; controller.abort(); if (timer) clearTimeout(timer); };
  }, [session, conversationId, refreshKey, reloadKey]);

  const decide = async (approval: AcaMcpToolApproval, decision: AcaMcpApprovalDecisionType) => {
    if (decision === 'approve' && !confirmed[approval.id]) return;
    setBusyId(approval.id);
    setError('');
    try {
      await decideAcaMcpToolApproval(session, {
        organizationId: session.organizationId, agentId: session.agentId, conversationId,
        approvalId: approval.id, decision,
      });
      setConfirmed(current => ({ ...current, [approval.id]: false }));
      setReloadKey(value => value + 1);
    } catch {
      setError('ACA could not confirm that decision. Refresh the saved status before taking another action.');
      setConfirmed(current => ({ ...current, [approval.id]: false }));
      setReloadKey(value => value + 1);
    } finally { setBusyId(null); }
  };

  if (!approvals.length && !error) return null;
  return <View accessibilityLabel="ACA connected service approvals" style={styles.panel}>
    <Text style={styles.title}>Connected service actions</Text>
    <Text style={styles.subtitle}>Review exact MCP calls. ACA checks current owner permissions and dispatches an approved call once.</Text>
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {approvals.map(approval => <View key={approval.id} style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.toolName}>{approval.remoteToolName} · {approval.toolName}</Text>
        <Text accessibilityLabel={`Approval status: ${statusLabel(approval.status)}`} style={styles.status}>{statusLabel(approval.status)}</Text>
      </View>
      {approval.toolDescription ? <Text style={styles.note}>Connected service description (untrusted): {approval.toolDescription}</Text> : null}
      {approval.status === 'pending' && approval.input ? <>
        <Text accessibilityRole="alert" style={styles.warning}>This call can change state in the connected service. Check the exact resource, recipient and arguments below before approving it once.</Text>
        <Text style={styles.sectionLabel}>Exact arguments</Text>
        <Text selectable style={styles.json}>{jsonText(approval.input)}</Text>
        <Text style={styles.note}>Expires {new Date(approval.expiresAt).toLocaleString()}. This approval covers these arguments in this conversation only.</Text>
        <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: confirmed[approval.id] === true, disabled: busyId === approval.id }}
          accessibilityLabel="I reviewed the exact arguments and approve one execution"
          disabled={busyId === approval.id} onPress={() => setConfirmed(current => ({ ...current, [approval.id]: !current[approval.id] }))}
          style={styles.confirmRow}>
          <View style={[styles.checkbox, confirmed[approval.id] && styles.checkboxChecked]} />
          <Text style={styles.confirmText}>I reviewed these exact arguments and approve one execution.</Text>
        </Pressable>
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" accessibilityLabel="Approve this MCP action once"
            disabled={busyId === approval.id || !confirmed[approval.id]} onPress={() => void decide(approval, 'approve')}
            style={[styles.primary, (busyId === approval.id || !confirmed[approval.id]) && styles.disabled]}>
            {busyId === approval.id ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Approve once</Text>}
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Decline this MCP action" disabled={busyId === approval.id}
            onPress={() => void decide(approval, 'reject')} style={styles.secondary}><Text style={styles.secondaryText}>Decline</Text></Pressable>
        </View>
      </> : null}
      {approval.status === 'executing' ? <Text style={styles.note}>The one-use approval has been claimed. Do not submit another decision while dispatch is settling.</Text> : null}
      {approval.status === 'completed' && approval.result !== undefined ? <>
        <Text style={styles.sectionLabel}>Connected service result</Text>
        <Text selectable style={styles.json}>{jsonText(approval.result)}</Text>
      </> : null}
      {approval.status === 'outcome_unknown' ? <>
        <Text accessibilityRole="alert" style={styles.error}>The remote result is uncertain. Inspect the connected service and exact request below. This approval cannot be retried.</Text>
        {approval.input ? <><Text style={styles.sectionLabel}>Encrypted exact call retained for inspection</Text><Text selectable style={styles.json}>{jsonText(approval.input)}</Text></> : null}
        {approval.reconciliationStatus ? <Text accessibilityRole="alert" style={styles.note}>Owner reconciliation recorded: {approval.reconciliationStatus === 'confirmed_applied' ? 'the action was confirmed in the connected service' : 'no effect was found in the connected service'}{approval.reconciledAt ? ` · ${new Date(approval.reconciledAt).toLocaleString()}` : ''}. The original call remains closed.</Text> : <>
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: confirmed[approval.id] === true, disabled: busyId === approval.id }}
            accessibilityLabel="I inspected the connected service and am recording its observed outcome"
            disabled={busyId === approval.id} onPress={() => setConfirmed(current => ({ ...current, [approval.id]: !current[approval.id] }))}
            style={styles.confirmRow}>
            <View style={[styles.checkbox, confirmed[approval.id] && styles.checkboxChecked]} />
            <Text style={styles.confirmText}>I inspected the connected service. This records what I found and does not retry the call.</Text>
          </Pressable>
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" accessibilityLabel="Record that the MCP action occurred"
              disabled={busyId === approval.id || !confirmed[approval.id]} onPress={() => void decide(approval, 'reconcile_applied')}
              style={[styles.secondary, (busyId === approval.id || !confirmed[approval.id]) && styles.disabled]}>
              <Text style={styles.secondaryText}>Action occurred</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Record that no MCP effect was found"
              disabled={busyId === approval.id || !confirmed[approval.id]} onPress={() => void decide(approval, 'reconcile_not_applied')}
              style={[styles.secondary, (busyId === approval.id || !confirmed[approval.id]) && styles.disabled]}>
              <Text style={styles.secondaryText}>No effect found</Text>
            </Pressable>
          </View>
        </>}
      </> : null}
      {approval.status === 'failed' ? <Text style={styles.note}>Dispatch did not complete. Check the service and current permissions before making a new request.</Text> : null}
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  panel: { marginHorizontal: 12, marginVertical: 8, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: '#373b50', backgroundColor: '#181a24', gap: 10 },
  title: { color: '#f4f5fb', fontSize: 15, fontWeight: '700' },
  subtitle: { color: '#afb3c7', fontSize: 12, lineHeight: 18 },
  warning: { color: '#ffe0a3', fontSize: 11, lineHeight: 16, backgroundColor: '#342a1b', padding: 9, borderRadius: 7 },
  card: { padding: 12, borderRadius: 10, borderWidth: 1, borderColor: '#3b4055', backgroundColor: '#202331', gap: 9 },
  row: { gap: 6 }, toolName: { color: '#f3f4f8', fontSize: 13, fontWeight: '600' },
  status: { color: '#bec4da', fontSize: 11 }, sectionLabel: { color: '#e4e6f1', fontSize: 12, fontWeight: '600' },
  json: { color: '#e0e5f3', backgroundColor: '#12141c', padding: 10, borderRadius: 7, fontSize: 11, lineHeight: 16, fontFamily: 'monospace' },
  note: { color: '#b8bdd0', fontSize: 11, lineHeight: 16 }, error: { color: '#ffb9bc', fontSize: 12, lineHeight: 17 },
  confirmRow: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 4 },
  checkbox: { width: 19, height: 19, borderRadius: 4, borderWidth: 1, borderColor: '#9298ad' },
  checkboxChecked: { backgroundColor: '#a5b4fc', borderColor: '#a5b4fc' }, confirmText: { flex: 1, color: '#e7e9f2', fontSize: 12, lineHeight: 17 },
  actions: { flexDirection: 'row', gap: 8 }, primary: { minHeight: 38, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#555fdb' },
  primaryText: { color: '#fff', fontSize: 12, fontWeight: '700' }, secondary: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: '#60657b' },
  secondaryText: { color: '#e3e5ee', fontSize: 12, fontWeight: '600' }, disabled: { opacity: 0.45 },
});

import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert, Switch } from 'react-native';
import Slider from '@react-native-community/slider';
import { useFocusEffect } from '@react-navigation/native';
import { useAppColors, AppColors } from '../theme';
import MicMeter from '../components/MicMeter';
import { useSettings } from '../contexts/SettingsContext';
import { useSession } from '../contexts/SessionContext';
import { useMicMeter } from '../hooks/useMicMeter';
import {
  getCumulativeStats,
  resetCumulativeStats,
  deleteAllSessions,
  createBackup,
  replaceAllData,
  getSessionsBackup,
  restoreSessionsFromBackup,
} from '../utils/storage';
import { formatHuman } from '../utils/format';
import { File as FSFile, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import type { CumulativeStats } from '../types';

/**
 * Isolated component that owns the useAudioRecorder hook.
 * Mounting it allocates the native recorder; unmounting releases it.
 * This prevents it from competing with the session's recorder.
 */
function LocalMicMeter({ onUpdate }: { onUpdate: (level: number, active: boolean) => void }) {
  const { level, isActive, start, stop } = useMicMeter();

  useEffect(() => {
    start();
    return () => { stop(); };
  }, [start, stop]);

  useEffect(() => {
    onUpdate(level, isActive);
  }, [level, isActive, onUpdate]);

  return null;
}

function errorMessage(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

async function exportBackup() {
  try {
    const backup = JSON.stringify(await createBackup());
    const date = new Date().toISOString().slice(0, 10);
    const file = new FSFile(Paths.cache, `PracticeTimer-backup-${date}.json`);
    await file.write(backup);
    await Sharing.shareAsync(file.uri, {
      mimeType: 'application/json',
      dialogTitle: 'Save Backup',
      UTI: 'public.json',
    });
  } catch (e) {
    console.error('Export failed:', e);
    Alert.alert('Error', errorMessage(e, 'Failed to export backup.'));
  }
}

/** Let the user pick a backup file and, after confirmation, replace all data with its contents. */
async function importBackup(onRestored: () => Promise<void>) {
  try {
    const result = await DocumentPicker.getDocumentAsync({
      type: 'application/json',
      copyToCacheDirectory: true,
    });
    if (result.canceled) return;
    const asset = result.assets[0];
    if (!asset) return;
    const content = await new FSFile(asset.uri).text();
    let data: any;
    try {
      data = JSON.parse(content);
    } catch {
      Alert.alert('Error', 'The selected file is not valid JSON.');
      return;
    }
    if (data === null || typeof data !== 'object' || !Array.isArray(data.sessions)) {
      Alert.alert('Error', 'The file does not contain valid backup data.');
      return;
    }
    const count = data.sessions.length;
    const exportedAt = data.exportedAt ? new Date(data.exportedAt) : null;
    const exportedOn =
      exportedAt && !Number.isNaN(exportedAt.getTime()) ? ` (exported ${exportedAt.toLocaleDateString()})` : '';
    Alert.alert(
      'Restore from File',
      `This backup contains ${count} session(s)${exportedOn}. This will replace your current data.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Restore',
          style: 'destructive',
          onPress: async () => {
            try {
              await replaceAllData(
                data.sessions,
                Array.isArray(data.pieceNames) ? data.pieceNames : [],
                data.cumulativeStats ?? undefined,
                data.deletedPieceNames ?? [],
              );
            } catch (e) {
              console.error('Restore from file failed:', e);
              Alert.alert('Error', errorMessage(e, 'Failed to restore from file.'));
              return;
            }
            // The data is already replaced at this point, so a failed refresh is reported separately.
            let refreshFailed = false;
            try {
              await onRestored();
            } catch (e) {
              console.error('Failed to refresh statistics after restore:', e);
              refreshFailed = true;
            }
            Alert.alert(
              'Restored',
              `${count} session(s) restored from file.` +
                (refreshFailed ? ' The displayed statistics could not be refreshed; leave and reopen this tab to reload them.' : ''),
            );
          },
        },
      ],
    );
  } catch (e) {
    console.error('Import failed:', e);
    Alert.alert('Error', errorMessage(e, 'Failed to import backup.'));
  }
}

/** Restore the automatic sessions backup made before crash recovery. */
async function restoreSessionsBackup() {
  try {
    const backup = await getSessionsBackup();
    if (!backup) {
      Alert.alert('No Backup', 'No session backup is available.');
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(backup);
    } catch {
      Alert.alert('Error', 'Backup data is corrupted and cannot be restored.');
      return;
    }
    if (!Array.isArray(parsed)) {
      Alert.alert('Error', 'Backup data is not in the expected format.');
      return;
    }
    const count = parsed.length;
    Alert.alert(
      'Restore Sessions',
      `Restore ${count} session(s) from backup? This will replace your current session history.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Restore',
          onPress: async () => {
            try {
              await restoreSessionsFromBackup(backup);
              Alert.alert('Restored', `${count} session(s) restored from backup.`);
            } catch (e) {
              console.error('Restore from backup failed:', e);
              Alert.alert('Error', errorMessage(e, 'Failed to restore sessions.'));
            }
          },
        },
      ],
    );
  } catch (e) {
    console.error('Restore failed:', e);
    Alert.alert('Error', errorMessage(e, 'Failed to restore sessions.'));
  }
}

function confirmDeleteAllHistory() {
  Alert.alert(
    'Delete All History',
    'This will delete all session history. Cumulative statistics will not be affected.',
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete All',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteAllSessions();
            Alert.alert('Deleted', 'All session history has been deleted.');
          } catch (e) {
            console.error('Delete all failed:', e);
            Alert.alert('Error', errorMessage(e, 'Failed to delete session history.'));
          }
        },
      },
    ],
  );
}

function SettingSlider({
  value,
  min,
  max,
  step,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  const colors = useAppColors();
  return (
    <Slider
      style={styles.slider}
      minimumValue={min}
      maximumValue={max}
      step={step}
      value={value}
      onValueChange={onChange}
      minimumTrackTintColor={colors.primary}
      maximumTrackTintColor={colors.border}
      thumbTintColor={colors.primary}
    />
  );
}

function ActionButton({ label, color, onPress }: { label: string; color: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={[styles.actionButton, { borderColor: color }]} onPress={onPress}>
      <Text style={{ color, fontWeight: '600' }}>{label}</Text>
    </TouchableOpacity>
  );
}

export default function SettingsScreen() {
  const colors = useAppColors();
  const { settings, updateSettings } = useSettings();
  const { status: sessionStatus, micLevel: sessionMicLevel } = useSession();
  const sessionActive = sessionStatus !== 'idle';
  const [localLevel, setLocalLevel] = useState(0);
  const [localActive, setLocalActive] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [stats, setStats] = useState<CumulativeStats | null>(null);

  // Track focus so we only mount the local recorder when this tab is visible
  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      return () => { setIsFocused(false); };
    }, []),
  );

  const handleMicUpdate = useCallback((level: number, active: boolean) => {
    setLocalLevel(level);
    setLocalActive(active);
  }, []);

  // When a session is active, show its mic level; otherwise use the local meter
  const displayLevel = sessionActive ? sessionMicLevel : localLevel;
  const displayActive = sessionActive || localActive;

  // Reload cumulative stats every time the tab is focused
  useFocusEffect(
    useCallback(() => {
      getCumulativeStats().then(setStats);
    }, []),
  );

  const handleResetStats = () => {
    Alert.alert(
      'Reset Statistics',
      'This will permanently reset all cumulative statistics. Session history will not be affected.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: async () => {
            await resetCumulativeStats();
            setStats(await getCumulativeStats());
          },
        },
      ],
    );
  };

  // Compute period totals from daily breakdown
  const periodTotals = (() => {
    if (!stats) return null;
    const today = new Date();
    const todayKey = today.toISOString().slice(0, 10);

    // Start of current ISO week (Monday)
    const dayOfWeek = today.getDay(); // 0=Sun
    const mondayOffset = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    const monday = new Date(today);
    monday.setDate(today.getDate() - mondayOffset);
    const weekStartKey = monday.toISOString().slice(0, 10);

    // Start of current month
    const monthStartKey = todayKey.slice(0, 7) + '-01';

    let weekPlay = 0, weekTotal = 0;
    let monthPlay = 0, monthTotal = 0;

    for (const [day, dt] of Object.entries(stats.dailyTotals)) {
      if (day >= weekStartKey && day <= todayKey) {
        weekPlay += dt.playTime;
        weekTotal += dt.totalDuration;
      }
      if (day >= monthStartKey && day <= todayKey) {
        monthPlay += dt.playTime;
        monthTotal += dt.totalDuration;
      }
    }

    return { weekPlay, weekTotal, monthPlay, monthTotal };
  })();

  const thresholdNorm = settings.sensitivityThreshold; // 0–1

  return (
    <ScrollView
      style={[styles.scroll, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.content}
    >
      {/* Mount the local recorder ONLY when focused and no session is active.
          Unmounting fully releases the native AudioRecorder resource. */}
      {isFocused && !sessionActive && (
        <LocalMicMeter onUpdate={handleMicUpdate} />
      )}

      {/* ── Sensitivity ─────────────────────────────── */}
      <Text style={[styles.sectionTitle, { color: colors.text }]}>Sensitivity</Text>

      {/* Live mic level bar */}
      <MicMeter level={displayLevel} threshold={thresholdNorm} style={styles.meter} />

      <Text style={[styles.label, { color: colors.textSecondary }]}>
        {displayActive
          ? displayLevel >= thresholdNorm
            ? 'Sound detected — PLAYING'
            : 'Below threshold — silence'
          : 'Microphone not active'}
      </Text>

      <Text style={[styles.label, { color: colors.text }]}>
        Threshold: {Math.round(thresholdNorm * 100)}%
      </Text>
      <SettingSlider
        min={0.05}
        max={0.95}
        step={0.01}
        value={thresholdNorm}
        onChange={(v) => updateSettings({ sensitivityThreshold: v })}
      />

      {/* ── Min Rest Duration ───────────────────────── */}
      <Text style={[styles.sectionTitle, { color: colors.text, marginTop: 32 }]}>
        Minimum Rest Duration
      </Text>
      <Text style={[styles.label, { color: colors.text }]}>
        {settings.minRestDuration} second{settings.minRestDuration !== 1 ? 's' : ''}
      </Text>
      <SettingSlider
        min={1}
        max={30}
        step={1}
        value={settings.minRestDuration}
        onChange={(v) => updateSettings({ minRestDuration: v })}
      />
      <Text style={[styles.hint, { color: colors.textSecondary }]}>
        Silence shorter than this is counted as continuous playing.
      </Text>

      {/* ── Min Play Duration ──────────────────────── */}
      <Text style={[styles.sectionTitle, { color: colors.text, marginTop: 32 }]}>
        Minimum Play Duration
      </Text>
      <Text style={[styles.label, { color: colors.text }]}>
        {settings.minPlayDuration} second{settings.minPlayDuration !== 1 ? 's' : ''}
      </Text>
      <SettingSlider
        min={1}
        max={30}
        step={1}
        value={settings.minPlayDuration}
        onChange={(v) => updateSettings({ minPlayDuration: v })}
      />
      <Text style={[styles.hint, { color: colors.textSecondary }]}>
        Sound shorter than this is ignored. Filters coughs and page turns.
      </Text>

      {/* ── Music Detection ──────────────────────── */}
      <Text style={[styles.sectionTitle, { color: colors.text, marginTop: 32 }]}>
        Music Detection
      </Text>

      <View style={styles.toggleRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.label, { color: colors.text }]}>
            Filter non-music sounds
          </Text>
          <Text style={[styles.hint, { color: colors.textSecondary, marginTop: 2 }]}>
            Distinguishes sustained instrument tones from speech and noise.
          </Text>
        </View>
        <Switch
          value={settings.musicDetectionEnabled}
          onValueChange={(v) => updateSettings({ musicDetectionEnabled: v })}
          trackColor={{ false: colors.border, true: colors.primary }}
          thumbColor={settings.musicDetectionEnabled ? colors.primary : colors.textSecondary}
        />
      </View>

      {settings.musicDetectionEnabled && (
        <>
          <Text style={[styles.label, { color: colors.text, marginTop: 16 }]}>
            Strictness: {Math.round(settings.musicDetectionStrictness * 100)}%
          </Text>
          <SettingSlider
            min={0}
            max={1}
            step={0.05}
            value={settings.musicDetectionStrictness}
            onChange={(v) => updateSettings({ musicDetectionStrictness: v })}
          />
          <Text style={[styles.hint, { color: colors.textSecondary }]}>
            Low = permissive (more sounds count as music). High = strict (only clear sustained tones).
          </Text>
        </>
      )}

      {/* ── Cumulative Statistics ──────────────────── */}
      <Text style={[styles.sectionTitle, { color: colors.text, marginTop: 32 }]}>
        Cumulative Statistics
      </Text>

      {stats && periodTotals ? (
        <View style={[styles.statsCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <StatRow label="Sessions" value={String(stats.sessionCount)} colors={colors} />
          <StatRow label="All-time total" value={formatHuman(stats.allTimeTotalDuration)} colors={colors} />
          <StatRow label="All-time play" value={formatHuman(stats.allTimePlayTime)} colors={colors} />
          <StatRow label="All-time rest" value={formatHuman(stats.allTimeRestTime)} colors={colors} />
          <StatRow
            label="Avg session"
            value={stats.sessionCount > 0 ? formatHuman(stats.allTimeTotalDuration / stats.sessionCount) : '—'}
            colors={colors}
          />
          <View style={[styles.statsDivider, { backgroundColor: colors.border }]} />
          <StatRow label="This week play" value={formatHuman(periodTotals.weekPlay)} colors={colors} />
          <StatRow label="This week total" value={formatHuman(periodTotals.weekTotal)} colors={colors} />
          <StatRow label="This month play" value={formatHuman(periodTotals.monthPlay)} colors={colors} />
          <StatRow label="This month total" value={formatHuman(periodTotals.monthTotal)} colors={colors} />
        </View>
      ) : (
        <Text style={{ color: colors.textSecondary }}>Loading…</Text>
      )}

      <ActionButton label="Reset Statistics" color={colors.danger} onPress={handleResetStats} />

      {/* ── Data Recovery ─────────────────────────── */}
      <Text style={[styles.sectionTitle, { color: colors.text, marginTop: 32 }]}>
        Data Recovery
      </Text>
      <ActionButton label="Export Backup to File" color={colors.primary} onPress={exportBackup} />
      <ActionButton
        label="Restore from File"
        color={colors.primary}
        onPress={() => importBackup(async () => setStats(await getCumulativeStats()))}
      />
      <ActionButton label="Restore Sessions from Backup" color={colors.primary} onPress={restoreSessionsBackup} />

      {/* ── Delete All History ────────────────────── */}
      <Text style={[styles.sectionTitle, { color: colors.text, marginTop: 32 }]}>
        History
      </Text>
      <ActionButton label="Delete All History" color={colors.danger} onPress={confirmDeleteAllHistory} />
    </ScrollView>
  );
}

function StatRow({ label, value, colors }: { label: string; value: string; colors: AppColors }) {
  return (
    <View style={styles.statRow}>
      <Text style={[styles.statLabel, { color: colors.textSecondary }]}>{label}</Text>
      <Text style={[styles.statValue, { color: colors.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { padding: 24, paddingBottom: 48 },
  sectionTitle: { fontSize: 18, fontWeight: '700', marginBottom: 12 },
  label: { fontSize: 14, marginBottom: 4 },
  hint: { fontSize: 12, marginTop: 4 },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  slider: { width: '100%', height: 40, marginVertical: 8 },
  meter: { width: '100%', height: 32, borderRadius: 6, marginBottom: 8 },
  statsCard: {
    borderRadius: 8,
    borderWidth: 1,
    padding: 12,
    marginBottom: 12,
  },
  statRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  statLabel: { fontSize: 14 },
  statValue: { fontSize: 14, fontWeight: '600' },
  statsDivider: { height: 1, marginVertical: 6 },
  actionButton: {
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
    marginTop: 4,
    marginBottom: 24,
  },
});

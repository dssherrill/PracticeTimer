import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { useAppColors } from '../theme';
import TransportControls from '../components/TransportControls';
import MicMeter from '../components/MicMeter';
import PieceNameModal from '../components/PieceNameModal';
import { useSession } from '../contexts/SessionContext';
import { useSettings } from '../contexts/SettingsContext';
import { useStatusDisplay } from '../hooks/useStatusDisplay';
import { formatHMS } from '../utils/format';
import type { Section } from '../types';

/** The section whose piece name is being edited: a live section, or one of the just-finished session. */
interface PieceEdit {
  live: boolean;
  index: number;
  initialValue: string;
}

export default function LiveSessionDetailScreen() {
  const colors = useAppColors();
  const { settings } = useSettings();
  const thresholdNorm = settings.sensitivityThreshold;
  const {
    status,
    elapsed,
    playTime,
    restTime,
    micLevel,
    sections,
    start,
    stop,
    nextPair,
    pendingSession,
    saveSession,
    updateSectionPieceName,
    updateLiveSectionPieceName,
  } = useSession();

  const isRunning = status !== 'idle' && !pendingSession;
  const isEditable = isRunning || !!pendingSession;
  const { label: statusLabel, color: statusColor } = useStatusDisplay(status);

  const [pieceEdit, setPieceEdit] = useState<PieceEdit | null>(null);

  const displayedSections = pendingSession ? pendingSession.sections : sections;
  // Reverse so the current/latest section is at the top
  const reversedSections = useMemo(() => [...displayedSections].reverse(), [displayedSections]);
  const totalSections = reversedSections.length;

  const openPieceNameModal = (sectionIndex: number) => {
    setPieceEdit({
      live: !pendingSession,
      index: sectionIndex,
      initialValue: displayedSections[sectionIndex]?.pieceName || '',
    });
  };

  const handleSavePieceName = (name: string) => {
    if (!pieceEdit) return;
    if (pieceEdit.live) {
      updateLiveSectionPieceName(pieceEdit.index, name);
    } else {
      updateSectionPieceName(pieceEdit.index, name);
    }
    setPieceEdit(null);
  };

  const handleStartStop = async () => {
    if (isRunning) {
      Alert.alert('Stop Session', 'Are you sure you want to stop?', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Stop', style: 'destructive', onPress: () => stop() },
      ]);
    } else if (!pendingSession) {
      const started = await start();
      // Prompt for the name of the first section
      if (started) setPieceEdit({ live: true, index: 0, initialValue: '' });
    }
  };

  const handleNext = () => {
    nextPair();
    // Prompt for the name of the new section (its index is the old section count)
    setPieceEdit({ live: true, index: sections.length, initialValue: '' });
  };

  const renderSection = ({ item, index }: { item: Section; index: number }) => {
    const originalIndex = totalSections - index - 1;
    return (
    <TouchableOpacity
      style={[
        styles.pairRow,
        { backgroundColor: colors.card, borderColor: colors.border },
      ]}
      onPress={() => isEditable && openPieceNameModal(originalIndex)}
      activeOpacity={isEditable ? 0.7 : 1}
    >
      <View style={styles.pairHeader}>
        <Text style={[styles.pairNum, { color: colors.text }]}>Section {totalSections - index}</Text>
        <Text
          style={[styles.pairName, { color: colors.textSecondary }]}
          numberOfLines={1}
        >
          {item.pieceName || (isRunning ? 'tap to name…' : '')}
        </Text>
      </View>
      <View style={styles.pairStats}>
        <Text style={[styles.pairStatText, { color: colors.playing }]}>
          Play: {formatHMS(item.playDuration)}
        </Text>
        <Text style={[styles.pairStatText, { color: colors.resting }]}>
          Rest: {formatHMS(item.restDuration)}
        </Text>
        <Text style={[styles.pairStatText, { color: colors.text }]}>
          Total: {formatHMS(item.playDuration + item.restDuration)}
        </Text>
      </View>
    </TouchableOpacity>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={[styles.status, { color: statusColor }]}>{statusLabel}</Text>
        <Text style={[styles.timer, { color: colors.text }]}>{formatHMS(elapsed)}</Text>

        {isRunning && <MicMeter level={micLevel} threshold={thresholdNorm} style={styles.meter} />}

        <View style={styles.statsRow}>
          <Text style={[styles.statText, { color: colors.playing }]}>
            Play: {formatHMS(playTime)}
          </Text>
          <Text style={[styles.statText, { color: colors.resting }]}>
            Rest: {formatHMS(restTime)}
          </Text>
        </View>
      </View>

      {/* Sections list */}
      <FlatList
        data={reversedSections}
        keyExtractor={(_, i) => i.toString()}
        renderItem={renderSection}
        contentContainerStyle={styles.listContent}
        style={styles.list}
        ListEmptyComponent={
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
            {isRunning ? 'Sections will appear here…' : 'Start a session to see sections.'}
          </Text>
        }
      />

      {/* Buttons */}
      <View style={styles.buttonsRow}>
        {pendingSession ? (
          <TouchableOpacity
            style={[styles.completeBtn, { backgroundColor: colors.playing }]}
            onPress={() => saveSession(pendingSession.notes)}
            accessibilityRole="button"
            accessibilityLabel="Complete session"
          >
            <Text style={styles.completeBtnText}>COMPLETE SESSION</Text>
          </TouchableOpacity>
        ) : (
          <TransportControls
            isRunning={isRunning}
            onStartStop={handleStartStop}
            onNext={handleNext}
            buttonSize={64}
            gap={40}
          />
        )}
      </View>

      <PieceNameModal
        visible={pieceEdit !== null}
        initialValue={pieceEdit?.initialValue ?? ''}
        onSave={handleSavePieceName}
        onCancel={() => setPieceEdit(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { alignItems: 'center', paddingTop: 12, paddingBottom: 8, paddingHorizontal: 24 },
  status: { fontSize: 14, fontWeight: '600', letterSpacing: 2, marginBottom: 4 },
  timer: { fontSize: 36, fontWeight: '200', fontVariant: ['tabular-nums'], marginBottom: 8 },
  meter: { width: '70%', height: 8, borderRadius: 4, marginBottom: 8 },
  statsRow: { flexDirection: 'row', gap: 20, marginBottom: 4 },
  statText: { fontSize: 14, fontWeight: '500', fontVariant: ['tabular-nums'] },
  list: { flex: 1 },
  listContent: { paddingHorizontal: 16, paddingBottom: 16 },
  emptyText: { textAlign: 'center', marginTop: 32, fontSize: 14 },
  pairRow: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    marginVertical: 4,
  },
  pairHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  pairNum: { fontSize: 14, fontWeight: '700' },
  pairName: { fontSize: 13, flex: 1, textAlign: 'right', marginLeft: 8 },
  pairStats: { flexDirection: 'row', justifyContent: 'space-between' },
  pairStatText: { fontSize: 13, fontWeight: '500', fontVariant: ['tabular-nums'] },
  buttonsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    paddingVertical: 16,
    paddingHorizontal: 24,
  },
  completeBtn: { paddingHorizontal: 28, paddingVertical: 14, borderRadius: 8 },
  completeBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});

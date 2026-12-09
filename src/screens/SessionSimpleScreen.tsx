import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Alert,
} from 'react-native';
import { useAppColors } from '../theme';
import TransportControls from '../components/TransportControls';
import MicMeter from '../components/MicMeter';
import PieceNameModal from '../components/PieceNameModal';
import { useSession } from '../contexts/SessionContext';
import { useSettings } from '../contexts/SettingsContext';
import { useStatusDisplay } from '../hooks/useStatusDisplay';
import { formatHMS, playPercent } from '../utils/format';

/** The piece name being edited: the live section, or a section of the just-finished session. */
interface PieceEdit {
  live: boolean;
  index: number;
  initialValue: string;
}

export default function SessionSimpleScreen() {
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
    currentPieceName,
    updateCurrentPieceName,
  } = useSession();

  const [notes, setNotes] = useState('');
  const [pieceEdit, setPieceEdit] = useState<PieceEdit | null>(null);
  const [isBootstrappingSession, setIsBootstrappingSession] = useState(true);
  const autoStartAttemptedRef = useRef(false);

  const isRunning = status !== 'idle' && !pendingSession;
  const { label: statusLabel, color: statusColor } = useStatusDisplay(status);

  const pendingSections = useMemo(
    () => pendingSession?.sections ?? [],
    [pendingSession],
  );

  useEffect(() => {
    if (pendingSession) {
      setNotes(pendingSession.notes || '');
    }
  }, [pendingSession]);

  useEffect(() => {
    let cancelled = false;

    const autoStart = async () => {
      if (!autoStartAttemptedRef.current && status === 'idle' && !pendingSession) {
        autoStartAttemptedRef.current = true;
        await start();
      }
      if (!cancelled) {
        setIsBootstrappingSession(false);
      }
    };

    autoStart();

    return () => {
      cancelled = true;
    };
  }, [status, pendingSession, start]);

  /** Prompt for the name of the section that has just begun. */
  const promptNewSectionName = () => setPieceEdit({ live: true, index: 0, initialValue: '' });

  const handleStartStop = async () => {
    if (isRunning) {
      Alert.alert('Stop Session', 'Are you sure you want to stop?', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Stop', style: 'destructive', onPress: () => stop() },
      ]);
    } else if (!pendingSession) {
      const started = await start();
      if (started) promptNewSectionName();
    }
  };

  const handleCloseSummary = () => {
    saveSession(notes);
  };

  const handleOpenPendingPairEdit = (pairIdx: number) => {
    setPieceEdit({ live: false, index: pairIdx, initialValue: pendingSections[pairIdx]?.pieceName || '' });
  };

  const handleOpenLivePairEdit = () => {
    setPieceEdit({ live: true, index: 0, initialValue: currentPieceName });
  };

  const handleSavePieceName = (name: string) => {
    if (!pieceEdit) return;
    if (pieceEdit.live) {
      updateCurrentPieceName(name);
    } else {
      updateSectionPieceName(pieceEdit.index, name);
    }
    setPieceEdit(null);
  };

  const pendingTotal = pendingSession?.totalDuration ?? 0;
  const pendingPlay = pendingSession?.playTime ?? 0;
  const pendingRest = pendingSession?.restTime ?? 0;
  const currentLiveSection = sections[sections.length - 1];
  const liveSectionNumber = Math.max(1, sections.length);
  const livePlayDuration = currentLiveSection?.playDuration ?? 0;
  const liveRestDuration = currentLiveSection?.restDuration ?? 0;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Status */}
      <Text style={[styles.status, { color: statusColor }]}>{statusLabel}</Text>

      {/* Timer */}
      <Text style={[styles.timer, { color: colors.text }]}>{formatHMS(elapsed)}</Text>

      {/* Mic level bar */}
      {isRunning && <MicMeter level={micLevel} threshold={thresholdNorm} style={styles.meter} />}

      {/* Play / Rest summary */}
      {isRunning && (
        <View style={styles.statsRow}>
          <Text style={[styles.statText, { color: colors.playing }]}>
            Play: {formatHMS(playTime)}
          </Text>
          <Text style={[styles.statText, { color: colors.resting }]}>
            Rest: {formatHMS(restTime)}
          </Text>
        </View>
      )}

      {/* Current section info */}
      {isRunning && (
        <TouchableOpacity onPress={handleOpenLivePairEdit} style={styles.pairLabelTouchable}>
          <Text style={[styles.pairLabel, { color: colors.textSecondary }]}>
            Section {liveSectionNumber}
            {currentPieceName ? ` — ${currentPieceName}` : ''}
            {'\n'}Play: {formatHMS(livePlayDuration)}
            {' / '}Rest: {formatHMS(liveRestDuration)}
          </Text>
          <Text style={[styles.pairEditHint, { color: colors.primary }]}>
            {currentPieceName ? 'edit piece name' : 'tap to name piece…'}
          </Text>
        </TouchableOpacity>
      )}

      {/* Transport controls: Stop / Next (or Start when idle) */}
      {(!isBootstrappingSession || isRunning || !!pendingSession) && (
        <TransportControls
          isRunning={isRunning}
          startDisabled={!!pendingSession}
          onStartStop={handleStartStop}
          onNext={() => { nextPair(); promptNewSectionName(); }}
        />
      )}

      {/* ── Session Summary Modal ──────────────────── */}
      <Modal visible={!!pendingSession} animationType="slide" transparent>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <View style={[styles.modalContent, { backgroundColor: colors.surface }]}>
            <ScrollView style={{ flexShrink: 1 }}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Session Summary</Text>

              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Play time</Text>
                <Text style={[styles.summaryValue, { color: colors.playing }]}>
                  {formatHMS(pendingPlay)}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Rest time</Text>
                <Text style={[styles.summaryValue, { color: colors.resting }]}>
                  {formatHMS(pendingRest)}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Total time</Text>
                <Text style={[styles.summaryValue, { color: colors.text }]}>
                  {formatHMS(pendingTotal)}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Play %</Text>
                <Text style={[styles.summaryValue, { color: colors.text }]}>
                  {playPercent(pendingPlay, pendingRest)}%
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Sections</Text>
                <Text style={[styles.summaryValue, { color: colors.text }]}>
                  {pendingSections.length}
                </Text>
              </View>

              {pendingSections.length > 0 && (
                <View style={{ marginTop: 12 }}>
                  <Text style={[styles.summaryLabel, { color: colors.textSecondary, marginBottom: 6 }]}>
                    Tap sections to name pieces:
                  </Text>
                  {pendingSections.map((sec, idx) => (
                    <TouchableOpacity
                      key={idx}
                      style={[styles.pieceRow, { borderColor: colors.border }]}
                      onPress={() => handleOpenPendingPairEdit(idx)}
                    >
                      <Text style={[styles.pieceRowTime, { color: colors.playing }]}>
                        {formatHMS(sec.playDuration)}
                      </Text>
                      <Text style={[styles.pieceRowTime, { color: colors.resting }]}>
                        {formatHMS(sec.restDuration)}
                      </Text>
                      <Text
                        style={[
                          styles.pieceRowName,
                          { color: sec.pieceName ? colors.text : colors.textSecondary },
                        ]}
                        numberOfLines={1}
                      >
                        {sec.pieceName || 'tap to name…'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              <TextInput
                style={[
                  styles.notesInput,
                  { color: colors.text, borderColor: colors.border, backgroundColor: colors.background },
                ]}
                placeholder="Notes (optional)"
                placeholderTextColor={colors.textSecondary}
                value={notes}
                onChangeText={setNotes}
                multiline
              />

            </ScrollView>
            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: colors.textSecondary }]}
                onPress={handleCloseSummary}
              >
                <Text style={styles.modalBtnText}>CLOSE</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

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
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  status: { fontSize: 18, fontWeight: '600', letterSpacing: 2, marginBottom: 8 },
  timer: { fontSize: 56, fontWeight: '200', fontVariant: ['tabular-nums'], marginBottom: 16 },
  meter: { width: '80%', height: 12, borderRadius: 6, marginBottom: 16 },
  statsRow: { flexDirection: 'row', gap: 24, marginBottom: 12 },
  statText: { fontSize: 16, fontWeight: '500', fontVariant: ['tabular-nums'] },
  pairLabel: { fontSize: 16, fontVariant: ['tabular-nums'], textAlign: 'center' },
  pairLabelTouchable: { alignItems: 'center', marginBottom: 32 },
  pairEditHint: { fontSize: 14, marginTop: 4 },
  modalOverlay: { flex: 1, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)' },
  modalContent: { margin: 24, borderRadius: 16, padding: 24, maxHeight: '80%' },
  modalTitle: { fontSize: 22, fontWeight: '700', marginBottom: 20, textAlign: 'center' },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  summaryLabel: { fontSize: 16 },
  summaryValue: { fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'] },
  notesInput: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    marginTop: 16,
    minHeight: 60,
    fontSize: 16,
    textAlignVertical: 'top',
  },
  modalButtons: { flexDirection: 'row', gap: 12, marginTop: 20, justifyContent: 'center' },
  modalBtn: { paddingHorizontal: 28, paddingVertical: 14, borderRadius: 8 },
  modalBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  pieceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderRadius: 6,
    marginBottom: 4,
    gap: 10,
  },
  pieceRowTime: { fontSize: 15, fontVariant: ['tabular-nums'] },
  pieceRowName: { fontSize: 15, flex: 1 },
});

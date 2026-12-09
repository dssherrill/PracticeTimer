import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
} from 'react-native';
import { useRoute } from '@react-navigation/native';
import { useAppColors } from '../../theme';
import PieceNameModal from '../../components/PieceNameModal';
import { SessionRecord, Section } from '../../types';
import { getSessions, updateSession } from '../../utils/storage';
import { formatHMS, playPercent } from '../../utils/format';

export default function SessionDetailScreen() {
  const colors = useAppColors();
  const route = useRoute<any>();
  const { sessionId } = route.params;

  const [session, setSession] = useState<SessionRecord | null>(null);
  const [editingSectionIndex, setEditingSectionIndex] = useState<number | null>(null);

  useEffect(() => {
    getSessions().then((all) => {
      const found = all.find((s) => s.id === sessionId);
      if (found) setSession(found);
    });
  }, [sessionId]);

  const handleSavePieceName = async (name: string) => {
    if (editingSectionIndex === null || !session) return;
    if (editingSectionIndex < 0 || editingSectionIndex >= session.sections.length) return;

    const newSections = [...session.sections];
    newSections[editingSectionIndex] = { ...newSections[editingSectionIndex], pieceName: name || undefined };

    const updated = { ...session, sections: newSections };
    // Throws on failure; PieceNameModal then reports it and keeps the editor open for a retry.
    await updateSession(updated);
    setSession(updated);
    setEditingSectionIndex(null);
  };

  if (!session) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Loading…</Text>
      </View>
    );
  }

  const ratio = playPercent(session.playTime, session.restTime);

  const renderSection = ({ item, index }: { item: Section; index: number }) => (
    <TouchableOpacity
      style={[styles.pairCard, { backgroundColor: colors.card, borderColor: colors.border }]}
      onPress={() => setEditingSectionIndex(index)}
      activeOpacity={0.7}
    >
      <View style={styles.pairHeader}>
        <Text style={[styles.pairLabel, { color: colors.textSecondary }]}>
          Section {index + 1}
        </Text>
        <Text
          style={[
            styles.pairPiece,
            { color: item.pieceName ? colors.text : colors.textSecondary },
          ]}
          numberOfLines={1}
        >
          {item.pieceName || 'tap to name…'}
        </Text>
      </View>
      <View style={styles.pairTimes}>
        <View style={styles.pairTimeStat}>
          <Text style={[styles.pairTimeLabel, { color: colors.textSecondary }]}>Play</Text>
          <Text style={[styles.pairTimeValue, { color: colors.playing }]}>
            {formatHMS(item.playDuration)}
          </Text>
        </View>
        <View style={styles.pairTimeStat}>
          <Text style={[styles.pairTimeLabel, { color: colors.textSecondary }]}>Rest</Text>
          <Text style={[styles.pairTimeValue, { color: colors.resting }]}>
            {formatHMS(item.restDuration)}
          </Text>
        </View>
        <View style={styles.pairTimeStat}>
          <Text style={[styles.pairTimeLabel, { color: colors.textSecondary }]}>Total</Text>
          <Text style={[styles.pairTimeValue, { color: colors.text }]}>
            {formatHMS(item.playDuration + item.restDuration)}
          </Text>
        </View>
      </View>
    </TouchableOpacity>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Summary header */}
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <View style={styles.statsRow}>
          <View style={styles.stat}>
            <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Play</Text>
            <Text style={[styles.statValue, { color: colors.playing }]}>{formatHMS(session.playTime)}</Text>
          </View>
          <View style={styles.stat}>
            <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Rest</Text>
            <Text style={[styles.statValue, { color: colors.resting }]}>{formatHMS(session.restTime)}</Text>
          </View>
          <View style={styles.stat}>
            <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Total</Text>
            <Text style={[styles.statValue, { color: colors.text }]}>{formatHMS(session.totalDuration)}</Text>
          </View>
          <View style={styles.stat}>
            <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Play%</Text>
            <Text style={[styles.statValue, { color: colors.text }]}>{ratio}%</Text>
          </View>
        </View>
        {session.notes ? (
          <Text style={[styles.notes, { color: colors.textSecondary }]}>{session.notes}</Text>
        ) : null}
      </View>

      <FlatList
        data={session.sections}
        keyExtractor={(_, i) => i.toString()}
        renderItem={renderSection}
        contentContainerStyle={styles.listContent}
      />

      <PieceNameModal
        visible={editingSectionIndex !== null}
        initialValue={
          editingSectionIndex !== null ? session.sections[editingSectionIndex]?.pieceName || '' : ''
        }
        onSave={handleSavePieceName}
        onCancel={() => setEditingSectionIndex(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { padding: 16, borderBottomWidth: 1 },
  statsRow: { flexDirection: 'row', justifyContent: 'space-around' },
  stat: { alignItems: 'center' },
  statLabel: { fontSize: 12, marginBottom: 2 },
  statValue: { fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'] },
  notes: { fontSize: 13, fontStyle: 'italic', marginTop: 8, textAlign: 'center' },
  listContent: { padding: 16, paddingBottom: 32 },
  emptyText: { textAlign: 'center', marginTop: 48, fontSize: 15 },
  pairCard: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 14,
    marginBottom: 10,
  },
  pairHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  pairLabel: { fontSize: 13, fontWeight: '700' },
  pairPiece: { fontSize: 13, flex: 1, textAlign: 'right', marginLeft: 12 },
  pairTimes: { flexDirection: 'row', justifyContent: 'space-around' },
  pairTimeStat: { alignItems: 'center' },
  pairTimeLabel: { fontSize: 11, marginBottom: 2 },
  pairTimeValue: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
});

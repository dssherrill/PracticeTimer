import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppColors } from '../theme';

type Props = {
  isRunning: boolean;
  startDisabled?: boolean;
  onStartStop: () => void;
  onNext: () => void;
  buttonSize?: number;
  gap?: number;
};

/** Audio-style Stop / Next (or Start when idle) controls: equal-size round buttons in one row. */
export default function TransportControls({
  isRunning,
  startDisabled = false,
  onStartStop,
  onNext,
  buttonSize = 80,
  gap = 48,
}: Props) {
  const colors = useAppColors();
  const iconSize = Math.round(buttonSize * 0.45);
  const circle = { width: buttonSize, height: buttonSize, borderRadius: buttonSize / 2 };

  return (
    <View style={[styles.row, { gap }]}>
      {isRunning ? (
        <>
          <View style={styles.item}>
            <TouchableOpacity
              style={[styles.button, circle, { backgroundColor: colors.danger }]}
              onPress={onStartStop}
              accessibilityRole="button"
              accessibilityLabel="Stop session"
            >
              <Ionicons name="stop" size={iconSize} color="#fff" />
            </TouchableOpacity>
            <Text style={[styles.caption, { color: colors.textSecondary }]}>Stop</Text>
          </View>
          <View style={styles.item}>
            <TouchableOpacity
              style={[styles.button, circle, { backgroundColor: colors.primary }]}
              onPress={onNext}
              accessibilityRole="button"
              accessibilityLabel="Next section"
            >
              <Ionicons name="play-skip-forward" size={iconSize} color="#fff" />
            </TouchableOpacity>
            <Text style={[styles.caption, { color: colors.textSecondary }]}>Next</Text>
          </View>
        </>
      ) : (
        <View style={styles.item}>
          <TouchableOpacity
            style={[
              styles.button,
              circle,
              { backgroundColor: colors.playing, opacity: startDisabled ? 0.5 : 1 },
            ]}
            onPress={onStartStop}
            disabled={startDisabled}
            accessibilityRole="button"
            accessibilityLabel="Start session"
          >
            <Ionicons name="play" size={iconSize} color="#fff" />
          </TouchableOpacity>
          <Text style={[styles.caption, { color: colors.textSecondary }]}>Start</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'center' },
  item: { alignItems: 'center' },
  button: { alignItems: 'center', justifyContent: 'center' },
  caption: { fontSize: 14, fontWeight: '600', marginTop: 6 },
});

import React from 'react';
import { View, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { useAppColors } from '../theme';

type Props = {
  /** Current mic level, 0–1. */
  level: number;
  /** Sensitivity threshold, 0–1; drawn as a marker and decides the fill color. */
  threshold: number;
  /** Size and spacing of the bar (width, height, borderRadius, margins). */
  style?: StyleProp<ViewStyle>;
};

/** Horizontal mic level bar with a marker at the sensitivity threshold. */
export default function MicMeter({ level, threshold, style }: Props) {
  const colors = useAppColors();
  const thresholdPct = Math.round(Math.max(0, Math.min(1, threshold)) * 100);

  return (
    <View style={[styles.container, { borderColor: colors.border }, style]}>
      <View
        style={[
          styles.fill,
          {
            width: `${Math.round(level * 100)}%`,
            backgroundColor: level >= threshold ? colors.playing : colors.resting,
          },
        ]}
      />
      <View style={[styles.thresholdLine, { left: `${thresholdPct}%`, backgroundColor: colors.danger }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { borderWidth: 1, overflow: 'hidden', position: 'relative' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  thresholdLine: { position: 'absolute', top: 0, bottom: 0, width: 2 },
});

import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useAppColors } from '../theme';
import { addPieceName, getPieceNames, removePieceName } from '../utils/storage';

type Props = {
  visible: boolean;
  /** Text shown in the input each time the modal opens. */
  initialValue: string;
  /**
   * Called with the trimmed name when the user confirms. If it rejects, an error is shown and
   * the modal stays open. On success the name is also added to the saved pieces.
   */
  onSave: (name: string) => void | Promise<void>;
  onCancel: () => void;
};

/** Modal for entering a piece name, with a filterable list of saved pieces (long-press to delete one). */
export default function PieceNameModal({ visible, initialValue, onSave, onCancel }: Props) {
  const colors = useAppColors();
  const [text, setText] = useState('');
  const [knownPieces, setKnownPieces] = useState<string[]>([]);

  useEffect(() => {
    if (!visible) return;
    setText(initialValue);
    getPieceNames().then(setKnownPieces);
  }, [visible, initialValue]);

  const filteredPieces = useMemo(() => {
    const query = text.trim().toLowerCase();
    if (!query) return knownPieces;
    return knownPieces.filter((name) => name.toLowerCase().includes(query));
  }, [text, knownPieces]);

  const handleOk = async () => {
    const trimmed = text.trim();
    try {
      await onSave(trimmed);
    } catch (e) {
      console.error('Failed to save piece name:', e);
      Alert.alert('Error', 'Could not save the piece name. Please try again.');
      return;
    }
    if (trimmed) {
      addPieceName(trimmed).catch((e) => console.error('Failed to remember piece name:', e));
    }
  };

  const confirmDelete = (name: string) => {
    Alert.alert('Delete Piece', `Remove "${name}" from saved pieces?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await removePieceName(name);
            setKnownPieces(await getPieceNames());
            if (text === name) setText('');
          } catch (e: any) {
            console.error('Failed to delete piece name:', e);
            Alert.alert('Error', e?.message ?? 'Failed to delete piece name.');
          }
        },
      },
    ]);
  };

  return (
    <Modal visible={visible} transparent animationType="fade">
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.overlay}
      >
        <View style={[styles.content, { backgroundColor: colors.surface }]}>
          <Text style={[styles.title, { color: colors.text }]}>Piece Name</Text>
          <View style={styles.inputRow}>
            <TextInput
              style={[
                styles.input,
                { color: colors.text, borderColor: colors.border, backgroundColor: colors.background },
              ]}
              value={text}
              onChangeText={setText}
              placeholder="Enter piece name"
              placeholderTextColor={colors.textSecondary}
              autoFocus
            />
            {text.length > 0 && (
              <TouchableOpacity
                style={styles.clearBtn}
                onPress={() => setText('')}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Clear piece name"
              >
                <View style={[styles.clearCircle, { backgroundColor: colors.textSecondary }]}>
                  <Text style={[styles.clearX, { color: colors.surface }]}>✕</Text>
                </View>
              </TouchableOpacity>
            )}
          </View>
          {filteredPieces.length > 0 && (
            <ScrollView style={styles.pieceList} keyboardShouldPersistTaps="handled">
              {filteredPieces.map((name) => (
                <TouchableOpacity
                  key={name}
                  style={[
                    styles.pieceItem,
                    {
                      borderBottomColor: colors.border,
                      backgroundColor: text === name ? colors.primary + '30' : 'transparent',
                    },
                  ]}
                  onPress={() => setText(name)}
                  onLongPress={() => confirmDelete(name)}
                >
                  <Text style={{ color: colors.text, fontSize: 16 }}>{name}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
          <View style={styles.buttons}>
            <TouchableOpacity style={[styles.btn, { backgroundColor: colors.playing }]} onPress={handleOk}>
              <Text style={styles.btnText}>OK</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.btn, { backgroundColor: colors.textSecondary }]} onPress={onCancel}>
              <Text style={styles.btnText}>CANCEL</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)' },
  content: { margin: 24, borderRadius: 16, padding: 24, maxHeight: '80%' },
  title: { fontSize: 22, fontWeight: '700', marginBottom: 20, textAlign: 'center' },
  inputRow: { position: 'relative', justifyContent: 'center' },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    paddingRight: 44,
    minHeight: 44,
    fontSize: 16,
    textAlignVertical: 'center',
  },
  clearBtn: { position: 'absolute', right: 10, alignSelf: 'center' },
  clearCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearX: { fontSize: 12, fontWeight: '700', lineHeight: 14 },
  pieceList: { maxHeight: 150, marginTop: 8 },
  pieceItem: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  buttons: { flexDirection: 'row', gap: 12, marginTop: 20, justifyContent: 'center' },
  btn: { paddingHorizontal: 28, paddingVertical: 14, borderRadius: 8 },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});

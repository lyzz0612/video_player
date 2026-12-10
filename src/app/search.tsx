/**
 * 搜索：番号 / 标题 / 演员名，输入即搜（250ms 防抖）。
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PosterGrid } from '@/components/poster';
import { EmptyState, Icon, Label } from '@/components/ui';
import { usePagedItems } from '@/hooks/use-paged-items';
import { colors, fonts, space } from '@/theme';

export default function SearchScreen() {
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 250);

    return () => clearTimeout(timer);
  }, [text]);

  const { items, total, loading, loadMore } = usePagedItems(query ? { kind: 'search', text: query } : null);

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={styles.bar}>
        <View style={styles.field}>
          <Icon name="search" size={20} color={colors.textDim} />
          <TextInput
            autoFocus
            value={text}
            onChangeText={setText}
            placeholder="番号、标题或演员"
            placeholderTextColor={colors.textFaint}
            style={styles.input}
            returnKeyType="search"
            autoCapitalize="characters"
            autoCorrect={false}
          />
          {text ? (
            <Pressable onPress={() => setText('')} hitSlop={10} accessibilityLabel="清空">
              <Icon name="close" size={18} color={colors.textDim} />
            </Pressable>
          ) : null}
        </View>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Label tone="accent" weight="600">
            取消
          </Label>
        </Pressable>
      </View>
      {query && total != null ? (
        <Label tone="faint" size={12} style={{ paddingHorizontal: space.lg, marginBottom: space.md }}>
          找到 {total} 部
        </Label>
      ) : null}
      <PosterGrid
        items={items}
        onEndReached={loadMore}
        empty={!query || loading ? undefined : <EmptyState icon="search" title={`没有找到「${query}」`} hint="试试只输入番号前缀，例如 SSIS" />}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg },
  field: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    height: 44,
    paddingHorizontal: space.md,
    borderRadius: 10,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  input: { flex: 1, color: colors.text, fontSize: 16, fontFamily: fonts.body, outlineStyle: 'none' } as object,
});

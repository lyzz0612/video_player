/**
 * 分面全量列表：全部演员 / 全部标签 / 全部合集。
 */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { FacetCard, useGridLayout } from '@/components/poster';
import { Display, EmptyState, Label } from '@/components/ui';
import type { Facet } from '@/core/library';
import { getLibrary, useLibraryVersion } from '@/services/library-store';
import { colors, space } from '@/theme';

type FacetKind = 'person' | 'tag' | 'collection';

const TITLES: Record<FacetKind, string> = { person: '演员', tag: '标签', collection: '合集' };
const PAGE = 90;

export default function FacetListScreen() {
  const { kind } = useLocalSearchParams<{ kind: FacetKind }>();
  const version = useLibraryVersion();
  const [facets, setFacets] = useState<Facet[] | null>(null);
  const [total, setTotal] = useState(0);
  const round = kind === 'person';
  const { columns, cardWidth } = useGridLayout(round ? 88 : 112);

  useEffect(() => {
    getLibrary().then(async (library) => {
      setFacets(await library.listFacets(kind, PAGE));
      setTotal(await library.countFacets(kind));
    });
  }, [kind, version]);

  const loadMore = () => {
    // 已加载完
    if (!facets || facets.length >= total) {
      return;
    }

    getLibrary()
      .then((library) => library.listFacets(kind, PAGE, facets.length))
      .then((page) => setFacets((previous) => [...(previous ?? []), ...page]));
  };

  const open = (facet: Facet) => router.push({ pathname: '/browse/[kind]', params: { kind, id: String(facet.id) } });

  return (
    <>
      <Stack.Screen options={{ title: `${TITLES[kind]} · ${total}` }} />
      {kind === 'tag' ? (
        <FlatList
          data={facets ?? []}
          keyExtractor={(facet) => String(facet.id)}
          onEndReached={loadMore}
          contentContainerStyle={{ padding: space.lg, gap: 1 }}
          ListEmptyComponent={facets ? <EmptyState icon="sell" title="还没有标签" /> : undefined}
          renderItem={({ item }) => (
            <Pressable onPress={() => open(item)} style={({ pressed }) => [styles.tagRow, pressed && { backgroundColor: colors.surfaceRaised }]}>
              <Label size={15} weight="500" style={{ flex: 1 }}>
                {item.name}
              </Label>
              <Display size={16} tone="faint" medium>
                {item.count}
              </Display>
            </Pressable>
          )}
        />
      ) : (
        <FlatList
          key={columns}
          data={facets ?? []}
          numColumns={columns}
          keyExtractor={(facet) => String(facet.id)}
          onEndReached={loadMore}
          columnWrapperStyle={{ gap: space.md, paddingHorizontal: space.lg }}
          contentContainerStyle={{ gap: space.lg, paddingVertical: space.lg }}
          ListEmptyComponent={facets ? <EmptyState icon={round ? 'person' : 'collections_bookmark'} title={`还没有${TITLES[kind]}`} /> : undefined}
          renderItem={({ item }) => <FacetCard facet={item} width={cardWidth} round={round} onPress={() => open(item)} />}
        />
      )}
      <View />
    </>
  );
}

const styles = StyleSheet.create({
  tagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    backgroundColor: colors.surface,
    borderRadius: 6,
  },
});

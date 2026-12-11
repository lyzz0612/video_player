/**
 * 视频页：顶部分段（全部 / 演员 / 收藏）+ 搜索入口。
 */
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FacetCard, PosterCard, PosterGrid, useGridLayout } from '@/components/poster';
import { Button, Display, EmptyState, Icon, Label, SectionHeader } from '@/components/ui';
import { api, useLibraryQuery, useScanState } from '@/api/client';
import type { Facet, ItemCard, ItemFilter } from '@/api/library-api';
import { usePagedItems } from '@/hooks/use-paged-items';
import { colors, space } from '@/theme';

type Segment = 'all' | 'person' | 'favorite';

const SEGMENTS: { key: Segment; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'person', label: '演员' },
  { key: 'favorite', label: '收藏' },
];

export default function VideoScreen() {
  const [segment, setSegment] = useState<Segment>('all');

  return (
    <SafeAreaView edges={['top']} style={styles.screen}>
      <View style={styles.topBar}>
        <View style={styles.segments}>
          {SEGMENTS.map(({ key, label }) => (
            <Pressable key={key} onPress={() => setSegment(key)} style={styles.segment} accessibilityRole="tab" accessibilityState={{ selected: segment === key }}>
              <Display size={segment === key ? 24 : 18} tone={segment === key ? 'default' : 'faint'}>
                {label}
              </Display>
              <View style={[styles.segmentMark, segment === key && styles.segmentMarkOn]} />
            </Pressable>
          ))}
        </View>
        <Pressable onPress={() => router.push('/search')} hitSlop={12} accessibilityLabel="搜索" style={styles.searchButton}>
          <Icon name="search" size={24} />
        </Pressable>
      </View>
      <ScanBanner />
      {segment === 'all' ? <HomeView /> : segment === 'person' ? <PeopleView /> : <GridView filter={{ kind: 'favorite' }} />}
    </SafeAreaView>
  );
}

/**
 * 扫描进行中时的细条提示。
 */
function ScanBanner() {
  const scan = useScanState();

  // 没有扫描
  if (!scan) {
    return null;
  }

  return (
    <View style={styles.banner}>
      <Icon name="sync" size={16} color={colors.accent} />
      <Label size={12} tone="dim" numberOfLines={1} style={{ flex: 1 }}>
        正在扫描 · 已发现 {scan.progress.added + scan.progress.updated + scan.progress.skipped} 部 · {scan.progress.currentDir}
      </Label>
    </View>
  );
}

/**
 * 演员：全部演员的头像网格，按作品数排序，点进去看 TA 的作品。
 */
function PeopleView() {
  const { columns, cardWidth } = useGridLayout(88);
  const version = useLibraryQuery(() => api.countFacets('person'), []);
  const [people, setPeople] = useState<Facet[] | null>(null);
  const total = version.data ?? 0;

  useEffect(() => {
    let cancelled = false;

    api.listFacets('person', 120, 0).then((page) => !cancelled && setPeople(page));

    return () => {
      cancelled = true;
    };
  }, [total]);

  const loadMore = () => {
    // 已加载完或还没首屏
    if (!people || people.length >= total) {
      return;
    }

    api.listFacets('person', 120, people.length).then((page) => setPeople((previous) => [...(previous ?? []), ...page]));
  };

  return (
    <FlatList
      key={columns}
      data={people ?? []}
      numColumns={columns}
      keyExtractor={(facet) => String(facet.id)}
      onEndReached={loadMore}
      onEndReachedThreshold={0.6}
      columnWrapperStyle={{ gap: space.md, paddingHorizontal: space.lg }}
      contentContainerStyle={{ gap: space.lg, paddingTop: space.md, paddingBottom: 120, flexGrow: 1 }}
      ListEmptyComponent={people ? <EmptyState icon="person" title="还没有演员" hint="扫描到带演员信息的 NFO 后会出现在这里" /> : undefined}
      renderItem={({ item }) => (
        <FacetCard
          facet={item}
          width={cardWidth}
          round
          onPress={() => router.push({ pathname: '/browse/[kind]', params: { kind: 'person', id: String(item.id) } })}
        />
      )}
    />
  );
}

/**
 * 收藏：分页海报网格。
 */
function GridView({ filter }: { filter: ItemFilter }) {
  const { items, loadMore, loading } = usePagedItems(filter);

  return (
    <PosterGrid
      items={items}
      onEndReached={loadMore}
      empty={
        loading ? undefined : filter.kind === 'favorite' ? (
          <EmptyState icon="favorite_border" title="还没有收藏" hint="在详情页点 ♡ 收藏喜欢的作品" />
        ) : (
          <NoContent />
        )
      }
    />
  );
}

type HomeData = {
  total: number;
  accounts: number;
  continueItems: ItemCard[];
  collections: Facet[];
  tags: Facet[];
  recent: ItemCard[];
};

/**
 * 全部：全部作品（按加入时间，新的在前）/ 继续观看 / 合集 / 标签，有数据才出现。
 */
function HomeView() {
  const { data, loading } = useLibraryQuery<HomeData>(
    async () => ({
      total: await api.countItems({ kind: 'all' }),
      accounts: (await api.listAccounts()).length,
      continueItems: await api.listItems({ kind: 'continue' }, 12),
      collections: await api.listFacets('collection', 12),
      tags: await api.listFacets('tag', 20),
      recent: await api.listItems({ kind: 'recent' }, 12),
    }),
    [],
  );

  // 首次加载
  if (!data) {
    return loading ? null : <NoContent />;
  }

  // 空库
  if (data.total === 0) {
    return <NoContent hasAccounts={data.accounts > 0} />;
  }

  return (
    <ScrollView contentContainerStyle={{ paddingTop: space.md, paddingBottom: 120, gap: space.xxl }}>
      <Shelf title={`全部作品 · ${data.total}`} items={data.recent} viewAll="all" />
      <Shelf title="继续观看" items={data.continueItems} viewAll="continue" />
      <FacetShelf title="合集" kind="collection" facets={data.collections} />
      <TagShelf tags={data.tags} />
    </ScrollView>
  );
}

/**
 * 作品横滑行。
 */
function Shelf({ title, items, viewAll }: { title: string; items: ItemCard[]; viewAll: 'all' | 'continue' }) {
  const { cardWidth } = useGridLayout(120);
  const width = Math.min(cardWidth, 150);
  const renderItem = useCallback(({ item }: { item: ItemCard }) => <PosterCard item={item} width={width} />, [width]);

  // 空行不渲染
  if (items.length === 0) {
    return null;
  }

  return (
    <View>
      <SectionHeader title={title} onAction={() => router.push({ pathname: '/browse/[kind]', params: { kind: viewAll } })} />
      <FlatList
        horizontal
        data={items}
        renderItem={renderItem}
        keyExtractor={(item) => String(item.id)}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.md }}
      />
    </View>
  );
}

/**
 * 合集 / 演员横滑行。
 */
function FacetShelf({ title, kind, facets, round }: { title: string; kind: 'collection' | 'person'; facets: Facet[]; round?: boolean }) {
  const width = round ? 92 : 120;

  // 空行不渲染
  if (facets.length === 0) {
    return null;
  }

  return (
    <View>
      <SectionHeader title={title} onAction={() => router.push({ pathname: '/facets/[kind]', params: { kind } })} />
      <FlatList
        horizontal
        data={facets}
        keyExtractor={(facet) => String(facet.id)}
        renderItem={({ item }) => (
          <FacetCard
            facet={item}
            width={width}
            round={round}
            onPress={() => router.push({ pathname: '/browse/[kind]', params: { kind, id: String(item.id) } })}
          />
        )}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.md }}
      />
    </View>
  );
}

/**
 * 标签行：两行可横滑的标签片。
 */
function TagShelf({ tags }: { tags: Facet[] }) {
  // 空行不渲染
  if (tags.length === 0) {
    return null;
  }

  return (
    <View>
      <SectionHeader title="标签" onAction={() => router.push({ pathname: '/facets/[kind]', params: { kind: 'tag' } })} />
      <View style={{ paddingHorizontal: space.lg }}>
        <View style={styles.tagGrid}>
          {tags.map((tag) => (
            <Pressable
              key={tag.id}
              onPress={() => router.push({ pathname: '/browse/[kind]', params: { kind: 'tag', id: String(tag.id) } })}
              style={({ pressed }) => [styles.tag, pressed && { opacity: 0.7 }]}>
              <Label size={13} weight="500">
                {tag.name}
              </Label>
              <Display size={13} tone="faint" medium>
                {tag.count}
              </Display>
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  );
}

/**
 * 没有内容：引导去添加视频源或扫描。
 */
function NoContent({ hasAccounts }: { hasAccounts?: boolean }) {
  return hasAccounts ? (
    <EmptyState
      icon="sync"
      title="还没有扫描到内容"
      hint="到视频源页对已添加的视频源执行扫描"
      action={<Button label="去视频源" icon="dns" onPress={() => router.navigate('/sources')} />}
    />
  ) : (
    <EmptyState
      icon="video_library"
      title="还没有视频源"
      hint="添加 WebDAV 后会扫描其中的视频、NFO 与封面，建立本地媒体库"
      action={<Button label="添加视频源" icon="add" onPress={() => router.push({ pathname: '/source/[id]', params: { id: 'new' } })} />}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  topBar: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.sm },
  segments: { flexDirection: 'row', alignItems: 'flex-end', gap: space.xl, flex: 1 },
  segment: { alignItems: 'flex-start', gap: 4 },
  segmentMark: { height: 3, width: 18, borderRadius: 2, backgroundColor: 'transparent' },
  segmentMarkOn: { backgroundColor: colors.accent },
  searchButton: { paddingBottom: 10 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    marginHorizontal: space.lg,
    marginBottom: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  tagGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: space.md,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  allRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    padding: space.lg,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
});

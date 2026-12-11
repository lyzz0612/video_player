/**
 * 「查看全部」落地页：按维度列出作品网格。
 * kind = all | recent | continue | favorite | person | tag | studio（后三者带 id）。
 */
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';

import { PosterGrid } from '@/components/poster';
import { EmptyState } from '@/components/ui';
import type { ItemFilter } from '@/backend/library';
import { usePagedItems } from '@/hooks/use-paged-items';
import { api } from '@/api/client';

const TITLES: Record<string, string> = {
  all: '全部作品',
  recent: '最近新增',
  continue: '继续观看',
  favorite: '收藏',
};

/**
 * 把路由参数翻译成查询维度。
 */
function toFilter(kind: string, id: string | undefined): ItemFilter {
  // 带数字 id 的分面
  if ((kind === 'person' || kind === 'tag') && id) {
    return { kind, id: Number(id) };
  }

  // 厂商用名字当 id
  if (kind === 'studio' && id) {
    return { kind: 'studio', name: id };
  }

  // 「全部作品」与首页那一行保持同一顺序：新加入的在前
  if (kind === 'all') {
    return { kind: 'recent' };
  }

  return { kind: (kind in TITLES ? kind : 'all') as 'all' | 'recent' | 'continue' | 'favorite' };
}

export default function BrowseScreen() {
  const { kind, id } = useLocalSearchParams<{ kind: string; id?: string }>();
  const filter = toFilter(kind, id);
  const { items, total, loading, loadMore } = usePagedItems(filter);
  const [facetName, setFacetName] = useState<string | null>(null);

  useEffect(() => {
    // 分面页标题用分面名
    if (filter.kind === 'person' || filter.kind === 'tag' || filter.kind === 'studio') {
      const facetKind = filter.kind;
      const facetId = filter.kind === 'studio' ? filter.name : filter.id;

      api.getFacetName(facetKind, facetId).then(setFacetName);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, id]);

  const title = facetName ?? TITLES[kind] ?? '作品';

  return (
    <>
      <Stack.Screen options={{ title: total == null ? title : `${title} · ${total}` }} />
      <PosterGrid
        items={items}
        onEndReached={loadMore}
        header={<></>}
        empty={loading ? undefined : <EmptyState icon="movie" title="这里还没有作品" />}
      />
    </>
  );
}

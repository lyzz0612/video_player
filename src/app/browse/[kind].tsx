/**
 * 「查看全部」落地页：按维度列出作品网格。
 * kind = all | lastScan | continue | favorite | archived | person | tag | studio（后三者带 id）。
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
  lastScan: '最近新增',
  continue: '继续观看',
  favorite: '收藏',
  archived: '已归档',
};

/** 空状态文案；没列出的维度用默认 */
const EMPTY_TEXT: Record<string, { icon: string; title: string; hint?: string }> = {
  archived: { icon: 'archive', title: '没有已归档的作品', hint: '长按海报选「归档」，作品会移到这里；在这里长按可以恢复' },
  lastScan: { icon: 'new_releases', title: '上次扫描没有新增', hint: '视频源页重新扫描后，新入库的作品会出现在这里' },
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

  return { kind: (kind in TITLES ? kind : 'all') as 'all' | 'lastScan' | 'continue' | 'favorite' | 'archived' };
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
  const empty = EMPTY_TEXT[filter.kind] ?? { icon: 'movie', title: '这里还没有作品' };

  return (
    <>
      <Stack.Screen options={{ title: total == null ? title : `${title} · ${total}` }} />
      <PosterGrid
        items={items}
        onEndReached={loadMore}
        header={<></>}
        empty={loading ? undefined : <EmptyState icon={empty.icon} title={empty.title} hint={empty.hint} />}
      />
    </>
  );
}

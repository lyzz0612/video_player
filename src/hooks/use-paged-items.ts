/**
 * 分页加载作品列表；库变更或维度变化时从第一页重来。
 * 结果按「维度 + 库版本」打标记，标记对不上就算加载中，不在 effect 里同步改状态。
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import type { ItemCard, ItemFilter } from '@/core/library';
import { getLibrary, useLibraryVersion } from '@/services/library-store';

const PAGE_SIZE = 60;

type PageState = { token: string; items: ItemCard[]; total: number | null; done: boolean };

export function usePagedItems(filter: ItemFilter | null) {
  const version = useLibraryVersion();
  const key = JSON.stringify(filter);
  const token = `${key}#${version}`;
  const [state, setState] = useState<PageState | null>(null);
  const loadingMore = useRef(false);

  useEffect(() => {
    let cancelled = false;

    // 没有维度（例如搜索词为空）时不查
    if (!filter) {
      return;
    }

    getLibrary().then(async (library) => {
      const [items, total] = await Promise.all([library.listItems(filter, PAGE_SIZE, 0), library.countItems(filter)]);

      // 过期结果
      if (!cancelled) {
        setState({ token, items, total, done: items.length < PAGE_SIZE });
      }
    });

    return () => {
      cancelled = true;
    };
    // filter 已经编码进 token
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const current = filter && state?.token === token ? state : null;

  const loadMore = useCallback(() => {
    // 正在加载、已到底或还没首屏
    if (!filter || !current || current.done || loadingMore.current) {
      return;
    }

    loadingMore.current = true;
    getLibrary()
      .then((library) => library.listItems(filter, PAGE_SIZE, current.items.length))
      .then((page) => {
        setState((previous) =>
          previous && previous.token === token ? { ...previous, items: [...previous.items, ...page], done: page.length < PAGE_SIZE } : previous,
        );
      })
      .finally(() => {
        loadingMore.current = false;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, current]);

  return {
    items: current?.items ?? [],
    total: filter ? (current?.total ?? null) : null,
    loading: filter != null && current == null,
    loadMore,
  };
}

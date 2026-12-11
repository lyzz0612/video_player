/**
 * 作品的常用动作：长按菜单、归档与撤销。
 */
import { api, notifyLibraryChanged } from '@/api/client';
import type { ItemCard } from '@/api/library-api';
import { stripCode } from '@/backend/format';

import { openSheet } from './sheet';
import { showToast } from './toast';

/**
 * 长按海报的菜单：收藏 / 归档；已归档的只有取消归档。
 */
export function openItemActions(item: ItemCard): void {
  const title = [item.code, stripCode(item.title, item.code)].filter(Boolean).join('  ');

  // 已归档：只剩恢复
  if (item.archived) {
    openSheet({ title, actions: [{ label: '取消归档', icon: 'unarchive', onSelect: () => void archiveWithUndo(item, false) }] });

    return;
  }

  openSheet({
    title,
    actions: [
      {
        label: item.favorite ? '取消收藏' : '收藏',
        icon: item.favorite ? 'favorite_border' : 'favorite',
        onSelect: () => {
          void api.toggleFavorite(item.id).then(() => notifyLibraryChanged());
        },
      },
      { label: '归档', icon: 'archive', danger: true, onSelect: () => void archiveWithUndo(item, true) },
    ],
  });
}

/**
 * 归档或取消归档，完成后刷新库并弹可撤销的提示条。撤销就是把状态改回去。
 */
export async function archiveWithUndo(item: ItemCard, archived: boolean): Promise<void> {
  await api.setArchived(item.id, archived);
  notifyLibraryChanged();

  showToast({
    message: archived ? `已归档 · ${item.code}` : `已取消归档 · ${item.code}`,
    actionLabel: '撤销',
    onAction: () => void archiveWithUndo(item, !archived),
  });
}

/**
 * 作品详情：背景图 + 海报 + 番号标题 + 片源选择 + 播放 + 打点条 + 演员 / 厂商 / 标签；右上角归档。
 */
import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { archiveWithUndo } from '@/components/item-actions';
import { RemoteImage } from '@/components/poster';
import { Button, Chip, Display, EmptyState, Icon, Label } from '@/components/ui';
import { formatClock, stripCode } from '@/backend/format';
import type { MediaFile } from '@/backend/library';
import { formatBytes } from '@/backend/update';
import { api, notifyLibraryChanged, useLibraryQuery } from '@/api/client';
import type { Bookmark } from '@/api/library-api';
import { MARK_LEAD_IN_SEC, recapture, thumbUri } from '@/services/frame-capture';
import { colors, POSTER_RATIO, radius, space } from '@/theme';

/** 剧照每行张数；收起时显示两行 */
const SHOT_COLUMNS = 3;

/** 打点卡：16:9 的矮卡，一条不占太多高度 */
const MARK_HEIGHT = 64;
const MARK_WIDTH = Math.round((MARK_HEIGHT * 16) / 9);

export default function ItemScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: item, loading } = useLibraryQuery(() => api.getItem(Number(id)), [id]);
  const [pickedMediaId, setMediaId] = useState<number | null>(null);
  const [plotOpen, setPlotOpen] = useState(false);
  // 全屏看图：当前是第几张，null 表示关闭
  const [viewer, setViewer] = useState<number | null>(null);
  const [shotsOpen, setShotsOpen] = useState(false);
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // 剧照三列，宽度按内容区等分
  const shotWidth = Math.floor((Math.min(width, 900) - space.lg * 2 - space.sm * (SHOT_COLUMNS - 1)) / SHOT_COLUMNS);

  // 加载中或不存在
  if (!item) {
    return loading ? null : <EmptyState icon="error" title="作品不存在" />;
  }

  // 没手动选过时：上次播放的片源，否则第一个可用的
  const available = item.media.filter((media) => media.status === 'ok');
  const mediaId = pickedMediaId ?? available.find((media) => media.id === item.lastMediaId)?.id ?? available[0]?.id ?? null;

  const heroHeight = Math.min(width * 0.62, 340) + insets.top;
  const posterWidth = Math.min(132, width * 0.32);
  const resumable = item.positionSec > 0 && mediaId != null && mediaId === item.lastMediaId;
  const accountId = item.media[0]?.accountId ?? null;
  const meta = [item.releaseDate, item.durationMin ? `${Math.round(item.durationMin)} 分钟` : null].filter(Boolean).join(' · ');

  const play = () => {
    // 没有可播放的片源
    if (mediaId == null) {
      return;
    }

    router.push({ pathname: '/player/[mediaId]', params: { mediaId: String(mediaId), itemId: String(item.id) } });
  };

  const toggleFavorite = async () => {
    await api.toggleFavorite(item.id);
    notifyLibraryChanged();
  };

  return (
    <>
      {/* 导航栏右侧：归档 / 取消归档。操作后留在当前页，结果用提示条反馈 */}
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable
              onPress={() => void archiveWithUndo(item, !item.archived)}
              hitSlop={10}
              accessibilityLabel={item.archived ? '取消归档' : '归档'}
              style={{ marginRight: space.sm, padding: space.xs }}>
              <Icon name={item.archived ? 'unarchive' : 'archive'} size={22} color={item.archived ? colors.accent : colors.text} />
            </Pressable>
          ),
        }}
      />

      <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ paddingBottom: 64 }}>
        <View style={{ height: heroHeight }}>
          <RemoteImage uri={item.fanartUrl ?? item.posterUrl} accountId={accountId} fallback="" style={StyleSheet.absoluteFill} />
          <View style={[StyleSheet.absoluteFill, styles.heroShade]} />
          <View style={styles.heroFade} />
        </View>

        <View style={[styles.head, { marginTop: -posterWidth * 0.9 }]}>
          <View style={[styles.poster, { width: posterWidth, height: posterWidth * POSTER_RATIO }]}>
            <RemoteImage uri={item.posterUrl} accountId={accountId} fallback={item.code} style={StyleSheet.absoluteFill} />
          </View>
          <View style={styles.headText}>
            <View style={styles.codePlate}>
              <Display size={15} style={{ color: colors.accentInk }}>
                {item.code}
              </Display>
            </View>
            {/* 没有标题时只显示上面的番号，不写“未命名” */}
            {stripCode(item.title, item.code) ? (
              <Label size={17} weight="600" numberOfLines={4} style={{ lineHeight: 23 }}>
                {stripCode(item.title, item.code)}
              </Label>
            ) : null}
            {meta ? (
              <Label tone="dim" size={12}>
                {meta}
              </Label>
            ) : null}
          </View>
        </View>

        <View style={styles.actions}>
          <Button
            label={resumable ? `继续 ${formatClock(item.positionSec)}` : '播放'}
            icon="play_arrow"
            onPress={play}
            disabled={mediaId == null}
            style={{ flex: 1 }}
          />
          <Pressable onPress={toggleFavorite} style={styles.favButton} accessibilityLabel={item.favorite ? '取消收藏' : '收藏'}>
            <Icon name={item.favorite ? 'favorite' : 'favorite_border'} size={24} color={item.favorite ? colors.accent : colors.text} />
          </Pressable>
        </View>

        {/* 打点条：第二种「开始播放」的入口，所以紧挨着播放按钮；没有打点整块不渲染 */}
        {item.bookmarks.length > 0 ? <BookmarkStrip itemId={item.id} bookmarks={item.bookmarks} /> : null}

        {item.media.length > 0 ? (
          <Block title={item.media.length > 1 ? `片源 · ${item.media.length}` : '片源'}>
            {item.media.map((media) => (
              <MediaRow key={media.id} media={media} selected={media.id === mediaId} onPress={() => setMediaId(media.id)} />
            ))}
          </Block>
        ) : null}

        {item.plot ? (
          <Block title="简介">
            <Pressable onPress={() => setPlotOpen((open) => !open)}>
              <Label tone="dim" style={{ lineHeight: 21 }} numberOfLines={plotOpen ? undefined : 3}>
                {item.plot}
              </Label>
            </Pressable>
          </Block>
        ) : null}

        <ChipBlock title="演员" kind="person" entries={item.actors} />
        {item.studio ? <ChipBlock title="厂商" kind="studio" entries={[{ id: item.studio, name: item.studio }]} /> : null}
        <ChipBlock title="标签" kind="tag" entries={item.tags} />

        {/* 额外剧照：来自片商目录的 extrafanart/，没有就不显示这一块。默认两行，展开看全部 */}
        {item.images.length > 0 ? (
          <Block title={`剧照 · ${item.images.length}`}>
            <View style={styles.shots}>
              {(shotsOpen ? item.images : item.images.slice(0, SHOT_COLUMNS * 2)).map((url, index) => (
                <Pressable key={url} onPress={() => setViewer(index)} style={({ pressed }) => [{ width: shotWidth }, pressed && { opacity: 0.8 }]}>
                  <View style={[styles.shot, { width: shotWidth, height: shotWidth * 0.5625 }]}>
                    <RemoteImage uri={url} accountId={accountId} fallback="" style={StyleSheet.absoluteFill} />
                  </View>
                </Pressable>
              ))}
            </View>
            {item.images.length > SHOT_COLUMNS * 2 ? (
              <Pressable onPress={() => setShotsOpen((open) => !open)} style={styles.moreShots} hitSlop={8}>
                <Label tone="accent" size={13} weight="600">
                  {shotsOpen ? '收起' : `查看全部 ${item.images.length} 张`}
                </Label>
                <Icon name={shotsOpen ? 'expand_less' : 'expand_more'} size={18} color={colors.accent} />
              </Pressable>
            ) : null}
          </Block>
        ) : null}

        {/* 全屏看图：左右切换，点空白或 × 关闭 */}
        <Modal visible={viewer != null} transparent animationType="fade" onRequestClose={() => setViewer(null)}>
          <View style={styles.viewer}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setViewer(null)} />
            {viewer != null ? (
              <RemoteImage uri={item.images[viewer]} accountId={accountId} fallback="" fit="contain" style={styles.viewerImage} />
            ) : null}
            {viewer != null && viewer > 0 ? (
              <Pressable onPress={() => setViewer(viewer - 1)} style={[styles.viewerNav, { left: 12 }]} accessibilityLabel="上一张">
                <Icon name="chevron_left" size={32} />
              </Pressable>
            ) : null}
            {viewer != null && viewer < item.images.length - 1 ? (
              <Pressable onPress={() => setViewer(viewer + 1)} style={[styles.viewerNav, { right: 12 }]} accessibilityLabel="下一张">
                <Icon name="chevron_right" size={32} />
              </Pressable>
            ) : null}
            {viewer != null ? (
              <View style={styles.viewerCount} pointerEvents="none">
                <Display size={15}>
                  {viewer + 1} / {item.images.length}
                </Display>
              </View>
            ) : null}
            <Pressable onPress={() => setViewer(null)} style={styles.viewerClose} accessibilityLabel="关闭">
              <Icon name="close" size={24} />
            </Pressable>
          </View>
        </Modal>
      </ScrollView>
    </>
  );
}

/**
 * 详情页分块。
 */
function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.block}>
      <Display size={16} tone="dim">
        {title}
      </Display>
      {children}
    </View>
  );
}

/**
 * 演员 / 厂商 / 标签：点击进对应作品列表。没有数据不渲染。
 */
function ChipBlock({ title, kind, entries }: { title: string; kind: 'person' | 'studio' | 'tag'; entries: { id: number | string; name: string }[] }) {
  // 空块不渲染
  if (entries.length === 0) {
    return null;
  }

  return (
    <Block title={title}>
      <View style={styles.chips}>
        {entries.map((entry) => (
          <Chip key={entry.id} label={entry.name} onPress={() => router.push({ pathname: '/browse/[kind]', params: { kind, id: String(entry.id) } })} />
        ))}
      </View>
    </Block>
  );
}

/**
 * 打点条：横向单行卡片。点卡从「时间 − 10 秒」起播，右上角删除，没图的卡左上角可重试取帧。
 */
function BookmarkStrip({ itemId, bookmarks }: { itemId: number; bookmarks: Bookmark[] }) {
  // 正在重试取帧的那一条；同一时间只允许一个
  const [retryingId, setRetryingId] = useState<number | null>(null);

  const play = (bookmark: Bookmark) => {
    const startAt = Math.max(0, bookmark.positionSec - MARK_LEAD_IN_SEC);

    router.push({ pathname: '/player/[mediaId]', params: { mediaId: String(bookmark.mediaId), itemId: String(itemId), startAt: String(startAt) } });
  };

  const remove = async (bookmark: Bookmark) => {
    await api.removeBookmark(bookmark.id);
    notifyLibraryChanged();
  };

  /**
   * 重试取帧。成功后截图落盘并通知刷新；失败弹原因，打点本身不受影响。
   */
  const retry = async (bookmark: Bookmark) => {
    setRetryingId(bookmark.id);

    const outcome = await recapture(bookmark);

    setRetryingId(null);

    // 另一个截图还在取
    if (outcome.status === 'busy') {
      Alert.alert('取帧中', '另一个截图还在取，稍后再试');

      return;
    }

    // 失败：打点还在，重试入口也还在
    if (outcome.status === 'failed') {
      Alert.alert('取帧失败', outcome.reason);
    }
  };

  return (
    <Block title={`打点 · ${bookmarks.length}`}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.marksScroller} contentContainerStyle={styles.marks}>
        {bookmarks.map((bookmark) => (
          <MarkCard
            key={bookmark.id}
            bookmark={bookmark}
            retrying={retryingId === bookmark.id}
            blocked={retryingId != null && retryingId !== bookmark.id}
            onPlay={play}
            onRemove={remove}
            onRetry={retry}
          />
        ))}
      </ScrollView>
    </Block>
  );
}

/**
 * 打点卡：16:9，时间压在左下角。主体点击起播；动作放角落，和主体是兄弟而不是嵌套，各管各的点击。
 */
function MarkCard({
  bookmark,
  retrying,
  blocked,
  onPlay,
  onRemove,
  onRetry,
}: {
  bookmark: Bookmark;
  /** 这一张正在重试取帧 */
  retrying: boolean;
  /** 别的张正在取帧，这一张的重试暂时不可点 */
  blocked: boolean;
  onPlay: (bookmark: Bookmark) => void;
  onRemove: (bookmark: Bookmark) => void;
  onRetry: (bookmark: Bookmark) => void;
}) {
  const uri = thumbUri(bookmark.thumb);
  const missing = bookmark.mediaStatus === 'missing';
  // 没图、片源可用、平台支持取帧，才给重试
  const canRetry = !uri && !missing && Platform.OS !== 'web';

  return (
    <View style={styles.markCard}>
      <Pressable
        accessibilityLabel={`从 ${formatClock(bookmark.positionSec)} 播放`}
        onPress={() => onPlay(bookmark)}
        style={({ pressed }) => [StyleSheet.absoluteFill, pressed && { opacity: 0.8 }]}>
        {/* 有图显示截图；没图显示占位与状态 */}
        {uri ? (
          <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.markPlaceholder]}>
            {retrying ? (
              <ActivityIndicator size="small" color={colors.textDim} />
            ) : (
              <Label tone="faint" size={11} numberOfLines={1}>
                {missing ? '片源已失效' : '无截图'}
              </Label>
            )}
          </View>
        )}
        <View style={styles.markTime}>
          <Display size={12} medium>
            {formatClock(bookmark.positionSec)}
          </Display>
        </View>
      </Pressable>

      {canRetry ? (
        <Pressable
          accessibilityLabel="重试取帧"
          disabled={blocked}
          hitSlop={8}
          onPress={() => onRetry(bookmark)}
          style={[styles.markAction, styles.markActionLeft, blocked && { opacity: 0.35 }]}>
          <Icon name="refresh" size={14} color={colors.text} />
        </Pressable>
      ) : null}

      <Pressable accessibilityLabel="删除打点" hitSlop={8} onPress={() => onRemove(bookmark)} style={[styles.markAction, styles.markActionRight]}>
        <Icon name="close" size={14} color={colors.text} />
      </Pressable>
    </View>
  );
}

/**
 * 片源行：文件名 + 来源 · 大小 · 分段 · 修饰词。
 */
function MediaRow({ media, selected, onPress }: { media: MediaFile; selected: boolean; onPress: () => void }) {
  const name = media.remotePath.split('/').pop() ?? media.remotePath;
  const missing = media.status === 'missing';
  const detail = [media.accountName, formatBytes(media.size), media.part ? `第 ${media.part} 段` : null, ...media.mods, missing ? '文件已不存在' : null]
    .filter(Boolean)
    .join(' · ');

  return (
    <Pressable onPress={onPress} disabled={missing} style={[styles.mediaRow, selected && styles.mediaRowOn, missing && { opacity: 0.45 }]}>
      <View style={[styles.radio, selected && styles.radioOn]} />
      <View style={{ flex: 1, gap: 3 }}>
        <Label size={13} weight="500" numberOfLines={1}>
          {name}
        </Label>
        <Label tone="faint" size={12} numberOfLines={1}>
          {detail}
        </Label>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  shots: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  shot: { borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.surfaceRaised },
  moreShots: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', gap: 2, paddingVertical: space.xs },
  viewerNav: { position: 'absolute', top: '50%', marginTop: -24, padding: 8, borderRadius: 999, backgroundColor: colors.scrim },
  viewerCount: { position: 'absolute', bottom: 48, alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999, backgroundColor: colors.scrim },
  viewer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.94)', alignItems: 'center', justifyContent: 'center' },
  viewerImage: { width: '100%', height: '80%' },
  viewerClose: { position: 'absolute', top: 48, right: 20, padding: 8, borderRadius: 999, backgroundColor: colors.scrim },
  heroShade: { backgroundColor: 'rgba(14, 13, 11, 0.35)' },
  heroFade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 120, backgroundColor: colors.bg, opacity: 0.85 },
  head: { flexDirection: 'row', alignItems: 'flex-end', gap: space.lg, paddingHorizontal: space.lg },
  poster: { borderRadius: radius.md, overflow: 'hidden', borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surfaceRaised },
  headText: { flex: 1, gap: space.sm, paddingBottom: space.xs },
  codePlate: { alignSelf: 'flex-start', backgroundColor: colors.accent, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 3 },
  actions: { flexDirection: 'row', gap: space.md, paddingHorizontal: space.lg, marginTop: space.xl },
  favButton: {
    width: 48,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  block: { paddingHorizontal: space.lg, marginTop: space.xl, gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  mediaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  mediaRowOn: { borderColor: colors.accentDeep },
  radio: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: colors.textFaint },
  radioOn: { borderColor: colors.accent, backgroundColor: colors.accent },
  // 横向滚动条抵到屏幕两边，再用内边距把第一张卡推回内容区
  marksScroller: { marginHorizontal: -space.lg },
  marks: { gap: space.sm, paddingHorizontal: space.lg },
  markCard: { width: MARK_WIDTH, height: MARK_HEIGHT, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.surfaceRaised },
  markPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  markTime: { position: 'absolute', left: 4, bottom: 4, paddingHorizontal: 4, paddingVertical: 1, borderRadius: 3, backgroundColor: 'rgba(8, 7, 5, 0.72)' },
  // 角落上的动作：常驻、半透明
  markAction: {
    position: 'absolute',
    top: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8, 7, 5, 0.6)',
  },
  markActionLeft: { left: 4 },
  markActionRight: { right: 4 },
});

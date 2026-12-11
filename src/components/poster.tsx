/**
 * 海报卡与海报网格。没有封面时画一张“场记板”占位：番号大字 + 斜纹。
 */
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { memo } from 'react';
import { FlatList, Pressable, StyleSheet, useWindowDimensions, View, type ListRenderItem } from 'react-native';

import { useImageSource } from '@/api/client';
import type { Facet, ItemCard } from '@/api/library-api';
import { stripCode } from '@/backend/format';
import { colors, POSTER_RATIO, radius, space } from '@/theme';

import { openItemActions } from './item-actions';
import { Display, Icon, Label } from './ui';

/**
 * 远端海报。地址来源由平台决定：App 带鉴权头直连，浏览器走服务端代理。
 */
export function RemoteImage({
  uri,
  accountId,
  fallback,
  style,
  fit = 'cover',
}: {
  uri: string | null;
  accountId: number | null;
  fallback: string;
  style: object;
  /** 封面填满裁切；剧照大图用 contain 保持完整 */
  fit?: 'cover' | 'contain';
}) {
  const source = useImageSource(uri, accountId);

  // 没有地址或还在解析
  if (!source) {
    return <Placeholder text={fallback} style={style} />;
  }

  return <Image source={source} style={style} contentFit={fit} transition={160} recyclingKey={source.uri} cachePolicy="disk" />;
}

/**
 * 场记板占位。
 */
function Placeholder({ text, style }: { text: string; style: object }) {
  return (
    <View style={[style, styles.placeholder]}>
      <View style={styles.placeholderStripe} />
      <Display size={18} tone="dim" numberOfLines={2} style={{ textAlign: 'center', paddingHorizontal: space.sm }}>
        {text}
      </Display>
    </View>
  );
}

/**
 * 单张海报卡：图 + 进度条 + 番号 + 标题。长按弹出操作菜单（收藏 / 归档）。
 */
export const PosterCard = memo(function PosterCard({ item, width }: { item: ItemCard; width: number }) {
  const height = width * POSTER_RATIO;
  const progress = item.durationSec && item.positionSec > 0 ? Math.min(1, item.positionSec / item.durationSec) : 0;
  const title = stripCode(item.title, item.code);

  return (
    <Pressable
      onPress={() => router.push({ pathname: '/item/[id]', params: { id: String(item.id) } })}
      onLongPress={() => openItemActions(item)}
      style={({ pressed }) => [{ width }, pressed && { opacity: 0.8, transform: [{ scale: 0.98 }] }]}>
      <View style={[styles.frame, { width, height }]}>
        {/* 片源全部丢失时不去请求已经不存在的图，直接画番号占位 */}
        <RemoteImage uri={item.available ? item.posterUrl : null} accountId={item.accountId} fallback={item.code} style={StyleSheet.absoluteFill} />
        {item.favorite ? (
          <View style={styles.favorite}>
            <Icon name="favorite" size={14} color={colors.accent} />
          </View>
        ) : null}
        {progress > 0 ? (
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
          </View>
        ) : null}
      </View>
      <Display size={15} style={{ marginTop: space.sm }} numberOfLines={1}>
        {item.code}
      </Display>
      {/* 片源全部丢失时标明原因；否则有标题才占一行（没 NFO 就不占，番号已经显示在上面） */}
      {!item.available ? (
        <Label tone="faint" size={12} numberOfLines={1}>
          文件已不存在
        </Label>
      ) : title ? (
        <Label tone="dim" size={12} numberOfLines={1}>
          {title}
        </Label>
      ) : null}
    </Pressable>
  );
});

/**
 * 分面卡：演员 / 标签 / 合集。
 */
export function FacetCard({ facet, width, round, onPress }: { facet: Facet; width: number; round?: boolean; onPress: () => void }) {
  const size = round ? width : width * POSTER_RATIO;

  return (
    <Pressable onPress={onPress} style={({ pressed }) => [{ width }, pressed && { opacity: 0.8 }]}>
      <View style={[styles.frame, { width, height: size }, round && { borderRadius: width / 2 }]}>
        {round && !facet.posterUrl ? (
          <View style={[StyleSheet.absoluteFill, styles.initial]}>
            <Display size={width * 0.36} tone="accent">
              {facet.name.slice(0, 1)}
            </Display>
          </View>
        ) : (
          <RemoteImage uri={facet.posterUrl} accountId={facet.accountId} fallback={facet.name.slice(0, 12)} style={StyleSheet.absoluteFill} />
        )}
      </View>
      <Label size={13} weight="600" numberOfLines={1} style={{ marginTop: space.sm, textAlign: round ? 'center' : 'left' }}>
        {facet.name}
      </Label>
      <Label tone="faint" size={12} style={{ textAlign: round ? 'center' : 'left' }}>
        {facet.count} 部
      </Label>
    </Pressable>
  );
}

/**
 * 按屏宽算列数与卡宽。
 */
export function useGridLayout(minWidth = 112) {
  const { width } = useWindowDimensions();
  const contentWidth = Math.min(width, 1280) - space.lg * 2;
  const columns = Math.max(3, Math.floor((contentWidth + space.md) / (minWidth + space.md)));
  const cardWidth = Math.floor((contentWidth - space.md * (columns - 1)) / columns);

  return { columns, cardWidth };
}

/**
 * 海报网格（分页加载）。
 */
export function PosterGrid({
  items,
  onEndReached,
  header,
  empty,
  footer,
}: {
  items: ItemCard[];
  onEndReached?: () => void;
  header?: React.ReactElement;
  empty?: React.ReactElement;
  footer?: React.ReactElement;
}) {
  const { columns, cardWidth } = useGridLayout();
  const renderItem: ListRenderItem<ItemCard> = ({ item }) => <PosterCard item={item} width={cardWidth} />;

  return (
    <FlatList
      key={columns}
      data={items}
      numColumns={columns}
      renderItem={renderItem}
      keyExtractor={(item) => String(item.id)}
      columnWrapperStyle={{ gap: space.md, paddingHorizontal: space.lg }}
      contentContainerStyle={{ gap: space.lg, paddingBottom: 120, flexGrow: 1 }}
      onEndReached={onEndReached}
      onEndReachedThreshold={0.6}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      ListFooterComponent={footer}
      removeClippedSubviews
      initialNumToRender={columns * 4}
      windowSize={7}
    />
  );
}

const styles = StyleSheet.create({
  frame: { borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.surfaceRaised },
  placeholder: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceRaised, overflow: 'hidden' },
  placeholderStripe: {
    position: 'absolute',
    top: 10,
    left: -20,
    right: -20,
    height: 14,
    backgroundColor: colors.line,
    transform: [{ rotate: '-8deg' }],
  },
  initial: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.line },
  favorite: { position: 'absolute', top: 6, right: 6, backgroundColor: colors.scrim, borderRadius: 12, padding: 4 },
  progressTrack: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: 'rgba(255,255,255,0.18)' },
  progressFill: { height: 3, backgroundColor: colors.accent },
});
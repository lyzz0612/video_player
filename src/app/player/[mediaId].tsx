/**
 * 全屏播放：expo-video（Android 底层是 Media3 ExoPlayer）+ 自绘 OSD 与手势。
 *
 * 手势：
 *   左半屏上下滑 → 亮度；右半屏上下滑 → 音量；左右横滑 → 进度（拖动只改 HUD，抬手才 seek）
 *   单击 → 显隐 OSD；双击中间 → 暂停 / 继续；长按 → 临时倍速，松手复原
 * 左右边缘留 28dp 不接手势，让给系统返回。
 * 左侧正中常驻半透明的「打点」按钮：记下当前时刻并取一帧截图，不打断播放。上下两个小钮跳到上一个 / 下一个打点。
 */
import * as Brightness from 'expo-brightness';
import { useEventListener } from 'expo';
import { router, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';
import {
  GestureDetector,
  MouseButton,
  useExclusiveGestures,
  useLongPressGesture,
  usePanGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import * as NavigationBar from 'expo-navigation-bar';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Display, EmptyState, Icon, Label } from '@/components/ui';
import { formatClock } from '@/backend/format';
import type { MediaFile } from '@/backend/library';
import { api, notifyLibraryChanged } from '@/api/client';
import { nextMark, previousMark } from '@/player/bookmark-nav';
import { readDuration, seekPlayer, setPlayerRate, setPlayerVolume } from '@/player/commands';
import { captureWithPlayer } from '@/services/frame-capture';
import { RATE_OPTIONS, usePlayerSettings } from '@/services/settings';
import { colors, space } from '@/theme';

const EDGE_GUARD = 28;
const OSD_HIDE_MS = 3500;
const SAVE_EVERY_MS = 10000;

type Source = { uri: string; headers?: Record<string, string>; code: string; media: MediaFile; startAt: number };

export default function PlayerScreen() {
  const { mediaId, itemId, startAt } = useLocalSearchParams<{ mediaId: string; itemId: string; startAt?: string }>();
  const [source, setSource] = useState<Source | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    resolveSource(Number(mediaId), Number(itemId), Number(startAt)).then(setSource, (reason: Error) => setError(reason.message));
  }, [mediaId, itemId, startAt]);

  // 地址解析失败
  if (error) {
    return (
      <View style={styles.screen}>
        <EmptyState icon="error" title="无法播放" hint={error} />
      </View>
    );
  }

  // 解析中
  if (!source) {
    return <View style={styles.screen} />;
  }

  return <Player source={source} itemId={Number(itemId)} />;
}

/**
 * 查媒体文件、拼带鉴权的地址，并取起播位置。
 * 带了起点（从打点跳过来）就用它；否则取续播位置（只有同一片源才续播）。
 */
async function resolveSource(mediaId: number, itemId: number, startAt = Number.NaN): Promise<Source> {
  const media = await api.getMedia(mediaId);
  const item = await api.getItem(itemId);

  // 媒体不存在
  if (!media || !item) {
    throw new Error('片源不存在');
  }

  const resolved = await api.resolveMedia(mediaId);

  // 视频源已删除
  if (!resolved) {
    throw new Error('视频源已删除');
  }

  // 指定的起点优先
  if (Number.isFinite(startAt)) {
    return { uri: resolved.uri, headers: resolved.headers, code: item.code, media, startAt: Math.max(0, startAt) };
  }

  const resume = item.lastMediaId === media.id ? item.positionSec : 0;

  return { uri: resolved.uri, headers: resolved.headers, code: item.code, media, startAt: resume };
}

function Player({ source, itemId }: { source: Source; itemId: number }) {
  const settings = usePlayerSettings();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const player = useVideoPlayer({ uri: source.uri, headers: source.headers, useCaching: true }, (instance) => {
    instance.timeUpdateEventInterval = 0.5;
    instance.keepScreenOnWhilePlaying = true;
  });
  const started = useRef(false);

  // 全屏：进播放页藏状态栏与安卓导航栏，退出时恢复
  useEffect(() => {
    // Web 没有系统栏
    if (Platform.OS === 'web') {
      return;
    }

    if (Platform.OS === 'android') {
      NavigationBar.setVisibilityAsync('hidden').catch(() => undefined);
    }

    return () => {
      if (Platform.OS === 'android') {
        NavigationBar.setVisibilityAsync('visible').catch(() => undefined);
      }
    };
  }, []);

  const [osd, setOsd] = useState(true);
  const [playing, setPlaying] = useState(true);
  const [time, setTime] = useState(source.startAt);
  const [duration, setDuration] = useState(0);
  const [buffering, setBuffering] = useState(true);
  const [failure, setFailure] = useState<string | null>(null);
  const [pickedRate, setPickedRate] = useState<number | null>(null);
  const [hud, setHud] = useState<{ icon: string; text: string; ratio?: number } | null>(null);
  const [scrub, setScrub] = useState<number | null>(null);
  const [rateMenu, setRateMenu] = useState(false);
  // 长按加速中：顶部常驻提示，松手消失
  const [holding, setHolding] = useState(false);
  // 可播之后才允许打点；取帧进行中按钮转圈
  const [ready, setReady] = useState(false);
  const [capturing, setCapturing] = useState(false);
  // 这个片源上的打点时间。只在进页面和本页新打点后重查：进度每 10 秒存一次也会通知库变更，不跟着它查
  const [marksVersion, setMarksVersion] = useState(0);
  const [marks, setMarks] = useState<number[] | null>(null);

  useEffect(() => {
    let cancelled = false;

    api
      .getItem(itemId)
      .then((item) => {
        // 页面已离开
        if (cancelled) {
          return;
        }

        setMarks((item?.bookmarks ?? []).filter((mark) => mark.mediaId === source.media.id).map((mark) => mark.positionSec));
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [itemId, source.media.id, marksVersion]);

  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hudTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSaved = useRef(0);
  // 两个滑动手势各用一份起点，避免同时 onBegin 时互相覆盖
  const seekStart = useRef(0);
  const levelStart = useRef(0);
  const scrubTarget = useRef<number | null>(null);
  const holdingRate = useRef<number | null>(null);
  const durationRef = useRef(0);
  // 用户没手动选过倍速时跟随设置里的默认倍速
  const rate = pickedRate ?? settings.defaultRate;

  /**
   * 写进度到库。时长未知时不写。
   */
  const saveProgress = (position: number) => {
    const total = readDuration(player) || durationRef.current;

    if (!total) {
      return;
    }

    api
      .saveProgress(itemId, source.media.id, position, total)
      .then(notifyLibraryChanged)
      .catch(() => undefined);
  };

  //region 播放器事件

  useEffect(() => {
    setPlayerRate(player, rate);
  }, [player, rate]);

  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    const total = readDuration(player);

    durationRef.current = total || durationRef.current;
    setTime(currentTime);
    setDuration(total);

    // 定期保存进度
    if (Date.now() - lastSaved.current > SAVE_EVERY_MS) {
      lastSaved.current = Date.now();
      saveProgress(currentTime);
    }
  });

  useEventListener(player, 'playingChange', ({ isPlaying }) => setPlaying(isPlaying));

  useEventListener(player, 'statusChange', ({ status, error: playerError }) => {
    setBuffering(status === 'loading');

    // 首次可播时跳到续播位置再开始。不放在 useVideoPlayer 的 setup 里：
    // Web 上 setup 执行时 <video> 还没挂载，play() 与 currentTime 都不生效。
    if (status === 'readyToPlay' && !started.current) {
      started.current = true;
      setReady(true);

      if (source.startAt > 0) {
        seekPlayer(player, source.startAt);
      }

      player.play();
    }

    // 解码或网络失败
    if (status === 'error') {
      setFailure(describePlaybackError(playerError?.message));
    }
  });

  useEventListener(player, 'playToEnd', () => saveProgress(readDuration(player)));

  useEffect(() => {
    // Web 的 <video> 加载失败时 expo-video 不一定发 error 状态，20 秒没起播就提示
    if (Platform.OS !== 'web') {
      return;
    }

    const timer = setTimeout(() => {
      if (!player.playing && readDuration(player) === 0) {
        setFailure(describePlaybackError(undefined));
      }
    }, 20000);

    return () => clearTimeout(timer);
  }, [player, source]);

  useEffect(() => {
    // 首次进入几秒后自动收起 OSD
    hideTimer.current = setTimeout(() => setOsd(false), OSD_HIDE_MS);

    return () => {
      // 退出时保存进度、清理计时器、恢复系统亮度
      saveProgress(player.currentTime);

      if (hideTimer.current) {
        clearTimeout(hideTimer.current);
      }

      if (Platform.OS !== 'web') {
        Brightness.restoreSystemBrightnessAsync().catch(() => undefined);
      }
    };
    // 只在挂载 / 卸载时执行
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  //endregion

  //region OSD

  /**
   * 显示 OSD 并在几秒后自动隐藏。
   */
  const revealOsd = () => {
    setOsd(true);

    if (hideTimer.current) {
      clearTimeout(hideTimer.current);
    }

    hideTimer.current = setTimeout(() => setOsd(false), OSD_HIDE_MS);
  };

  /**
   * 短暂显示中央提示。
   */
  const flashHud = (icon: string, text: string, ratio?: number, durationMs = 700) => {
    setHud({ icon, text, ratio });

    if (hudTimer.current) {
      clearTimeout(hudTimer.current);
    }

    hudTimer.current = setTimeout(() => setHud(null), durationMs);
  };

  const togglePlay = () => {
    // 播放中则暂停并常显 OSD
    if (player.playing) {
      player.pause();
      setOsd(true);
    } else {
      player.play();
      revealOsd();
    }
  };

  const changeRate = (value: number) => {
    setPickedRate(value);
    setRateMenu(false);
    flashHud('speed', `${value}x`);
  };

  /**
   * 打点：先记下时间，再取截图。截图失败不影响打点，回详情页可以重试。
   */
  const addBookmark = async () => {
    let added: Awaited<ReturnType<typeof api.addBookmark>>;

    try {
      added = await api.addBookmark(itemId, source.media.id, player.currentTime);
    } catch {
      flashHud('error', '打点失败', undefined, 1500);

      return;
    }

    notifyLibraryChanged();
    setMarksVersion((version) => version + 1);

    // 几秒内已有打点：不新建，也不用再取帧
    if (!added.created) {
      flashHud('bookmark_added', `已有打点 ${formatClock(added.positionSec)}`);

      return;
    }

    const label = `已标记 ${formatClock(added.positionSec)}`;

    flashHud('bookmark_added', label);
    setCapturing(true);

    const outcome = await captureWithPlayer(player, { id: added.id, mediaId: source.media.id, positionSec: added.positionSec });

    setCapturing(false);

    // 截图没取到：打点还在，详情页可以重试
    if (outcome.status === 'failed') {
      flashHud('bookmark_added', `${label}，截图失败，可在详情页重试`, undefined, 2600);
    } else if (outcome.status === 'busy') {
      flashHud('bookmark_added', `${label}，截图稍后可在详情页补`, undefined, 2600);
    }
  };

  /**
   * 跳到上一个 / 下一个打点的时间。前后没有了就不动。
   */
  const jumpToMark = (direction: 'previous' | 'next') => {
    const target = direction === 'previous' ? previousMark(marks ?? [], player.currentTime) : nextMark(marks ?? [], player.currentTime);

    // 那一侧没有打点
    if (target == null) {
      return;
    }

    setTime(seekPlayer(player, target));
    flashHud(direction === 'previous' ? 'keyboard_arrow_up' : 'keyboard_arrow_down', `打点 ${formatClock(target)}`);
  };

  //endregion

  //region 手势

  const inGuard = (x: number) => x < EDGE_GUARD || x > width - EDGE_GUARD;

  const tap = useTapGesture({
    runOnJS: true,
    maxDuration: 250,
    onDeactivate: () => {
      // 显示中则收起，否则显示并计时自动收起
      if (osd) {
        setOsd(false);
      } else {
        revealOsd();
      }
    },
  });

  const doubleTap = useTapGesture({
    runOnJS: true,
    numberOfTaps: 2,
    onDeactivate: (event) => {
      // 只认中间三分之一
      if (event.x > width / 3 && event.x < (width * 2) / 3) {
        togglePlay();
      }
    },
  });

  const hold = useLongPressGesture({
    runOnJS: true,
    minDuration: 450,
    // 真机手指按住会轻微抖动，默认 10 太严，容易判失败
    maxDistance: 28,
    onActivate: () => {
      holdingRate.current = rate;
      setPlayerRate(player, settings.holdRate);
      setHolding(true);
    },
    onFinalize: () => {
      // 松手复原
      if (holdingRate.current != null) {
        setPlayerRate(player, holdingRate.current);
        holdingRate.current = null;
      }

      setHolding(false);
    },
  });

  const horizontal = usePanGesture({
    runOnJS: true,
    mouseButton: MouseButton.LEFT,
    activeOffsetX: [-14, 14],
    failOffsetY: [-20, 20],
    onBegin: () => {
      seekStart.current = player.currentTime;
      scrubTarget.current = null;
    },
    onUpdate: (event) => {
      // 边缘留给系统返回
      if (inGuard(event.absoluteX - event.translationX)) {
        return;
      }

      const total = readDuration(player);
      const delta = (event.translationX / width) * settings.swipeFullWidthSec;
      const target = Math.max(0, Math.min(total || Number.MAX_SAFE_INTEGER, seekStart.current + delta));

      scrubTarget.current = target;
      setScrub(target);
      setHud({ icon: delta >= 0 ? 'forward_10' : 'replay_10', text: `${formatClock(target)} / ${formatClock(total)}`, ratio: total ? target / total : 0 });
    },
    onFinalize: () => {
      // 抬手才 seek，拖动过程不发请求
      if (scrubTarget.current != null) {
        setTime(seekPlayer(player, scrubTarget.current));
        scrubTarget.current = null;
      }

      setScrub(null);
      setHud(null);
    },
  });

  const vertical = usePanGesture({
    runOnJS: true,
    mouseButton: MouseButton.LEFT,
    activeOffsetY: [-14, 14],
    failOffsetX: [-20, 20],
    onBegin: (event) => {
      const left = event.x < width / 2;

      // 亮度要异步读，读到之前先不响应（-1）
      levelStart.current = left ? -1 : player.volume;

      if (left && Platform.OS !== 'web') {
        Brightness.getBrightnessAsync().then((value) => {
          levelStart.current = value;
        });
      }
    },
    onUpdate: (event) => {
      const startX = event.absoluteX - event.translationX;

      // 边缘留给系统返回；亮度还没读到
      if (inGuard(startX) || levelStart.current < 0) {
        return;
      }

      const next = Math.max(0, Math.min(1, levelStart.current - event.translationY / (height * 0.8)));

      // 左半屏亮度，右半屏音量
      if (startX < width / 2) {
        if (Platform.OS !== 'web') {
          Brightness.setBrightnessAsync(next).catch(() => undefined);
        }

        setHud({ icon: 'brightness_6', text: `亮度 ${Math.round(next * 100)}%`, ratio: next });
      } else {
        setPlayerVolume(player, next);
        setHud({ icon: 'volume_up', text: `音量 ${Math.round(next * 100)}%`, ratio: next });
      }
    },
    onFinalize: () => setHud(null),
  });

  // 长按和滑动放在「同时」里：滑动是 exclusive 组，长按若也进 exclusive 会被滑动手势的
// BEGAN 状态挡住，永远等不到 500ms 激活
  const taps = useExclusiveGestures(doubleTap, tap);
  const drag = useExclusiveGestures(horizontal, vertical);
  const gestures = useSimultaneousGestures(drag, hold, taps);

  //endregion

  const shownTime = scrub ?? time;
  const ratio = duration > 0 ? shownTime / duration : 0;

  return (
    <View style={styles.screen}>
      <StatusBar hidden />
      <VideoView
        player={player}
        style={[StyleSheet.absoluteFill, styles.video]}
        nativeControls={false}
        contentFit="contain"
        pointerEvents="none"
      />

      <GestureDetector gesture={gestures} userSelect="none" touchAction="none">
        <View style={StyleSheet.absoluteFill} collapsable={false} />
      </GestureDetector>

      {/* 常驻打点按钮：压在手势层之上，自己吃掉点击，所以不会连带触发单击 / 双击 */}
      {ready && !failure ? (
        <Pressable
          accessibilityLabel="打点"
          accessibilityRole="button"
          disabled={capturing}
          onPress={() => void addBookmark()}
          style={({ pressed }) => [styles.markButton, osd && styles.markButtonAwake, pressed && { opacity: 0.9 }]}>
          {capturing ? <ActivityIndicator size="small" color={colors.text} /> : <Icon name="bookmark_add" size={22} />}
        </Pressable>
      ) : null}

      {/* 打点按钮上下：跳到上一个 / 下一个打点。这个片源有打点才出现；那一侧没有了就变淡、点不动 */}
      {ready && !failure && marks && marks.length > 0 ? (
        <>
          <MarkJump direction="previous" awake={osd} enabled={previousMark(marks, time) != null} onPress={() => jumpToMark('previous')} />
          <MarkJump direction="next" awake={osd} enabled={nextMark(marks, time) != null} onPress={() => jumpToMark('next')} />
        </>
      ) : null}

      {buffering && !failure ? (
        <View pointerEvents="none" style={styles.center}>
          <View style={styles.spinner}>
            <Label tone="dim" size={13}>
              缓冲中…
            </Label>
          </View>
        </View>
      ) : null}

      {holding ? (
        <View pointerEvents="none" style={[styles.holdPill, { top: Math.max(insets.top, space.sm) + 52 }]}>
          <Icon name="fast_forward" size={18} color={colors.accentInk} />
          <Display size={16} style={{ color: colors.accentInk }}>
            {settings.holdRate}x 加速中
          </Display>
        </View>
      ) : null}

      {hud ? (
        <View pointerEvents="none" style={styles.center}>
          <View style={styles.hud}>
            <Icon name={hud.icon} size={28} color={colors.accent} />
            <Display size={22}>{hud.text}</Display>
            {hud.ratio != null ? (
              <View style={styles.hudTrack}>
                <View style={[styles.hudFill, { width: `${hud.ratio * 100}%` }]} />
              </View>
            ) : null}
          </View>
        </View>
      ) : null}

      {failure ? (
        <View style={[StyleSheet.absoluteFill, styles.failure]}>
          <EmptyState icon="error" title="播放失败" hint={failure} />
          <Pressable onPress={() => router.back()} style={styles.failureBack}>
            <Label tone="accent" weight="600">
              返回
            </Label>
          </Pressable>
        </View>
      ) : null}

      {osd && !failure ? (
        <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
          <View style={[styles.topBar, { paddingTop: Math.max(insets.top, space.sm) }]}>
            <Pressable onPress={() => router.back()} hitSlop={14} accessibilityLabel="返回">
              <Icon name="arrow_back" size={26} />
            </Pressable>
            <Display size={17} numberOfLines={1} style={{ flex: 1 }}>
              {source.code}
            </Display>
          </View>

          <View style={{ flex: 1 }} pointerEvents="box-none" />

          <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, space.sm) }]}>
            <Pressable onPress={togglePlay} hitSlop={12} style={styles.playButton} accessibilityLabel={playing ? '暂停' : '播放'}>
              <Icon name={playing ? 'pause' : 'play_arrow'} size={26} color={colors.accentInk} />
            </Pressable>
            <Display size={13} medium style={styles.timeLabel}>
              {formatClock(shownTime)}
            </Display>
            <SeekBar
              ratio={ratio}
              buffered={duration > 0 ? player.bufferedPosition / duration : 0}
              onSeek={(value) => {
                setTime(seekPlayer(player, value * duration));
                revealOsd();
              }}
            />
            <Display size={13} medium tone="dim" style={styles.timeLabel}>
              {formatClock(duration)}
            </Display>
            <Pressable onPress={() => setRateMenu((open) => !open)} style={styles.rateButton}>
              <Display size={13}>{holding ? settings.holdRate : rate}x</Display>
            </Pressable>
          </View>

          {rateMenu ? (
            <View style={styles.rateMenu}>
              {RATE_OPTIONS.map((value) => (
                <Pressable key={value} onPress={() => changeRate(value)} style={[styles.rateItem, value === rate && styles.rateItemOn]}>
                  <Display size={16} style={{ color: value === rate ? colors.accentInk : colors.text }}>
                    {value}x
                  </Display>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * 打点按钮上方 / 下方的小圆钮：跳到上一个 / 下一个打点。和打点按钮一样压在手势层之上。
 */
function MarkJump({ direction, awake, enabled, onPress }: { direction: 'previous' | 'next'; awake: boolean; enabled: boolean; onPress: () => void }) {
  const previous = direction === 'previous';

  return (
    <Pressable
      accessibilityLabel={previous ? '上一个打点' : '下一个打点'}
      accessibilityRole="button"
      accessibilityState={{ disabled: !enabled }}
      disabled={!enabled}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [
        styles.markJump,
        previous ? styles.markJumpPrevious : styles.markJumpNext,
        awake && styles.markButtonAwake,
        !enabled && { opacity: 0.25 },
        pressed && { opacity: 0.9 },
      ]}>
      <Icon name={previous ? 'keyboard_arrow_up' : 'keyboard_arrow_down'} size={22} />
    </Pressable>
  );
}

/**
 * 播放失败的提示。浏览器的 <video> 不能带鉴权头，这是网页调试时最常见的原因。
 */
function describePlaybackError(message: string | undefined): string {
  return message ?? '可能是编码不受支持或网络中断';
}

/**
 * 进度条：点按跳转。
 *
 * Web 上事件里不一定有 locationX（RN Web 的合成事件字段不同），
 * 所以退化用 pageX 减去控件左边距；两边都拿不到就不跳，避免 currentTime = NaN。
 */
function SeekBar({ ratio, buffered, onSeek }: { ratio: number; buffered: number; onSeek: (ratio: number) => void }) {
  const ref = useRef<React.ComponentRef<typeof View> | null>(null);
  const bounds = useRef({ width: 1, x: 0 });

  /**
   * 量控件位置（放进屏坐标，和 pageX 同一坐标系）。
   */
  const measure = () => {
    ref.current?.measureInWindow((x: number, _y: number, width: number) => {
      bounds.current = { width: width || 1, x };
    });
  };

  const handlePress = (event: GestureResponderEvent) => {
    const { locationX, pageX } = event.nativeEvent;
    const local = Number.isFinite(locationX) ? locationX : pageX - bounds.current.x;

    // 取不到坐标就不跳
    if (!Number.isFinite(local)) {
      return;
    }

    onSeek(Math.max(0, Math.min(1, local / bounds.current.width)));
  };

  return (
    <View ref={ref} style={styles.seekHit} onLayout={measure}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onLayout={measure}
        onPress={handlePress}
        hitSlop={{ top: 12, bottom: 12, left: 4, right: 4 }}>
        <View style={styles.seekTrack}>
          <View style={[styles.seekBuffered, { width: `${Math.min(1, buffered) * 100}%` }]} />
          <View style={[styles.seekFill, { width: `${ratio * 100}%` }]} />
        </View>
        <View style={[styles.seekThumb, { left: `${ratio * 100}%` }]} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  // <video> 是替换元素：只给 inset 时浏览器按内在尺寸（如 1280x720）排版，必须给宽高
  video: { width: '100%', height: '100%' },
  center: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  spinner: { paddingHorizontal: space.lg, paddingVertical: space.sm, borderRadius: 999, backgroundColor: colors.scrim },
  hud: { minWidth: 180, alignItems: 'center', gap: space.sm, padding: space.lg, borderRadius: 14, backgroundColor: colors.scrim },
  hudTrack: { width: 140, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)' },
  hudFill: { height: 3, borderRadius: 2, backgroundColor: colors.accent },
  failure: { backgroundColor: '#000', justifyContent: 'center' },
  failureBack: { alignSelf: 'center', padding: space.lg },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingHorizontal: space.xl, paddingVertical: space.md, backgroundColor: 'rgba(0,0,0,0.45)' },
  timeLabel: { minWidth: 38, textAlign: 'center' },
  holdPill: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.accent,
  },
  playButton: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  bottomBar: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.sm, backgroundColor: 'rgba(0,0,0,0.45)' },
  seekHit: { flex: 1, height: 20, justifyContent: 'center' },
  seekTrack: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.18)', overflow: 'hidden' },
  seekBuffered: { position: 'absolute', top: 0, bottom: 0, left: 0, backgroundColor: 'rgba(255,255,255,0.3)' },
  seekFill: { position: 'absolute', top: 0, bottom: 0, left: 0, backgroundColor: colors.accent },
  seekThumb: { position: 'absolute', top: 3, width: 14, height: 14, marginLeft: -7, borderRadius: 7, backgroundColor: colors.accent },
  rateButton: { paddingHorizontal: space.md, paddingVertical: 4, borderRadius: 6, borderWidth: 1, borderColor: colors.line },
  rateMenu: {
    position: 'absolute',
    right: space.xl,
    bottom: 72,
    padding: space.sm,
    gap: 2,
    borderRadius: 10,
    backgroundColor: 'rgba(20,18,14,0.95)',
    borderWidth: 1,
    borderColor: colors.line,
  },
  rateItem: { paddingHorizontal: space.xl, paddingVertical: space.sm, borderRadius: 6 },
  rateItemOn: { backgroundColor: colors.accent },
  // 左侧正中的常驻打点按钮：OSD 收起时更淡，显示时变实。离左边缘留一点，不进系统返回区
  markButton: {
    position: 'absolute',
    left: space.lg,
    top: '50%',
    marginTop: -22,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8, 7, 5, 0.55)',
    borderWidth: 1,
    borderColor: colors.line,
    opacity: 0.6,
  },
  markButtonAwake: { opacity: 1 },
  // 上 / 下一个打点：比打点按钮小一圈，和它居中对齐，上下各隔 8
  markJump: {
    position: 'absolute',
    left: space.lg + 4,
    top: '50%',
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8, 7, 5, 0.55)',
    borderWidth: 1,
    borderColor: colors.line,
    opacity: 0.6,
  },
  markJumpPrevious: { marginTop: -22 - 8 - 36 },
  markJumpNext: { marginTop: 22 + 8 },
});

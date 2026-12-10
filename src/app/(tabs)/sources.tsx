/**
 * 视频源页：列出 WebDAV / Jellyfin 配置，显示作品数、上次扫描、状态，可扫描与编辑。
 */
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Display, EmptyState, Icon, Label } from '@/components/ui';
import { formatRelative } from '@/core/format';
import type { Account } from '@/core/library';
import { cancelScan, startScan, useLibraryQuery, useScanState } from '@/services/library-store';
import { colors, radius, space } from '@/theme';

export default function SourcesScreen() {
  const { data: accounts } = useLibraryQuery((library) => library.listAccounts(), []);
  const addSource = () => router.push({ pathname: '/source/[id]', params: { id: 'new' } });

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={styles.header}>
        <Display size={28}>视频源</Display>
        <View style={{ flex: 1 }} />
        {accounts && accounts.length > 0 ? <Button label="添加" icon="add" variant="ghost" onPress={addSource} /> : null}
      </View>
      {accounts && accounts.length === 0 ? (
        <EmptyState
          icon="dns"
          title="还没有视频源"
          hint="支持 WebDAV（群晖、Alist、Nextcloud 等）。扫描时读取视频旁边的 NFO 与封面，建立本地媒体库"
          action={<Button label="添加视频源" icon="add" onPress={addSource} />}
        />
      ) : (
        <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: 120 }}>
          {(accounts ?? []).map((account) => (
            <SourceRow key={account.id} account={account} />
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

/**
 * 单个视频源卡片。
 */
function SourceRow({ account }: { account: Account }) {
  const scan = useScanState();
  const scanning = scan?.accountId === account.id;
  const busyElsewhere = scan != null && !scanning;
  const host = safeHost(account.baseUrl);

  return (
    <Pressable
      onPress={() => router.push({ pathname: '/source/[id]', params: { id: String(account.id) } })}
      style={({ pressed }) => [styles.card, pressed && { backgroundColor: colors.surfaceRaised }]}>
      <View style={styles.cardTop}>
        <View style={styles.kindBadge}>
          <Display size={12} style={{ color: colors.accentInk }}>
            {account.kind === 'webdav' ? 'WEBDAV' : 'JELLYFIN'}
          </Display>
        </View>
        <Label size={16} weight="600" numberOfLines={1} style={{ flex: 1 }}>
          {account.name}
        </Label>
        <Icon name="chevron_right" color={colors.textFaint} />
      </View>

      <Label tone="faint" size={12} numberOfLines={1}>
        {host} · {account.roots.join('  ')}
      </Label>

      <View style={styles.stats}>
        <Stat label="作品" value={String(account.itemCount)} />
        <Stat label="上次扫描" value={formatRelative(account.lastScanAt)} />
        <Stat label="状态" value={scanning ? '扫描中' : account.lastError ? '有错误' : account.lastScanAt ? '正常' : '未扫描'} tone={account.lastError && !scanning ? 'danger' : undefined} />
      </View>

      {scanning ? (
        <View style={styles.progress}>
          <Label size={12} tone="dim" numberOfLines={1}>
            目录 {scan.progress.dirs} · 文件 {scan.progress.files} · 新增 {scan.progress.added} · 未识别 {scan.progress.unmatched.length}
          </Label>
          <Label size={11} tone="faint" numberOfLines={1}>
            {scan.progress.currentDir}
          </Label>
        </View>
      ) : account.lastError ? (
        <Label size={12} tone="danger" numberOfLines={3}>
          {account.lastError}
        </Label>
      ) : null}

      <View style={styles.cardActions}>
        {scanning ? (
          <Button label="取消扫描" variant="ghost" icon="close" onPress={cancelScan} />
        ) : (
          <Button label="扫描" variant="ghost" icon="refresh" disabled={busyElsewhere} onPress={() => startScan(account.id).catch(() => undefined)} />
        )}
      </View>
    </Pressable>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'danger' }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Label tone="faint" size={11}>
        {label}
      </Label>
      <Display size={18} tone={tone}>
        {value}
      </Display>
    </View>
  );
}

function safeHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    // 地址异常时原样显示
    return url;
  }
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.sm },
  card: { padding: space.lg, gap: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  kindBadge: { backgroundColor: colors.accent, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 3 },
  stats: { flexDirection: 'row', gap: space.md, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: colors.line },
  progress: { gap: 2 },
  cardActions: { flexDirection: 'row', justifyContent: 'flex-end' },
});

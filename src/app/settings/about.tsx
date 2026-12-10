/**
 * 设置 → 关于：版本信息与检查更新。
 */
import { Stack } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Button, Card, Display, Label } from '@/components/ui';
import { formatBytes, UPDATE_MANIFEST_URL, type UpdateManifest } from '@/backend/update';
import { checkForUpdate, downloadUpdate, getCurrentVersionCode, getCurrentVersionName, installUpdate, UPDATE_SUPPORTED } from '@/services/updater';
import { colors, space } from '@/theme';

export default function AboutScreen() {
  return (
    <>
      <Stack.Screen options={{ title: '关于' }} />
      <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={styles.body}>
        <View style={styles.brand}>
          <Display size={40}>片库</Display>
          <Label tone="dim">{getCurrentVersionCode() ? `${getCurrentVersionName()}（${getCurrentVersionCode()}）` : '开发版'}</Label>
        </View>
        <UpdateCard />
        <Card>
          <Row label="元数据" value="以本地库为准" />
          <Row label="播放" value="直连视频源" />
          <Row label="更新地址" value={new URL(UPDATE_MANIFEST_URL).host} />
        </Card>
      </ScrollView>
    </>
  );
}

type UpdateState =
  | { step: 'idle' }
  | { step: 'checking' }
  | { step: 'latest' }
  | { step: 'available'; manifest: UpdateManifest }
  | { step: 'downloading'; manifest: UpdateManifest; ratio: number }
  | { step: 'ready'; manifest: UpdateManifest }
  | { step: 'error'; message: string };

/**
 * 检查更新：检查 → 下载（可取消）→ 校验 → 拉起安装器。
 */
function UpdateCard() {
  const [state, setState] = useState<UpdateState>({ step: 'idle' });
  const controller = useRef<AbortController | null>(null);
  const file = useRef<Awaited<ReturnType<typeof downloadUpdate>> | null>(null);

  const check = async () => {
    setState({ step: 'checking' });

    try {
      const manifest = await checkForUpdate();

      setState(manifest ? { step: 'available', manifest } : { step: 'latest' });
    } catch (error) {
      setState({ step: 'error', message: (error as Error).message });
    }
  };

  const download = async (manifest: UpdateManifest) => {
    controller.current = new AbortController();
    setState({ step: 'downloading', manifest, ratio: 0 });

    try {
      file.current = await downloadUpdate(manifest, (ratio) => setState({ step: 'downloading', manifest, ratio }), controller.current.signal);
      setState({ step: 'ready', manifest });
      await installUpdate(file.current);
    } catch (error) {
      setState({ step: 'error', message: (error as Error).message });
    }
  };

  // 非 Android 不提供应用内更新
  if (!UPDATE_SUPPORTED) {
    return (
      <Card>
        <Display size={18}>检查更新</Display>
        <Label tone="dim">应用内更新只在 Android 安装包里可用。</Label>
      </Card>
    );
  }

  return (
    <Card>
      <Display size={18}>检查更新</Display>

      {state.step === 'latest' ? <Label tone="dim">已是最新版本</Label> : null}
      {state.step === 'error' ? <Label tone="danger">{state.message}</Label> : null}
      {'manifest' in state ? (
        <View style={{ gap: 4 }}>
          <Label weight="600">
            新版本 {state.manifest.versionName} · {formatBytes(state.manifest.size)}
          </Label>
          {state.manifest.notes ? (
            <Label tone="dim" size={13} style={{ lineHeight: 19 }}>
              {state.manifest.notes}
            </Label>
          ) : null}
        </View>
      ) : null}
      {state.step === 'downloading' ? (
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${state.ratio * 100}%` }]} />
        </View>
      ) : null}

      <View style={styles.actions}>
        {state.step === 'available' ? (
          <Button label="下载并安装" icon="system_update" onPress={() => download(state.manifest)} />
        ) : state.step === 'downloading' ? (
          <Button label={`下载中 ${Math.round(state.ratio * 100)}%`} variant="ghost" icon="close" onPress={() => controller.current?.abort()} />
        ) : state.step === 'ready' ? (
          <Button label="安装" icon="system_update" onPress={() => file.current && installUpdate(file.current)} />
        ) : (
          <Button label="检查更新" variant="ghost" icon="sync" busy={state.step === 'checking'} onPress={check} />
        )}
      </View>
      {state.step === 'ready' ? (
        <Label tone="faint" size={12}>
          首次安装需要在系统设置里允许本应用“安装未知应用”。
        </Label>
      ) : null}
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Label tone="dim">{label}</Label>
      <Label>{value}</Label>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: space.lg, gap: space.lg, paddingBottom: 64, maxWidth: 720, width: '100%', alignSelf: 'center' },
  brand: { alignItems: 'center', gap: space.xs, paddingVertical: space.xl },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md },
  actions: { flexDirection: 'row', gap: space.md },
  track: { height: 4, borderRadius: 2, backgroundColor: colors.line, overflow: 'hidden' },
  fill: { height: 4, backgroundColor: colors.accent },
});

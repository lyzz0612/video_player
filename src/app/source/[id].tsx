/**
 * 新增 / 编辑视频源。id = new 为新增。
 * 本期只接 WebDAV；Jellyfin 入口可选但标注“下一步”。
 */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { Button, Card, Chip, Display, Label } from '@/components/ui';
import type { Account } from '@/core/library';
import { DavClient, DavError } from '@/core/webdav';
import { loadSecret, saveSecret } from '@/services/credentials';
import { forgetClient, getLibrary, notifyLibraryChanged, startScan } from '@/services/library-store';
import { colors, fonts, radius, space } from '@/theme';

type Form = { kind: Account['kind']; name: string; baseUrl: string; username: string; password: string; roots: string };

const EMPTY: Form = { kind: 'webdav', name: '', baseUrl: '', username: '', password: '', roots: '/' };

export default function SourceEditor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const [form, setForm] = useState<Form>(EMPTY);
  const [test, setTest] = useState<{ state: 'idle' | 'running' | 'ok' | 'fail'; message?: string }>({ state: 'idle' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // 编辑：回填已有配置
    if (!isNew) {
      getLibrary().then(async (library) => {
        const account = await library.getAccount(Number(id));

        if (account) {
          setForm({
            kind: account.kind,
            name: account.name,
            baseUrl: account.baseUrl,
            username: account.username,
            password: await loadSecret(account.id),
            roots: account.roots.join('\n'),
          });
        }
      });
    }
  }, [id, isNew]);

  const update = (patch: Partial<Form>) => {
    setForm((previous) => ({ ...previous, ...patch }));
    setTest({ state: 'idle' });
  };

  const validation = validate(form);

  const runTest = async () => {
    setTest({ state: 'running' });

    try {
      const client = new DavClient(form.baseUrl.trim(), { username: form.username, password: form.password });
      const roots = parseRoots(form.roots);
      const counts = await Promise.all(roots.map((root) => client.testConnection(root)));

      setTest({ state: 'ok', message: `连接成功，扫描根下共 ${counts.reduce((sum, count) => sum + count, 0)} 项` });
    } catch (error) {
      setTest({ state: 'fail', message: describeError(error) });
    }
  };

  const save = async (scanAfter: boolean) => {
    setSaving(true);

    try {
      const library = await getLibrary();
      const accountId = await library.saveAccount({
        id: isNew ? undefined : Number(id),
        kind: form.kind,
        name: form.name.trim() || new URL(form.baseUrl.trim()).host,
        baseUrl: form.baseUrl.trim().replace(/\/+$/, ''),
        username: form.username.trim(),
        roots: parseRoots(form.roots),
      });

      await saveSecret(accountId, form.password);
      forgetClient(accountId);
      notifyLibraryChanged();
      router.back();

      // 保存后立即扫描（后台进行，进度在视频页与视频源页显示）
      if (scanAfter) {
        startScan(accountId).catch(() => undefined);
      }
    } finally {
      setSaving(false);
    }
  };

  const remove = () => {
    const confirmDelete = async () => {
      const library = await getLibrary();

      await library.deleteAccount(Number(id));
      await saveSecret(Number(id), '');
      forgetClient(Number(id));
      notifyLibraryChanged();
      router.back();
    };

    // Web 没有原生 Alert 按钮
    if (Platform.OS === 'web') {
      if (globalThis.confirm?.('删除视频源会移除它扫描出的作品（收藏与进度一并删除）。确定删除？')) {
        confirmDelete();
      }

      return;
    }

    Alert.alert('删除视频源', '会移除它扫描出的作品，只属于这个视频源的收藏与进度一并删除。', [
      { text: '取消', style: 'cancel' },
      { text: '删除', style: 'destructive', onPress: confirmDelete },
    ]);
  };

  return (
    <>
      <Stack.Screen options={{ title: isNew ? '添加视频源' : '编辑视频源' }} />
      <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={styles.kindRow}>
          <Chip label="WebDAV" active={form.kind === 'webdav'} onPress={() => update({ kind: 'webdav' })} />
          <Chip label="Jellyfin（下一步）" active={form.kind === 'jellyfin'} onPress={() => update({ kind: 'jellyfin' })} />
        </View>

        {form.kind === 'jellyfin' ? (
          <Card>
            <Label tone="dim" style={{ lineHeight: 20 }}>
              Jellyfin 导入在下一个里程碑接入：会把 Jellyfin 的作品、演员、合集与收藏导进本地库，番号相同的作品与 WebDAV 合并成多个片源。
            </Label>
          </Card>
        ) : (
          <>
            <Field label="名称" value={form.name} onChange={(name) => update({ name })} placeholder="可留空，默认取主机名" />
            <Field
              label="地址"
              value={form.baseUrl}
              onChange={(baseUrl) => update({ baseUrl })}
              placeholder="https://nas.local:5006/dav"
              keyboard="url"
              error={form.baseUrl ? validation.baseUrl : undefined}
            />
            <Field label="用户名" value={form.username} onChange={(username) => update({ username })} />
            <Field label="密码" value={form.password} onChange={(password) => update({ password })} secure hint="只保存在系统安全存储里，不写入数据库" />
            <Field
              label="扫描根目录"
              value={form.roots}
              onChange={(roots) => update({ roots })}
              placeholder="/"
              multiline
              hint="一行一个远端路径，例如 /影片。留空表示整个站点"
            />

            {test.state !== 'idle' ? (
              <View style={[styles.testBox, test.state === 'fail' && { borderColor: colors.danger }, test.state === 'ok' && { borderColor: colors.ok }]}>
                <Label size={13} tone={test.state === 'fail' ? 'danger' : 'dim'}>
                  {test.state === 'running' ? '正在连接…' : test.message}
                </Label>
              </View>
            ) : null}

            <View style={styles.buttons}>
              <Button label="测试连接" variant="ghost" icon="sync" onPress={runTest} busy={test.state === 'running'} disabled={!validation.ok} />
              <Button label={isNew ? '保存并扫描' : '保存'} icon="check" onPress={() => save(isNew)} busy={saving} disabled={!validation.ok} />
              {!isNew ? <Button label="保存并重新扫描" variant="ghost" icon="refresh" onPress={() => save(true)} disabled={!validation.ok || saving} /> : null}
            </View>

            {!isNew ? (
              <View style={{ marginTop: space.xl }}>
                <Button label="删除视频源" variant="danger" icon="delete" onPress={remove} />
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </>
  );
}

/**
 * 表单项。
 */
function Field({
  label,
  value,
  onChange,
  placeholder,
  secure,
  multiline,
  hint,
  error,
  keyboard,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  secure?: boolean;
  multiline?: boolean;
  hint?: string;
  error?: string;
  keyboard?: 'url';
}) {
  return (
    <View style={{ gap: 6 }}>
      <Display size={15} tone="dim">
        {label}
      </Display>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.textFaint}
        secureTextEntry={secure}
        multiline={multiline}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType={keyboard === 'url' ? 'url' : 'default'}
        style={[styles.input, multiline && { minHeight: 72, textAlignVertical: 'top', paddingTop: 10 }, error && { borderColor: colors.danger }]}
      />
      {error ? (
        <Label size={12} tone="danger">
          {error}
        </Label>
      ) : hint ? (
        <Label size={12} tone="faint">
          {hint}
        </Label>
      ) : null}
    </View>
  );
}

/**
 * 校验表单。
 */
function validate(form: Form): { ok: boolean; baseUrl?: string } {
  try {
    const url = new URL(form.baseUrl.trim());

    // 只接受 http / https
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return { ok: false, baseUrl: '地址需以 http:// 或 https:// 开头' };
    }

    return { ok: true };
  } catch {
    // 地址无法解析
    return { ok: false, baseUrl: '地址格式不正确' };
  }
}

function parseRoots(text: string): string[] {
  const roots = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => (line.startsWith('/') ? line : `/${line}`));

  return roots.length > 0 ? roots : ['/'];
}

/**
 * 把连接错误翻译成可操作的提示。
 */
function describeError(error: unknown): string {
  // HTTP 状态错误
  if (error instanceof DavError) {
    const hints: Record<number, string> = {
      401: '用户名或密码错误（401）',
      403: '没有访问该目录的权限（403）',
      404: '目录不存在（404），检查地址与扫描根目录',
      405: '服务器不支持 PROPFIND（405），地址可能不是 WebDAV 端点',
    };

    return hints[error.status] ?? error.message;
  }

  const message = (error as Error)?.message ?? String(error);

  // 浏览器里 fetch 抛 TypeError 多半是跨域被拦
  if (Platform.OS === 'web' && error instanceof TypeError && /failed to fetch|networkerror/i.test(message)) {
    return `请求被拦截（${message}）：浏览器调试需要 WebDAV 服务器允许跨域（CORS），App 内不受影响`;
  }

  return `连接失败：${message}`;
}

const styles = StyleSheet.create({
  body: { padding: space.lg, gap: space.lg, paddingBottom: 64 },
  kindRow: { flexDirection: 'row', gap: space.sm },
  input: {
    minHeight: 44,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: 15,
    fontFamily: fonts.body,
  },
  testBox: { padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
});

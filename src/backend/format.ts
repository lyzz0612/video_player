/**
 * 秒 → m:ss / h:mm:ss。
 */
export function formatClock(seconds: number): string {
  // 时长未知（流式或缺元数据）
  if (!Number.isFinite(seconds)) {
    return '--:--';
  }

  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = String(total % 60).padStart(2, '0');

  // 一小时以上带小时位
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${secs}`;
  }

  return `${minutes}:${secs}`;
}

/**
 * 标题常以番号开头（「SSIS-001 标题」），卡片上番号已单独显示，去掉重复前缀。
 * 去掉之后什么都不剩（或本来就没有标题）时返回 null，调用方就不显示标题行，而不是显示“未命名”。
 */
export function stripCode(title: string | null, code: string): string | null {
  // 没有标题（没 NFO 或 NFO 没写 title）
  if (!title) {
    return null;
  }

  const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('-', '[-_ ]?');
  const stripped = title.replace(new RegExp(`^\\s*\\[?${escaped}\\]?[\\s:：-]*`, 'i'), '').trim();

  return stripped || null;
}

/**
 * 时间戳 → 相对时间（刚刚 / N 分钟前 / N 小时前 / 日期）。
 */
export function formatRelative(timestamp: number | null, now = Date.now()): string {
  // 从未发生
  if (timestamp == null) {
    return '从未';
  }

  const minutes = Math.floor((now - timestamp) / 60000);

  // 一分钟内
  if (minutes < 1) {
    return '刚刚';
  }

  // 一小时内
  if (minutes < 60) {
    return `${minutes} 分钟前`;
  }

  // 一天内
  if (minutes < 1440) {
    return `${Math.floor(minutes / 60)} 小时前`;
  }

  const date = new Date(timestamp);

  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

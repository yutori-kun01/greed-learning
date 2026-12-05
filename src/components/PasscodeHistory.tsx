import type { PasscodeHistoryEntry } from '@/lib/tsuzuri';

/**
 * The tsuzuri-mail passcodes an account has used and what each opens now.
 * Used on the member's own settings page and in the admin member panel.
 */
export default function PasscodeHistory({ entries, compact = false }: { entries: PasscodeHistoryEntry[]; compact?: boolean }) {
  if (entries.length === 0) return null;
  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' }) : '—');
  return (
    <table style={{ width: '100%', fontSize: compact ? 12 : 13, borderCollapse: 'collapse' }}>
      <thead>
        <tr style={{ color: 'var(--muted)' }}>
          <th style={{ textAlign: 'left', padding: 6 }}>登録したフォーム</th>
          <th style={{ textAlign: 'left', padding: 6 }}>開いているプラン</th>
          <th style={{ textAlign: 'left', padding: 6 }}>パスコードを登録した日時</th>
        </tr>
      </thead>
      <tbody>
        {entries.map((e) => (
          <tr key={e.contactId} style={{ borderTop: '1px solid var(--line)' }}>
            <td style={{ padding: 6 }}>{e.sources.length ? e.sources.join('、') : '—'}</td>
            <td style={{ padding: 6 }}>
              {e.deleted ? <span style={{ color: 'var(--muted)' }}>終了</span> : e.planNames.length ? e.planNames.join('、') : <span style={{ color: 'var(--muted)' }}>なし（条件を満たすと開きます）</span>}
            </td>
            <td style={{ padding: 6 }}>{date(e.redeemedAt)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

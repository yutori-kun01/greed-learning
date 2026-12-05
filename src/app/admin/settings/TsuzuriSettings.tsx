'use client';
import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import CopyButton from '@/components/CopyButton';
import { addTsuzuriTagPlan, linkTsuzuri, removeTsuzuriTagPlan, unlinkTsuzuri, type AdminResult, type TsuzuriAdminState } from '@/actions/tsuzuri';

type Plan = { id: string; name: string };

const labelStyle: React.CSSProperties = { display: 'block', marginBottom: 20 };
const caption: React.CSSProperties = { fontSize: '13px', color: 'var(--text-2)', fontWeight: 600 };
const help: React.CSSProperties = { fontSize: 12, color: 'var(--muted)', lineHeight: 1.7 };
const inputStyle: React.CSSProperties = {
  width: '100%', marginTop: 6, background: 'var(--panel-2)', border: '1px solid var(--line)',
  borderRadius: 6, padding: '10px 14px', color: 'var(--text)', fontSize: 14,
};

/**
 * tsuzuri-mail 連携. Optional: a site without tsuzuri-mail never needs this,
 * and keeps signing members up with the shared passcode and Resend.
 */
export default function TsuzuriSettings({ state, plans, siteUrl }: { state: TsuzuriAdminState; plans: Plan[]; siteUrl: string }) {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [tag, setTag] = useState('');
  const [planId, setPlanId] = useState(plans[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const run = async (fn: () => Promise<AdminResult>) => {
    setBusy(true);
    setMessage(null);
    try {
      const r = await fn();
      setMessage(r.success ? (r.message ? { ok: true, text: r.message } : null) : { ok: false, text: r.error });
      if (r.success) router.refresh();
    } catch {
      setMessage({ ok: false, text: '処理に失敗しました。時間をおいて再度お試しください。' });
    }
    setBusy(false);
  };

  const mappedTags = new Set(state.mappings.map((m) => m.tag));

  return (
    <div className="panel" style={{ marginTop: 24, maxWidth: 720 }}>
      <h2 className="panel-title">tsuzuri-mail 連携</h2>
      <p style={{ ...help, marginBottom: 16 }}>
        tsuzuri-mail のフォームで登録した読者に、メールで会員パスコードを送り、tsuzuri のタグで講座を開け閉めします。
        tsuzuri-mail をお使いでない場合は設定不要です（会員登録・メール送信はこれまでどおり動きます）。
      </p>

      {message && (
        <div className={message.ok ? 'auth-notice auth-notice-success' : 'auth-error'} style={{ marginBottom: 16 }}>{message.text}</div>
      )}

      {!state.linked ? (
        <>
          <label style={labelStyle}>
            <span style={caption}>連携コード</span>
            <textarea
              rows={3}
              style={{ ...inputStyle, fontFamily: 'monospace', fontSize: 12 }}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="tsuzuri-mail の管理画面「会員サイト連携」で発行したコード（tzl1. で始まる）"
            />
            <span style={{ ...help, display: 'block', marginTop: 6 }}>コードは 30 分・1 回だけ使えます。両方の管理画面に入れる方だけが連携できます。</span>
          </label>
          <button type="button" className="btn btn-gold" disabled={busy || !code.trim()} onClick={() => run(() => linkTsuzuri(code))}>
            {busy ? '連携中...' : '連携する'}
          </button>
        </>
      ) : (
        <>
          <p style={{ fontSize: 13, marginBottom: 16 }}>
            状態：<span style={{ color: '#6fd0a0' }}>連携中</span>（{state.url}／パスコード登録済みの会員 {state.redeemedCount} 人）
            {state.tags === null && <span style={{ color: '#ef4444' }}> tsuzuri-mail に接続できません</span>}
          </p>

          <div style={labelStyle}>
            <span style={caption}>tsuzuri のフォームに設定するページ</span>
            <p style={help}>フォームを「ダブルオプトイン」にし、「確認メールを送った直後に移動するページ」に次の URL を入れてください。</p>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6 }}>
              <code style={{ flex: 1, background: 'var(--panel-2)', border: '1px solid var(--line)', borderRadius: 6, padding: '10px 14px', fontSize: 13 }}>{siteUrl}/join</code>
              <CopyButton text={`${siteUrl}/join`} />
            </div>
            <p style={{ ...help, marginTop: 8 }}>メール本文には <code>%会員サイト%</code>（{siteUrl}/redeem）と <code>%会員パスコード%</code> を書きます。</p>
          </div>

          <div style={labelStyle}>
            <span style={caption}>タグとプランの対応</span>
            <p style={help}>tsuzuri のタグが付いている間だけ、対応するプランの講座が開きます。タグが外れると閉じます（アカウントと学習記録は残ります）。</p>
            {state.mappings.length > 0 ? (
              <table style={{ width: '100%', fontSize: 13, marginTop: 8, borderCollapse: 'collapse' }}>
                <thead><tr><th style={{ textAlign: 'left', padding: 6 }}>タグ</th><th style={{ textAlign: 'left', padding: 6 }}>プラン</th><th /></tr></thead>
                <tbody>
                  {state.mappings.map((m) => (
                    <tr key={m.id} style={{ borderTop: '1px solid var(--line)' }}>
                      <td style={{ padding: 6 }}><code>{m.tag}</code>{state.tags && !state.tags.includes(m.tag) && <span style={{ color: '#ef4444', marginLeft: 6 }}>（tsuzuri に無いタグ）</span>}</td>
                      <td style={{ padding: 6 }}>{m.planName}</td>
                      <td style={{ padding: 6, textAlign: 'right' }}>
                        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => run(() => removeTsuzuriTagPlan(m.id))}>外す</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p style={{ ...help, marginTop: 8 }}>まだ対応がありません。</p>
            )}

            {plans.length === 0 ? (
              <p style={{ ...help, marginTop: 12 }}>先に「プラン」でプランを作り、講座にそのプランを設定してください。</p>
            ) : (
              <div style={{ display: 'flex', gap: 8, marginTop: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                <label style={{ flex: 1, minWidth: 180 }}>
                  <span style={caption}>タグ</span>
                  {state.tags && state.tags.length > 0 ? (
                    <select style={inputStyle} value={tag} onChange={(e) => setTag(e.target.value)}>
                      <option value="">選んでください</option>
                      {state.tags.map((t) => <option key={t} value={t}>{t}{mappedTags.has(t) ? '（対応あり）' : ''}</option>)}
                    </select>
                  ) : (
                    <input style={inputStyle} value={tag} onChange={(e) => setTag(e.target.value)} placeholder="例：member:basic" />
                  )}
                </label>
                <label style={{ flex: 1, minWidth: 180 }}>
                  <span style={caption}>プラン</span>
                  <select style={inputStyle} value={planId} onChange={(e) => setPlanId(e.target.value)}>
                    {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
                <button type="button" className="btn btn-gold" disabled={busy || !tag || !planId} onClick={() => run(() => addTsuzuriTagPlan(tag, planId))}>追加</button>
              </div>
            )}
          </div>

          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy}
            onClick={() => {
              if (confirm('連携を解除しますか？tsuzuri のタグで開いていた講座は閉じます。会員のアカウントや記録は消えません。')) run(() => unlinkTsuzuri());
            }}
          >
            連携を解除
          </button>
        </>
      )}
    </div>
  );
}

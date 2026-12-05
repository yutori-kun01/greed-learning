'use client';
import React, { useState, useTransition } from 'react';
import PasscodeHistory from '@/components/PasscodeHistory';
import type { PasscodeHistoryEntry } from '@/lib/tsuzuri';
import { useTheme } from 'next-themes';
import { updateUserProfile } from '@/actions/settings';
import { createSubscriptionCheckoutSession, createBillingPortalSession } from '@/actions/subscription';
import { changeEmail, changePassword } from '@/lib/auth-client';
import ImagePicker from '@/components/ImagePicker';

const inputStyle = { display: 'block', width: '100%', background: 'var(--panel-2)', border: '1px solid var(--line)', borderRadius: '6px', padding: '10px 14px', color: 'var(--text)', fontSize: '13px', outline: 'none', marginTop: '6px', boxSizing: 'border-box' as const };
const labelStyle = { display: 'block', marginBottom: '20px' };

type FieldStatus = 'idle' | 'saving' | 'saved' | 'error';

type Plan = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  interval: string;
  /** Null for a plan an admin assigns by hand (no billing). */
  stripePriceId?: string | null;
};

export default function MemberSettingsForm({
  user,
  plans = [],
  currentPlan = null,
  grantedPlans = [],
  passcodes = [],
  subscriptionStatus = 'NONE',
  initialTab = 'profile',
}: {
  user: any;
  plans?: Plan[];
  currentPlan?: Plan | null;
  /** Plans the operator granted by hand. No billing, any number of them. */
  grantedPlans?: Array<{ id: string; name: string }>;
  passcodes?: PasscodeHistoryEntry[];
  subscriptionStatus?: string;
  initialTab?: string;
}) {
  const { theme, setTheme } = useTheme();
  // Nothing to show until the site sells a plan (or the member already has one).
  const showPlanTab = plans.length > 0 || currentPlan !== null || grantedPlans.length > 0 || passcodes.length > 0;
  const grantedPlanIds = new Set(grantedPlans.map((p) => p.id));
  const [activeTab, setActiveTab] = useState(initialTab === 'plan' && !showPlanTab ? 'profile' : initialTab);
  const [mounted, setMounted] = useState(false);
  const [isPending, startTransition] = useTransition();

  const [newEmail, setNewEmail] = useState(user?.email || '');
  const [emailStatus, setEmailStatus] = useState<FieldStatus>('idle');
  const [emailError, setEmailError] = useState('');

  const [passwords, setPasswords] = useState({ current: '', next: '', confirm: '' });
  const [passwordStatus, setPasswordStatus] = useState<FieldStatus>('idle');
  const [passwordError, setPasswordError] = useState('');

  const handleEmailUpdate = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
      setEmailError('メールアドレスの形式が正しくありません');
      setEmailStatus('error');
      return;
    }
    setEmailError('');
    setEmailStatus('saving');

    const res = await changeEmail({ newEmail, callbackURL: '/settings' });
    if (res.error) {
      setEmailError(res.error.message || 'エラーが発生しました');
      setEmailStatus('error');
    } else {
      setEmailStatus('saved');
    }
  };

  const handlePasswordUpdate = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (passwords.next.length < 8) {
      setPasswordError('新しいパスワードは8文字以上で入力してください');
      setPasswordStatus('error');
      return;
    }
    if (passwords.next !== passwords.confirm) {
      setPasswordError('新しいパスワードが一致しません');
      setPasswordStatus('error');
      return;
    }
    setPasswordError('');
    setPasswordStatus('saving');

    const res = await changePassword({
      currentPassword: passwords.current,
      newPassword: passwords.next,
      revokeOtherSessions: false,
    });

    if (res.error) {
      setPasswordError(res.error.message || 'エラーが発生しました');
      setPasswordStatus('error');
    } else {
      setPasswordStatus('saved');
      setPasswords({ current: '', next: '', confirm: '' });
    }
  };

  React.useEffect(() => {
    setMounted(true);
  }, []);

  const handleProfileUpdate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    startTransition(async () => {
      try {
        const result = await updateUserProfile(formData);
        alert(result.success ? 'プロフィールを保存しました' : result.error);
      } catch {
        alert('プロフィールを保存できませんでした');
      }
    });
  };

  if (!mounted) return null;

  return (
    <div style={{ maxWidth: 720 }}>
      <h1 className="section-title">アカウント設定</h1>

      <div style={{ display: 'flex', gap: 24, marginBottom: 24, borderBottom: '1px solid var(--line)', paddingBottom: 16 }}>
        <button className={`btn ${activeTab === 'profile' ? 'btn-gold' : 'btn-ghost'}`} onClick={() => setActiveTab('profile')}>プロフィール</button>
        <button className={`btn ${activeTab === 'security' ? 'btn-gold' : 'btn-ghost'}`} onClick={() => setActiveTab('security')}>セキュリティ・2FA</button>
        <button className={`btn ${activeTab === 'preferences' ? 'btn-gold' : 'btn-ghost'}`} onClick={() => setActiveTab('preferences')}>表示設定</button>
        {showPlanTab && (
          <button className={`btn ${activeTab === 'plan' ? 'btn-gold' : 'btn-ghost'}`} onClick={() => setActiveTab('plan')}>会員プラン</button>
        )}
      </div>

      {activeTab === 'profile' && (
        <div className="panel">
          <h2 className="panel-title">プロフィール情報</h2>
          <form onSubmit={handleProfileUpdate}>
            <div style={{ marginBottom: 24 }}>
              <ImagePicker
                name="image"
                purpose="avatar"
                shape="circle"
                initialUrl={user?.image}
                hint="JPG / PNG / WebP、2MBまで。「プロフィールを保存」で反映されます。"
              />
            </div>
            <label style={labelStyle}>
              <span style={{ fontSize: '13px', color: 'var(--text-2)', fontWeight: 600 }}>表示名</span>
              <input type="text" name="name" style={inputStyle} defaultValue={user?.name || ''} required />
            </label>
            <label style={labelStyle}>
              <span style={{ fontSize: '13px', color: 'var(--text-2)', fontWeight: 600 }}>note ID</span>
              <input type="text" name="noteId" style={inputStyle} defaultValue={user?.noteId || ''} placeholder="例: username" />
            </label>
            <label style={labelStyle}>
              <span style={{ fontSize: '13px', color: 'var(--text-2)', fontWeight: 600 }}>X (Twitter) ID</span>
              <input type="text" name="xId" style={inputStyle} defaultValue={user?.xId || ''} placeholder="例: username" />
            </label>
            <button type="submit" className="btn btn-gold" disabled={isPending}>
              {isPending ? '保存中...' : 'プロフィールを保存'}
            </button>
          </form>
        </div>
      )}

      {activeTab === 'security' && (
        <div className="panel">
          <h2 className="panel-title">セキュリティ設定</h2>
          <form style={{ marginBottom: 32 }} onSubmit={handleEmailUpdate}>
            <h3 style={{ fontSize: 14, color: 'var(--text)', marginBottom: 16 }}>メールアドレスの変更</h3>
            <label style={labelStyle}>
              <span style={{ fontSize: '13px', color: 'var(--text-2)', fontWeight: 600 }}>新しいメールアドレス</span>
              <input
                type="email"
                style={inputStyle}
                value={newEmail}
                onChange={(e) => { setNewEmail(e.target.value); setEmailStatus('idle'); }}
                placeholder="new@example.com"
              />
            </label>
            {emailStatus === 'error' && <p style={{ color: '#ef4444', fontSize: '12px', marginTop: '-12px', marginBottom: 16 }}>{emailError}</p>}
            {emailStatus === 'saved' && <p style={{ color: '#8ce0a8', fontSize: '12px', marginTop: '-12px', marginBottom: 16 }}>確認メールを送信しました。メール内のリンクから変更を完了してください。</p>}
            <button type="submit" className="btn btn-ghost" disabled={emailStatus === 'saving'}>
              {emailStatus === 'saving' ? '更新中...' : 'メールアドレスを更新'}
            </button>
          </form>

          <form style={{ marginBottom: 32, borderTop: '1px solid var(--line)', paddingTop: 24 }} onSubmit={handlePasswordUpdate}>
            <h3 style={{ fontSize: 14, color: 'var(--text)', marginBottom: 16 }}>パスワードの変更</h3>
            <label style={labelStyle}>
              <span style={{ fontSize: '13px', color: 'var(--text-2)', fontWeight: 600 }}>現在のパスワード</span>
              <input
                type="password"
                style={inputStyle}
                value={passwords.current}
                onChange={(e) => { setPasswords({ ...passwords, current: e.target.value }); setPasswordStatus('idle'); }}
              />
            </label>
            <label style={labelStyle}>
              <span style={{ fontSize: '13px', color: 'var(--text-2)', fontWeight: 600 }}>新しいパスワード</span>
              <input
                type="password"
                style={inputStyle}
                value={passwords.next}
                onChange={(e) => { setPasswords({ ...passwords, next: e.target.value }); setPasswordStatus('idle'); }}
              />
            </label>
            <label style={labelStyle}>
              <span style={{ fontSize: '13px', color: 'var(--text-2)', fontWeight: 600 }}>新しいパスワード（確認）</span>
              <input
                type="password"
                style={inputStyle}
                value={passwords.confirm}
                onChange={(e) => { setPasswords({ ...passwords, confirm: e.target.value }); setPasswordStatus('idle'); }}
              />
            </label>
            {passwordStatus === 'error' && <p style={{ color: '#ef4444', fontSize: '12px', marginTop: '-12px', marginBottom: 16 }}>{passwordError}</p>}
            {passwordStatus === 'saved' && <p style={{ color: '#8ce0a8', fontSize: '12px', marginTop: '-12px', marginBottom: 16 }}>パスワードを更新しました。</p>}
            <button type="submit" className="btn btn-ghost" disabled={passwordStatus === 'saving'}>
              {passwordStatus === 'saving' ? '更新中...' : 'パスワードを更新'}
            </button>
          </form>

          <div style={{ borderTop: '1px solid var(--line)', paddingTop: 24 }}>
            <h3 style={{ fontSize: 14, color: 'var(--text)', marginBottom: 16 }}>二段階認証 (2FA)</h3>
            <p style={{ fontSize: 13, color: 'var(--text-2)', margin: 0 }}>
              二段階認証は現在準備中です。それまでは推測されにくい長いパスワードをご利用ください。
            </p>
          </div>
        </div>
      )}

      {activeTab === 'preferences' && (
        <div className="panel">
          <h2 className="panel-title">表示設定</h2>
          <label style={labelStyle}>
            <span style={{ fontSize: '13px', color: 'var(--text-2)', fontWeight: 600, display: 'block', marginBottom: 12 }}>テーマ（外観）</span>
            <div style={{ display: 'flex', gap: 16 }}>
              <button 
                type="button" 
                onClick={() => setTheme('light')}
                style={{ flex: 1, padding: 20, background: theme === 'light' ? 'rgba(217,180,91,.1)' : 'var(--panel-2)', border: `2px solid ${theme === 'light' ? 'var(--gold-2)' : 'var(--line)'}`, borderRadius: 8, cursor: 'pointer', color: 'var(--text)', fontWeight: 600 }}
              >
                ☀️ ライトモード
              </button>
              <button 
                type="button" 
                onClick={() => setTheme('dark')}
                style={{ flex: 1, padding: 20, background: theme === 'dark' ? 'rgba(217,180,91,.1)' : 'var(--panel-2)', border: `2px solid ${theme === 'dark' ? 'var(--gold-2)' : 'var(--line)'}`, borderRadius: 8, cursor: 'pointer', color: 'var(--text)', fontWeight: 600 }}
              >
                🌙 ダークモード
              </button>
            </div>
            <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 12 }}>※この設定はお使いの端末に保存され、ログインごとに適用されます。</p>
          </label>
        </div>
      )}

      {showPlanTab && activeTab === 'plan' && (
        <div className="panel">
          <h2 className="panel-title">会員プラン</h2>

          {grantedPlans.length > 0 && (
            <div style={{ marginBottom: 24, padding: 16, borderRadius: 8, background: 'var(--gold-dim)', border: '1px solid rgba(217,180,91,.3)' }}>
              <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 4 }}>運営から付与されたプラン</p>
              <p style={{ fontSize: 18, fontWeight: 700, color: 'var(--gold-2)' }}>{grantedPlans.map((p) => p.name).join('、')}</p>
              <p style={{ fontSize: 13, color: 'var(--text-2)', marginTop: 4 }}>お支払いは不要です。</p>
            </div>
          )}

          {passcodes.length > 0 && (
            <div style={{ marginBottom: 24 }}>
              <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 8 }}>これまでに登録したパスコード</p>
              <PasscodeHistory entries={passcodes} />
              <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8 }}>
                メールで届いたパスコードは <a href="/redeem" style={{ color: 'var(--gold-2)' }}>こちら</a> から登録できます。
              </p>
            </div>
          )}

          {currentPlan && subscriptionStatus === 'ACTIVE' ? (
            <div style={{ marginBottom: 24, padding: 16, borderRadius: 8, background: 'var(--gold-dim)', border: '1px solid rgba(217,180,91,.3)' }}>
              <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 4 }}>現在のプラン</p>
              <p style={{ fontSize: 18, fontWeight: 700, color: 'var(--gold-2)' }}>{currentPlan.name}</p>
              {currentPlan.stripePriceId ? (
                <>
                  <p style={{ fontSize: 13, color: 'var(--text-2)', marginTop: 4 }}>
                    ¥{currentPlan.price.toLocaleString()} / {currentPlan.interval === 'year' ? '年' : '月'}
                  </p>
                  <form action={createBillingPortalSession} style={{ marginTop: 12 }}>
                    <button type="submit" className="btn btn-ghost">お支払い方法・解約の管理</button>
                  </form>
                </>
              ) : (
                <p style={{ fontSize: 13, color: 'var(--text-2)', marginTop: 4 }}>運営から付与されたプランです（お支払いは不要です）。</p>
              )}
            </div>
          ) : subscriptionStatus === 'PAST_DUE' ? (
            <div style={{ marginBottom: 24, padding: 16, borderRadius: 8, background: 'rgba(239,68,68,.1)', border: '1px solid rgba(239,68,68,.3)' }}>
              <p style={{ fontSize: 13, color: '#ef4444', fontWeight: 600 }}>お支払いに問題が発生しています。お支払い方法をご確認ください。</p>
              <form action={createBillingPortalSession} style={{ marginTop: 12 }}>
                <button type="submit" className="btn btn-gold">お支払い方法を更新</button>
              </form>
            </div>
          ) : grantedPlans.length > 0 ? null : (
            <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 20 }}>現在ご契約中のプランはありません。{plans.length > 0 && '以下から選択してください。'}</p>
          )}

          {plans.length === 0 ? (
            currentPlan || grantedPlans.length > 0 ? null : <p style={{ fontSize: 13, color: 'var(--muted)' }}>現在ご利用可能なプランはありません。</p>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 16 }}>
              {plans.map(plan => {
                const isCurrent = currentPlan?.id === plan.id && subscriptionStatus === 'ACTIVE';
                return (
                  <div key={plan.id} className="panel" style={{ border: isCurrent ? '1px solid var(--gold)' : undefined }}>
                    <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 8 }}>{plan.name}</h3>
                    {plan.description && <p style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 12 }}>{plan.description}</p>}
                    <p style={{ fontSize: 22, fontWeight: 700, color: 'var(--gold-2)', marginBottom: 16 }}>
                      ¥{plan.price.toLocaleString()}<span style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 400 }}> / {plan.interval === 'year' ? '年' : '月'}</span>
                    </p>
                    {isCurrent ? (
                      <button type="button" className="btn btn-ghost btn-block" disabled>契約中</button>
                    ) : grantedPlanIds.has(plan.id) ? (
                      <button type="button" className="btn btn-ghost btn-block" disabled>付与済み</button>
                    ) : (
                      <form action={createSubscriptionCheckoutSession.bind(null, plan.id)}>
                        <button type="submit" className="btn btn-gold btn-block">このプランに登録</button>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

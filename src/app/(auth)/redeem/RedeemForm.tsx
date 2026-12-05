'use client';
import React, { useState } from 'react';
import Link from 'next/link';
import { redeemMemberPasscode } from '@/actions/tsuzuri';

export default function RedeemForm({ name }: { name: string }) {
  const [passcode, setPasscode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ message: string; planNames: string[] } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const result = await redeemMemberPasscode(passcode);
      if (result.ok) {
        setDone({ message: result.message, planNames: result.planNames });
        setPasscode('');
      } else {
        setError(result.error);
      }
    } catch {
      setError('確認に失敗しました。時間をおいて再度お試しください。');
    }
    setLoading(false);
  };

  return (
    <div className="auth-container">
      <div className="auth-box">
        <h1 className="auth-title">パスコードの入力</h1>
        <p className="auth-subtitle">{name} さんのアカウントに、メールで届いたパスコードを登録します。</p>

        {error && <div className="auth-error">{error}</div>}
        {done && (
          <div className="auth-notice auth-notice-success">
            {done.message}
            {done.planNames.length > 0 ? `「${done.planNames.join('」「')}」の講座が開きました。` : '講座は、登録が進むと自動で開きます。'}
          </div>
        )}

        <form onSubmit={handleSubmit} className="auth-form">
          <label className="auth-label">
            <span>パスコード</span>
            <input
              type="text"
              className="auth-input"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder="例：7K3QF-M9X2A"
              autoComplete="off"
              autoCapitalize="characters"
              required
            />
          </label>
          <button type="submit" className="btn btn-gold btn-block" disabled={loading}>
            {loading ? '確認中...' : '登録する'}
          </button>
        </form>

        <p className="auth-foot">
          <Link href="/courses" className="auth-link">講座一覧へ</Link>
          {' ・ '}
          <Link href="/settings" className="auth-link">これまでのパスコード</Link>
        </p>
      </div>
    </div>
  );
}

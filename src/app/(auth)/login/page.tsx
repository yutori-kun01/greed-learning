'use client';
import React, { useState } from 'react';
import { signIn } from '@/lib/auth-client';
import { useRouter } from 'next/navigation';
import { useTurnstile } from '@/components/Turnstile';
import { authErrorMessage } from '@/lib/authErrors';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [suspendedNotice, setSuspendedNotice] = useState(false);
  const router = useRouter();
  const turnstile = useTurnstile();

  React.useEffect(() => {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('suspended') === '1') {
      setSuspendedNotice(true);
    }
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (turnstile.required && !turnstile.token) {
      setError('ボット対策のチェックを完了してください。');
      return;
    }
    setLoading(true);
    setError('');

    const res = await signIn.email({
      email,
      password,
      fetchOptions: { headers: turnstile.headers },
    });

    if (res.error) {
      setError(authErrorMessage(res.error, 'ログインに失敗しました'));
      setLoading(false);
      turnstile.reset();
    } else {
      // Return to the page that sent the visitor here (e.g. /redeem), but only
      // to a path on this site.
      const next = new URLSearchParams(window.location.search).get('next');
      router.push(next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : '/dashboard');
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-box">
        <h1 className="auth-title">Welcome Back</h1>
        <p className="auth-subtitle">会員サイトへログイン</p>

        {suspendedNotice && <div className="auth-error">このアカウントは利用停止中です。心当たりがない場合はサポートまでお問い合わせください。</div>}
        {error && <div className="auth-error">{error}</div>}

        <form onSubmit={handleLogin} className="auth-form">
          <label className="auth-label">
            <span>メールアドレス</span>
            <input 
              type="email" 
              className="auth-input" 
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
            />
          </label>
          
          <label className="auth-label">
            <span>パスワード</span>
            <input 
              type="password" 
              className="auth-input"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
            />
          </label>

          {turnstile.widget}

          <button type="submit" className="btn btn-gold btn-block" disabled={loading}>
            {loading ? 'ログイン中...' : 'ログイン'}
          </button>

          <p className="auth-foot">
            <a href="/forgot-password" className="auth-link">パスワードをお忘れですか？</a>
          </p>
        </form>
      </div>
    </div>
  );
}

'use server';

import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { count, isNotNull } from 'drizzle-orm';
import { getDb } from '@/db';
import { tsuzuriMembers } from '@/db/schema';
import { withinAttemptLimit } from '@/lib/attemptLimit';
import { requireAdmin, requireUser } from '@/lib/session';
import {
  addTagPlan,
  claimMember,
  fetchTsuzuriTags,
  getTsuzuriLink,
  listTagPlans,
  lookupPasscode,
  pairWithTsuzuri,
  passcodeHistory,
  removeTagPlan,
  unpairTsuzuri,
  type TagPlanRow,
} from '@/lib/tsuzuri';

const db = () => getDb(process.env.DB as unknown as D1Database);
const authSecret = () => process.env.BETTER_AUTH_SECRET ?? '';

export type RedeemResult = { ok: true; message: string; planNames: string[] } | { ok: false; error: string };

/** A signed-in member enters the passcode from a tsuzuri-mail email. */
export async function redeemMemberPasscode(passcode: string): Promise<RedeemResult> {
  const me = await requireUser();
  if (!passcode?.trim()) return { ok: false, error: 'パスコードを入力してください。' };
  if (!(await withinAttemptLimit(`member-passcode:${me.id}`))) {
    return { ok: false, error: '試行回数が多すぎます。15分ほど待ってから再度お試しください。' };
  }

  const found = await lookupPasscode(db(), authSecret(), passcode);
  if (!found.ok) {
    return {
      ok: false,
      error: found.error === 'not-found'
        ? 'パスコードが正しくありません。メールに書かれたパスコードをご確認ください。'
        : found.error === 'not-linked'
          ? '現在、パスコードの受け付けを停止しています。'
          : 'パスコードを確認できませんでした。時間をおいて再度お試しください。',
    };
  }

  const result = await claimMember(db(), found.contactId, me.id);
  if (result === 'used') return { ok: false, error: 'このパスコードはすでに別のアカウントで使われています。' };

  revalidatePath('/', 'layout');
  const history = await passcodeHistory(db(), me.id);
  const planNames = history.find((h) => h.contactId === found.contactId)?.planNames ?? [];
  return {
    ok: true,
    message: result === 'already-mine' ? 'このパスコードは登録済みです。' : 'パスコードを登録しました。',
    planNames,
  };
}

// ---------- admin ----------

export type TsuzuriAdminState = {
  linked: boolean;
  url: string | null;
  linkedAt: string | null;
  /** Tag names from tsuzuri-mail; null when it could not be reached. */
  tags: string[] | null;
  mappings: TagPlanRow[];
  redeemedCount: number;
};

export async function getTsuzuriAdminState(): Promise<TsuzuriAdminState> {
  await requireAdmin();
  const link = await getTsuzuriLink(db(), authSecret());
  const [mappings, redeemed] = await Promise.all([
    listTagPlans(db()),
    db().select({ n: count() }).from(tsuzuriMembers).where(isNotNull(tsuzuriMembers.userId)),
  ]);
  return {
    linked: Boolean(link),
    url: link?.url ?? null,
    linkedAt: link?.linkedAt ?? null,
    tags: link ? await fetchTsuzuriTags(link) : null,
    mappings,
    redeemedCount: redeemed[0]?.n ?? 0,
  };
}

/** This site's public URL, which tsuzuri pushes tag changes to. */
async function siteUrl(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_APP_URL || process.env.BETTER_AUTH_URL;
  if (configured) return configured.replace(/\/$/, '');
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? '';
  return `https://${host}`;
}

export type AdminResult = { success: true; message?: string } | { success: false; error: string };

export async function linkTsuzuri(code: string): Promise<AdminResult> {
  await requireAdmin();
  const r = await pairWithTsuzuri(db(), code ?? '', await siteUrl(), authSecret());
  if (!r.ok) return { success: false, error: r.error };
  revalidatePath('/admin/settings');
  return { success: true, message: 'tsuzuri-mail と連携しました。タグとプランを対応づけてください。' };
}

export async function unlinkTsuzuri(): Promise<AdminResult> {
  await requireAdmin();
  await unpairTsuzuri(db(), authSecret());
  revalidatePath('/admin/settings');
  return { success: true, message: '連携を解除しました。tsuzuri のタグで開いていた講座は閉じます（会員の記録は残ります）。' };
}

export async function addTsuzuriTagPlan(tag: string, planId: string): Promise<AdminResult> {
  await requireAdmin();
  if (!tag?.trim() || !planId) return { success: false, error: 'タグとプランを選んでください。' };
  await addTagPlan(db(), tag.slice(0, 200), planId);
  revalidatePath('/admin/settings');
  return { success: true };
}

export async function removeTsuzuriTagPlan(id: string): Promise<AdminResult> {
  await requireAdmin();
  await removeTagPlan(db(), id);
  revalidatePath('/admin/settings');
  return { success: true };
}

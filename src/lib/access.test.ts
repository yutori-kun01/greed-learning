import { describe, it, expect, vi, beforeEach } from 'vitest';
import { canAccessCourse, getAccessibleCourseIds } from './access';
import { getDb } from '@/db';
import { tsuzuriPlanIdsForUser } from '@/lib/tsuzuri';

// Covered against a real SQLite database in tsuzuri.test.ts; here it only
// needs to feed plans into the same decision.
vi.mock('@/lib/tsuzuri', () => ({ tsuzuriPlanIdsForUser: vi.fn(async () => []) }));

// A drizzle-shaped chain that resolves to `result` whether the caller ends
// with .limit() or just awaits the builder.
function chain(result: unknown) {
  const builder: any = {
    from: () => builder,
    where: () => builder,
    limit: () => Promise.resolve(result),
    then: (resolve: (v: unknown) => unknown) => resolve(result),
  };
  return builder;
}

// Each query in access.ts runs in a fixed order — user row, manually granted
// plans (memberPlans), then enrollments — so queue one result per call.
function mockQueries(...results: unknown[]) {
  const select = vi.fn();
  for (const result of results) select.mockReturnValueOnce(chain(result));
  select.mockReturnValue(chain([]));
  vi.mocked(getDb).mockReturnValue({ select } as any);
  return select;
}

const D1 = {} as D1Database;
const activeOnPlan = { id: 'u1', subscriptionStatus: 'ACTIVE', planId: 'plan-pro' };

beforeEach(() => {
  vi.mocked(getDb).mockReset();
  vi.mocked(tsuzuriPlanIdsForUser).mockReset().mockResolvedValue([]);
});

describe('canAccessCourse', () => {
  it('allows any signed-in member into an ungated course', async () => {
    await expect(
      canAccessCourse(D1, 'u1', { id: 'c1', requiredPlanId: null })
    ).resolves.toBe(true);
  });

  it('allows a member whose active plan matches the course', async () => {
    mockQueries([activeOnPlan], []);
    await expect(
      canAccessCourse(D1, 'u1', { id: 'c1', requiredPlanId: 'plan-pro' })
    ).resolves.toBe(true);
  });

  it('denies a member on a different plan with no enrollment', async () => {
    mockQueries([{ ...activeOnPlan, planId: 'plan-basic' }], [], []);
    await expect(
      canAccessCourse(D1, 'u1', { id: 'c1', requiredPlanId: 'plan-pro' })
    ).resolves.toBe(false);
  });

  // The regression that matters most: cancelling must actually revoke access,
  // even though planId still points at the plan the member used to be on.
  it('denies a cancelled member still carrying the matching planId', async () => {
    mockQueries([{ ...activeOnPlan, subscriptionStatus: 'CANCELED' }], [], []);
    await expect(
      canAccessCourse(D1, 'u1', { id: 'c1', requiredPlanId: 'plan-pro' })
    ).resolves.toBe(false);
  });

  it('denies a member whose payment is past due', async () => {
    mockQueries([{ ...activeOnPlan, subscriptionStatus: 'PAST_DUE' }], [], []);
    await expect(
      canAccessCourse(D1, 'u1', { id: 'c1', requiredPlanId: 'plan-pro' })
    ).resolves.toBe(false);
  });

  it('allows an explicit enrollment to override the plan requirement', async () => {
    mockQueries([{ ...activeOnPlan, subscriptionStatus: 'NONE', planId: null }], [], [{ courseId: 'c1' }]);
    await expect(
      canAccessCourse(D1, 'u1', { id: 'c1', requiredPlanId: 'plan-pro' })
    ).resolves.toBe(true);
  });

  it('allows a member granted the plan by hand, with no subscription', async () => {
    mockQueries([{ ...activeOnPlan, subscriptionStatus: 'NONE', planId: null }], [{ planId: 'plan-pro' }]);
    await expect(
      canAccessCourse(D1, 'u1', { id: 'c1', requiredPlanId: 'plan-pro' })
    ).resolves.toBe(true);
  });

  it('honours every plan granted by hand, not just one', async () => {
    mockQueries(
      [{ ...activeOnPlan, subscriptionStatus: 'NONE', planId: null }],
      [{ planId: 'plan-basic' }, { planId: 'plan-elite' }]
    );
    await expect(
      canAccessCourse(D1, 'u1', { id: 'c1', requiredPlanId: 'plan-elite' })
    ).resolves.toBe(true);
  });

  it('allows a member whose tsuzuri-mail tag maps to the plan, with no subscription', async () => {
    vi.mocked(tsuzuriPlanIdsForUser).mockResolvedValue(['plan-pro']);
    mockQueries([{ id: 'u1', subscriptionStatus: 'NONE', planId: null }], []);
    await expect(
      canAccessCourse(D1, 'u1', { id: 'c1', requiredPlanId: 'plan-pro' })
    ).resolves.toBe(true);
  });

  it('denies a member once the tsuzuri-mail tag is gone', async () => {
    mockQueries([{ id: 'u1', subscriptionStatus: 'NONE', planId: null }], [], []);
    await expect(
      canAccessCourse(D1, 'u1', { id: 'c1', requiredPlanId: 'plan-pro' })
    ).resolves.toBe(false);
  });

  it('denies a user row that no longer exists', async () => {
    mockQueries([], [], []);
    await expect(
      canAccessCourse(D1, 'u1', { id: 'c1', requiredPlanId: 'plan-pro' })
    ).resolves.toBe(false);
  });
});

describe('getAccessibleCourseIds', () => {
  it('returns every ungated course without touching the database', async () => {
    const ids = await getAccessibleCourseIds(D1, 'u1', [
      { id: 'open-1', requiredPlanId: null },
      { id: 'open-2', requiredPlanId: null },
    ]);
    expect(ids).toEqual(new Set(['open-1', 'open-2']));
  });

  it('includes gated courses only where the plan matches or an enrollment exists', async () => {
    mockQueries([activeOnPlan], [], [{ courseId: 'granted' }]);

    const ids = await getAccessibleCourseIds(D1, 'u1', [
      { id: 'open', requiredPlanId: null },
      { id: 'on-plan', requiredPlanId: 'plan-pro' },
      { id: 'other-plan', requiredPlanId: 'plan-elite' },
      { id: 'granted', requiredPlanId: 'plan-elite' },
    ]);

    expect(ids).toEqual(new Set(['open', 'on-plan', 'granted']));
    expect(ids.has('other-plan')).toBe(false);
  });

  it('combines a paid plan with several plans granted by hand', async () => {
    mockQueries([activeOnPlan], [{ planId: 'plan-elite' }, { planId: 'plan-vip' }], []);

    const ids = await getAccessibleCourseIds(D1, 'u1', [
      { id: 'pro', requiredPlanId: 'plan-pro' },
      { id: 'elite', requiredPlanId: 'plan-elite' },
      { id: 'vip', requiredPlanId: 'plan-vip' },
      { id: 'other', requiredPlanId: 'plan-other' },
    ]);

    expect(ids).toEqual(new Set(['pro', 'elite', 'vip']));
  });

  it('keeps a manual grant even when the paid subscription is cancelled', async () => {
    mockQueries([{ ...activeOnPlan, subscriptionStatus: 'CANCELED' }], [{ planId: 'plan-elite' }], []);

    const ids = await getAccessibleCourseIds(D1, 'u1', [
      { id: 'pro', requiredPlanId: 'plan-pro' },
      { id: 'elite', requiredPlanId: 'plan-elite' },
    ]);

    expect(ids).toEqual(new Set(['elite']));
  });

  it('excludes gated courses for a cancelled member', async () => {
    mockQueries([{ ...activeOnPlan, subscriptionStatus: 'CANCELED' }], [], []);

    const ids = await getAccessibleCourseIds(D1, 'u1', [
      { id: 'open', requiredPlanId: null },
      { id: 'gated', requiredPlanId: 'plan-pro' },
    ]);

    expect(ids).toEqual(new Set(['open']));
  });
});

'use server';

import { getDb } from '@/db';
import { lessonProgress, lessons, courses } from '@/db/schema';
import { eq, and } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/session';
import { recordLessonCompletion } from '@/lib/gamification';
import { hasWaitedLongEnough, requiredWatchSeconds } from '@/lib/watchRule';
import {
  buildCourseJourneys,
  buildMemberRewards,
  canOpenCourse,
  diffUnlocks,
  getCourseJourneys,
  type Unlocked,
} from '@/lib/journeyState';

const db = () => getDb(process.env.DB as unknown as D1Database);

export async function toggleLessonComplete(lessonId: string, isCompleted: boolean) {
  const user = await requireUser();

  // The lesson id arrives straight from the client, so the course it belongs
  // to has to be re-checked here. Without this any member could mark any
  // lesson of any course complete, including courses they cannot open.
  const lessonRows = await db()
    .select({ id: lessons.id, courseId: lessons.courseId, videoUrl: lessons.videoUrl, duration: lessons.duration })
    .from(lessons)
    .where(eq(lessons.id, lessonId))
    .limit(1);
  const lesson = lessonRows[0];
  if (!lesson) throw new Error('レッスンが見つかりません');

  const courseRows = await db()
    .select({ id: courses.id, requiredPlanId: courses.requiredPlanId })
    .from(courses)
    .where(eq(courses.id, lesson.courseId))
    .limit(1);
  const course = courseRows[0];
  if (!course) throw new Error('講座が見つかりません');

  // Plan access and the journey: a course still locked behind another one
  // cannot be progressed by posting its lesson ids directly.
  const hasAccess = await canOpenCourse(
    process.env.DB as unknown as D1Database,
    user.id,
    course
  );
  if (!hasAccess) throw new Error('この講座にはアクセスできません');

  const now = new Date().toISOString();

  const existing = await db()
    .select()
    .from(lessonProgress)
    .where(and(eq(lessonProgress.userId, user.id), eq(lessonProgress.lessonId, lessonId)))
    .limit(1);

  const wasCompleted = existing[0]?.isCompleted ?? false;
  const firstCompletion = isCompleted && !wasCompleted;

  // The page's playback bar runs in the browser, so on its own it only keeps
  // honest members honest. The server checks its own clock: half the video's
  // length must have passed since the member first opened the lesson.
  // Admins skip the rule, as they do on the page, to check their lessons.
  if (firstCompletion && user.role !== 'ADMIN') {
    const required = requiredWatchSeconds(lesson);
    if (!hasWaitedLongEnough(existing[0]?.openedAt, required)) {
      // Returned, not thrown: production builds replace a thrown message
      // with a generic one, and a member can reach this honestly (playback
      // counted in another browser), so they need to read why.
      return {
        success: false as const,
        error: '動画を半分以上視聴してから完了にしてください。（別の端末で視聴した場合は、この端末でももう少し視聴を続けてください）',
      };
    }
  }

  // Snapshot of what is open before this completion, to tell the member
  // afterwards what it opened up. Courses reuse the access check's load.
  const before = firstCompletion
    ? { courses: await getCourseJourneys(user.id), rewards: await buildMemberRewards(user.id) }
    : null;

  if (existing[0]) {
    await db()
      .update(lessonProgress)
      .set({ isCompleted, completedAt: isCompleted ? now : null })
      .where(eq(lessonProgress.id, existing[0].id));
  } else {
    await db().insert(lessonProgress).values({
      id: crypto.randomUUID(),
      userId: user.id,
      lessonId,
      isCompleted,
      watchedSeconds: 0,
      completedAt: isCompleted ? now : null,
    });
  }

  // Points and streaks only move forward, and only the first time a given
  // lesson is completed — otherwise toggling the checkbox farms points.
  const reward = firstCompletion ? await recordLessonCompletion(user.id, lesson.courseId) : null;

  let unlocked: Unlocked | null = null;
  if (reward && before) {
    const after = { courses: await buildCourseJourneys(user.id), rewards: await buildMemberRewards(user.id) };
    unlocked = diffUnlocks(before, after);
  }

  revalidatePath('/courses');
  revalidatePath('/dashboard');
  revalidatePath('/learning');
  revalidatePath(`/courses/${lesson.courseId}`);
  revalidatePath('/rewards');

  return { success: true as const, isCompleted, reward, unlocked };
}

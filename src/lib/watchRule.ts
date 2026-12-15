import { videoEmbed } from './videoEmbed';

/** Share of the video a member must watch before marking the lesson complete. */
export const REQUIRED_SHARE = 0.5;

/**
 * Seconds of video a member must watch before completing this lesson, or 0
 * when nothing is required: no video we can follow, or an unknown length.
 *
 * The lesson page shows this as the playback bar, and toggleLessonComplete
 * enforces it on the server, so both read the rule from here.
 */
export function requiredWatchSeconds(lesson: { videoUrl: string | null; duration: number | null }): number {
  const duration = lesson.duration ?? 0;
  if (!videoEmbed(lesson.videoUrl) || duration <= 0) return 0;
  return Math.ceil(duration * REQUIRED_SHARE);
}

/**
 * Whether enough real time has passed since the member first opened the
 * lesson to have watched the required part.
 *
 * Playback itself is only observable in the browser, which a member controls,
 * so the server cannot confirm the video was watched. It can confirm the
 * lesson was open at least that long, from its own clock: completing a lesson
 * by posting its id straight away is refused, and farming points takes as
 * long as watching would.
 */
export function hasWaitedLongEnough(openedAt: string | null | undefined, requiredSeconds: number, now: number = Date.now()): boolean {
  if (requiredSeconds <= 0) return true;
  if (!openedAt) return false;
  const opened = Date.parse(openedAt);
  if (!Number.isFinite(opened)) return false;
  return now - opened >= requiredSeconds * 1000;
}

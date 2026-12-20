import { COURSE_LABEL, type CourseId } from '../types';

/** Lowercase ASCII slug: letters/digits joined by single hyphens, never a path. */
export function slugify(value: string): string {
  const slug = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  // Keep the filename comfortably under common filesystem limits.
  if (slug.length <= 80) return slug;
  const cut = slug.slice(0, 80).replace(/-[^-]*$/, '').replace(/-+$/g, '');
  return cut || slug.slice(0, 80).replace(/-+$/g, '');
}

export function noteExportFilename(course: CourseId, topicId: string): string {
  const courseSlug = slugify(course) || 'course';
  const topicSlug = slugify(topicId) || 'topic';
  return `${courseSlug}-${topicSlug}.md`;
}

function oneLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * Standalone Markdown for one topic note. Only the selected note is included:
 * this takes no other topics, course state or settings, so none can leak in.
 * The note body is kept verbatim after the heading.
 */
export function buildNoteMarkdown(input: {
  course: CourseId;
  topicId: string;
  topicTitle?: string;
  note: string;
}): string {
  const title = oneLine(input.topicTitle ?? '') || oneLine(input.topicId) || 'Note';
  const courseLabel = COURSE_LABEL[input.course] ?? input.course;
  const body = input.note.endsWith('\n') ? input.note : `${input.note}\n`;
  return `# ${title}\n\nCourse: ${courseLabel}\nTopic: ${oneLine(input.topicId)}\n\n---\n\n${body}`;
}

/** UTF-8 bytes with an explicit charset, so the download decodes exactly as written. */
export function noteMarkdownBlob(markdown: string): Blob {
  return new Blob([new TextEncoder().encode(markdown)], { type: 'text/markdown;charset=utf-8' });
}

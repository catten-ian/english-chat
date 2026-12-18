type ContentPart = { type?: unknown; text?: unknown };
type TranslationPayload = {
  choices?: Array<{ message?: { content?: unknown } }>;
  content?: unknown;
};

function visibleText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!Array.isArray(value)) return '';
  return value
    .filter((part: ContentPart) => part && typeof part.text === 'string' && !/reason|think|analysis/i.test(String(part.type || '')))
    .map((part: ContentPart) => part.text as string)
    .join(' ');
}

export function extractTranslationText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const response = payload as TranslationPayload;
  const raw = visibleText(response.choices?.[0]?.message?.content) || visibleText(response.content);
  return raw
    .replace(/<(think|analysis|reasoning)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
    .replace(/<\/?(?:think|analysis|reasoning)\b[^>]*>/gi, '')
    .trim();
}

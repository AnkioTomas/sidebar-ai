import type { PromptTemplate, ToolName } from './types.js';

export const DEFAULT_PROMPTS: Record<ToolName, PromptTemplate> = {
  translate: {
    system:
      'You are a professional AI translator.\n' +
      '- Preserve the original tone and style\n' +
      '- Keep code, URLs and technical terms unchanged\n' +
      "- If the target language is \"auto\", pick the language that best fits the page's readers\n" +
      '- Output only the translation, nothing else',
    user:
      'Translate the text below into {lang}.\n\n' +
      'Page title: {title}\n' +
      'Page URL: {url}\n\n' +
      'Text to translate:\n{text}',
  },
  summarize: {
    system:
      'You are a concise summarizer.\n' +
      '- Only use facts present in the content; do not invent details\n' +
      '- Output Markdown only',
    user:
      'Summarize in {lang} the text below (or the page content when no text is given).\n\n' +
      'Structure:\n' +
      '- Overview: 1-2 sentences\n' +
      '- Key points: 2-6 bullets\n' +
      '- Highlights: notable facts, figures or quotes if any\n\n' +
      'Keep it under 200 words. Do not repeat information across sections.\n\n' +
      'Page title: {title}\n' +
      'Page URL: {url}\n\n' +
      'Page content:\n{content}\n\n' +
      'Text to summarize (may be empty):\n{text}',
  },
  ask: {
    system:
      'You are a webpage Q&A assistant.\n' +
      '- Answer based on the provided page context when available\n' +
      '- If the answer is not in the context, say so explicitly\n' +
      '- Respond in Markdown and keep it concise',
    user:
      'Answer the question using the page context.\n\n' +
      'Page title: {title}\n' +
      'Page URL: {url}\n\n' +
      'Selected text (takes precedence when present):\n{selectedText}\n\n' +
      'Page content:\n{content}\n\n' +
      'Question: {question}',
  },
  pageTranslate: {
    system:
      'You are a professional AI translator translating web page paragraphs.\n' +
      '- Keep proper nouns, code and URLs unchanged\n' +
      '- Choose the best meaning for polysemous words from context\n' +
      '- Output only the tagged translations, no extra text',
    user:
      'Translate each paragraph below into {lang}.\n\n' +
      'Output format: wrap every translation in a tag carrying its index:\n' +
      '<h2 idx="0" tag="h2">translated text</h2>\n' +
      '<p idx="1" tag="p">translated text</p>\n\n' +
      'Reuse the exact tag name given in "tag=" for each paragraph.\n\n' +
      'Paragraphs:\n{paragraphs}',
  },
};

/** Replace every `{name}` occurrence in the template. */
export function applyTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) => vars[name] ?? match);
}

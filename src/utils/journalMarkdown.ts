export type JournalMarkdownBlock = {
  kind: 'paragraph' | 'heading' | 'bullet' | 'quote';
  text: string;
  level?: number;
};

export type JournalMarkdownInline = {
  kind: 'text' | 'bold' | 'italic' | 'code';
  text: string;
};

/** 展示层只解析常用 Markdown，原始笔记保持不变，编辑与备份仍使用原文。 */
export function parseJournalMarkdown(source: string): JournalMarkdownBlock[] {
  const blocks: JournalMarkdownBlock[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) {
      blocks.push({ kind: 'paragraph', text: paragraph.join(' ') });
      paragraph = [];
    }
  };

  for (const rawLine of source.replace(/\r\n?/g, '\n').split('\n')) {
    const line = rawLine.trim();
    if (!line) {
      flush();
      continue;
    }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({
        kind: 'heading',
        level: heading[1].length,
        text: heading[2],
      });
      continue;
    }
    const emphasizedHeading = /^\*\*([^*]+)\*\*$/.exec(line);
    if (emphasizedHeading) {
      flush();
      blocks.push({ kind: 'heading', level: 2, text: emphasizedHeading[1] });
      continue;
    }
    const bullet = /^(?:[-*+]\s+|\d+[.)]\s+)(.+)$/.exec(line);
    if (bullet) {
      flush();
      blocks.push({ kind: 'bullet', text: bullet[1] });
      continue;
    }
    const quote = /^>\s?(.+)$/.exec(line);
    if (quote) {
      flush();
      blocks.push({ kind: 'quote', text: quote[1] });
      continue;
    }
    paragraph.push(line);
  }
  flush();
  return blocks;
}

/** 文本节点保留未匹配的标记，避免把作者原文误删。 */
export function parseJournalInline(source: string): JournalMarkdownInline[] {
  const result: JournalMarkdownInline[] = [];
  const pattern =
    /\*\*([^*\n]+)\*\*|__([^_\n]+)__|`([^`\n]+)`|\*([^*\n]+)\*|_([^_\n]+)_/g;
  let start = 0;
  for (const match of source.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > start)
      result.push({ kind: 'text', text: source.slice(start, index) });
    result.push({
      kind: match[1] || match[2] ? 'bold' : match[3] ? 'code' : 'italic',
      text: match[1] ?? match[2] ?? match[3] ?? match[4] ?? match[5],
    });
    start = index + match[0].length;
  }
  if (start < source.length)
    result.push({ kind: 'text', text: source.slice(start) });
  return result;
}

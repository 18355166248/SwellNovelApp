import type { JournalReadingState } from '../store/types/journal';
import { cleanJournalDate } from './journals';

export interface ImportedJournal {
  title: string;
  author?: string;
  date?: string;
  review: string;
  state: JournalReadingState;
}

function identity(rawTitle: string): { title: string; author?: string } {
  const title = rawTitle.trim();
  const authorMatch = /^(.*?)\s*[（(]([^()（）]+)[)）]$/.exec(title);
  if (authorMatch && authorMatch[1].trim())
    return { title: authorMatch[1].trim(), author: authorMatch[2].trim() };
  return { title };
}

function record(
  title: string,
  rawDate: string,
  rawReview: string,
): ImportedJournal {
  const review = rawReview.replace(/<br\s*\/?\s*>/gi, '\n').trim();
  const date = cleanJournalDate(rawDate);
  return {
    ...identity(title),
    date,
    review: review === '内容：未提供。' ? '' : review,
    state: /直接不看|弃读|不看了/.test(review)
      ? 'abandoned'
      : date
      ? 'finished'
      : 'unmarked',
  };
}

/** 接受旧三列表格或设计文档的分段 Markdown；只解析书名、日期与正文，不改写感想。 */
export function parseJournalImport(input: string): ImportedJournal[] {
  const source = input.trim();
  if (!source) return [];
  const headings = [...source.matchAll(/^##\s+(.+)\s*$/gm)];
  if (headings.length) {
    return headings
      .map((match, index) => {
        const body = source
          .slice(
            match.index! + match[0].length,
            headings[index + 1]?.index ?? source.length,
          )
          .trim();
        const dateLine = /^(?:原日期|日期)[:：]\s*(.+)$/m.exec(body);
        const review = dateLine ? body.replace(dateLine[0], '').trim() : body;
        return record(match[1], dateLine?.[1] ?? '', review);
      })
      .filter(item => item.title);
  }
  return source.split(/\r?\n/).flatMap(line => {
    const cells = line
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map(cell => cell.trim());
    if (cells.length < 3 || !cells[0] || /^-+$/.test(cells[0])) return [];
    return [record(cells[0], cells[1], cells.slice(2).join('|'))];
  });
}

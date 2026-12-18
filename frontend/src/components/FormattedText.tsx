import type { ReactNode } from "react";

const BULLET = /^\s*[-*•]\s+/;
const NUMBER = /^\s*\d+[.)]\s+/;
const HEADING = /^#{1,6}\s+/;

type Kind = "heading" | "bullets" | "numbers" | "paragraph";
interface Block {
  kind: Kind;
  lines: string[];
  /** Number of the first item: a list split by a paragraph keeps counting. */
  start?: number;
}

const kindOf = (line: string): Kind =>
  HEADING.test(line) ? "heading" : BULLET.test(line) ? "bullets" : NUMBER.test(line) ? "numbers" : "paragraph";

function parse(text: string): Block[] {
  const blocks: Block[] = [];
  let current: Block | null = null;
  for (const line of text.trim().split("\n")) {
    if (!line.trim()) {
      // a blank line ends a paragraph, not a list: models often leave one between items
      if (current?.kind === "paragraph") current = null;
      continue;
    }
    const kind = kindOf(line);
    const content = kind === "paragraph" ? line : line.replace(HEADING, "").replace(BULLET, "").replace(NUMBER, "");
    if (current && current.kind === kind && kind !== "heading") current.lines.push(content);
    else blocks.push((current = { kind, lines: [content], start: kind === "numbers" ? parseInt(line, 10) : undefined }));
  }
  return blocks;
}

/** **bold** and `code`; anything else stays as written. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g).map((part, i) => {
    if (/^\*\*.+\*\*$/.test(part)) return <strong key={i} className="font-semibold">{part.slice(2, -2)}</strong>;
    if (/^`.+`$/.test(part)) return <code key={i} className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[13px]">{part.slice(1, -1)}</code>;
    return part;
  });
}

/**
 * What an AI model writes, made readable: paragraphs, lists, bold and code. Built as React
 * nodes (never as HTML), so nothing in an answer can inject markup.
 */
export function FormattedText({ text }: { text: string }) {
  return (
    <div className="space-y-3 break-words">
      {parse(text).map(({ kind, lines, start }, i) => {
        if (kind === "heading") return <p key={i} className="font-semibold">{inline(lines[0])}</p>;
        if (kind === "paragraph") return <p key={i} className="whitespace-pre-wrap">{inline(lines.join("\n"))}</p>;
        const items = lines.map((line, n) => <li key={n}>{inline(line)}</li>);
        return kind === "bullets" ? (
          <ul key={i} className="list-disc space-y-1 pl-5">{items}</ul>
        ) : (
          <ol key={i} start={start} className="list-decimal space-y-1 pl-5">{items}</ol>
        );
      })}
    </div>
  );
}

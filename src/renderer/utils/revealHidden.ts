/**
 * 把看不见的字符写成 \u{…}。
 *
 * 用在“看过之后要做决定”的地方（执行命令、写文件前的确认，以及差异）：双向控制符能让文字倒着显示，
 * 零宽字符和特殊空白看着什么都没有，文件或命令里藏着它们时，看到的和真正的内容就不是一回事。
 * 按 Unicode 属性判断，不列清单，免得漏。
 */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]/gu;
const PLAIN = new Set([" ", "\n", "\t"]);
/** 表情后面的变体选择符和连接符是表情的一部分，不用写出来 */
const EMOJI_PARTS = new Set(["\uFE0E", "\uFE0F", "\u200D"]);
const ENDS_WITH_EMOJI = /\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?$/u;

export function revealHidden(text: string): string {
  return text.replace(HIDDEN, (ch: string, offset: number) => {
    if (PLAIN.has(ch)) return ch;
    if (EMOJI_PARTS.has(ch) && ENDS_WITH_EMOJI.test(text.slice(Math.max(0, offset - 4), offset))) {
      return ch;
    }
    const code = ch.codePointAt(0) ?? 0;
    return `\\u{${code.toString(16).toUpperCase().padStart(4, "0")}}`;
  });
}

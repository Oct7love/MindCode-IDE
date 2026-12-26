/** 看不见的字符写出来：确认执行、看差异时，看到的必须就是真正的内容 */
import { describe, expect, it } from "vitest";
import { revealHidden } from "../../../renderer/utils/revealHidden";

const at = (code: number): string => String.fromCodePoint(code);

describe("revealHidden", () => {
  it("控制字符、双向控制符、零宽与默认不可见字符都写成 \\u{…}", () => {
    const hidden = [
      0x07, 0x1b, 0x7f, 0x85, 0xad, 0x61c, 0x115f, 0x180e, 0x200b, 0x200d, 0x200f, 0x2028, 0x202e,
      0x2060, 0x2066, 0x3164, 0xfeff, 0xe0041,
    ];
    for (const code of hidden) {
      const shown = `\\u{${code.toString(16).toUpperCase().padStart(4, "0")}}`;
      expect(revealHidden(`a${at(code)}b`)).toBe(`a${shown}b`);
    }
  });

  it("看着像普通空格、其实不是的空白也写出来", () => {
    for (const code of [0xa0, 0x2003, 0x202f, 0x3000]) {
      expect(revealHidden(`rm${at(code)}x`)).not.toBe(`rm${at(code)}x`);
    }
  });

  it("正常文字不受影响：换行、制表符、中文、表情（包括组合表情）", () => {
    const text = "const a = 1;\n\treturn “好”；// ⚠️ 👩‍💻 ✨ café";
    expect(revealHidden(text)).toBe(text);
  });
});

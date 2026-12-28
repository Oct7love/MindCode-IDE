/**
 * 守卫测试：模型名只允许出现在模型目录里。
 * 别处出现写死的模型 ID 或已删除的供应商名（GLM / Codesuc），这条测试就会失败并列出位置。
 * 需要模型时请从 src/shared/models/catalog.ts 引用。
 *
 * 匹配区分大小写：模型 ID 和供应商键一律小写。useChatEngine 里识别模型回复“我是 Gemini / DeepSeek…”
 * 的正则针对的是模型输出的自然语言（经中转站时底层模型可能自报其他名字），不属于模型清单。
 */
import { readdirSync, readFileSync, statSync } from "fs";
import { join, relative, sep } from "path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "../../..");

// completion-config.ts 里的是本地开源补全模型的提示模板（按模型名选模板），不是供应商的模型清单
const ALLOWED = new Set(["shared/models/catalog.ts", "core/ai/completion-config.ts"]);

const PATTERN =
  /claude-(fable|opus|sonnet|haiku)-[0-9]|gpt-[0-9]|gemini-(?:[0-9]|helium)|deepseek-(?:v[0-9]|flash|chat|reasoner)|glm-[0-9]|codesuc|special-claude/;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === "test" ? [] : walk(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

describe("模型名只出现在模型目录里", () => {
  it("src 下没有其他文件写死模型名或已删除的供应商名", () => {
    const offenders = walk(ROOT)
      .map((file) => relative(ROOT, file).split(sep).join("/"))
      .filter((file) => !ALLOWED.has(file))
      .flatMap((file) =>
        readFileSync(join(ROOT, file), "utf8")
          .split("\n")
          .map((line, i) =>
            PATTERN.test(line) ? `${file}:${i + 1}: ${line.trim().slice(0, 80)}` : null,
          )
          .filter((hit): hit is string => hit !== null),
      );
    expect(offenders).toEqual([]);
  });
});

/**
 * 通用控件：几个面板共用的筛选按钮、危险按钮，以及按钮悬停时的底色。
 */
import { describe, expect, it } from "vitest";
import { readText, topLevelBlocks } from "./css-helpers";

function rule(file: string, selector: string): string {
  const found = topLevelBlocks(readText(file)).filter((b) =>
    b.selector.split(",").some((s) => s.trim() === selector),
  );
  return found.map((b) => b.body).join("\n");
}

const CONTROLS = "src/renderer/styles/controls.css";

describe("通用控件", () => {
  it("筛选按钮：高 24、圆角 4、12px；选中用中性底加边框，不用强调色", () => {
    const base = rule(CONTROLS, ".mc-filter");
    expect(base).toContain("height: 24px");
    expect(base).toContain("border-radius: var(--mc-radius-sm)");
    expect(base).toContain("font-size: var(--mc-fs-sm)");
    const on = rule(CONTROLS, '.mc-filter[aria-pressed="true"]');
    expect(on).toContain("background: var(--mc-bg-elevated)");
    expect(on).toContain("border-color: var(--mc-border-strong)");
    expect(on).not.toContain("accent");
  });

  it("危险按钮：危险色底、深色字", () => {
    const danger = rule(CONTROLS, ".mc-button--danger");
    expect(danger).toContain("background: var(--mc-danger)");
    expect(danger).toContain("color: var(--mc-text-on-danger)");
  });

  it("筛选按钮悬停时有底色，不只是文字变一点点深浅", () => {
    expect(rule(CONTROLS, ".mc-filter:hover")).toContain("background: var(--mc-bg-hover)");
  });

  it("按钮悬停是在自己的底色上叠一层悬停色：浅色主题里弹层与按钮同色，换成弹层的底色会看不出变化", () => {
    const hover = rule(CONTROLS, ".mc-button:hover");
    expect(hover).toContain("var(--mc-bg-hover)");
    expect(hover).toContain("var(--mc-bg-elevated)");
    expect(hover).not.toContain("--mc-bg-overlay");
  });

  it("状态栏文字不叠透明度，引用选择器选中行的关键字用次级文字色", () => {
    const status = "src/renderer/components/StatusBar/StatusBar.css";
    expect(rule(status, ".status-item-dim")).not.toContain("opacity");
    expect(rule(status, ".status-index--complete")).not.toContain("opacity");
    expect(
      rule(
        "src/renderer/components/AIPanel/ContextPicker.css",
        ".context-picker-item.selected .context-picker-keyword",
      ),
    ).toContain("var(--mc-text-secondary)");
  });

  it("命令面板：快捷键靠右，列表与输入行之间留 6px", () => {
    const palette = "src/renderer/components/CommandPalette.css";
    expect(rule(palette, ".command-palette-item > .mc-kbd")).toContain("margin-left: auto");
    expect(rule(palette, ".command-palette-list")).toContain("padding: var(--mc-space-1-5)");
  });

  it("对话框没有毛玻璃：宽 380、圆角 10、内边距 20", () => {
    const dialogs = "src/renderer/components/Dialogs.css";
    expect(readText(dialogs)).not.toContain("blur");
    const box = rule(dialogs, ".dialog");
    expect(box).toContain("width: 380px");
    expect(box).toContain("border-radius: var(--mc-radius-xl)");
    expect(box).toContain("padding: var(--mc-space-5)");
  });

  it("提交说明随内容增高，没有原生的拖拽角；“提交”占满这一行剩下的宽度", () => {
    const git = "src/renderer/components/GitPanel.css";
    const field = rule(git, ".git-commit-input");
    expect(field).toContain("field-sizing: content");
    expect(field).toContain("resize: none");
    expect(rule(git, ".git-commit-actions > .mc-button--primary")).toContain("flex: 1");
  });

  it("搜索与替换两个输入框之间留 6px，焦点框不会碰到一起", () => {
    expect(rule("src/renderer/components/SearchPanel.css", ".search-fields")).toContain(
      "gap: var(--mc-space-1-5)",
    );
  });

  it("状态栏左右两区至少隔 24px；只有分支名会收缩", () => {
    const status = "src/renderer/components/StatusBar/StatusBar.css";
    expect(rule(status, ".statusbar")).toContain("gap: var(--mc-space-6)");
    expect(rule(status, ".status-item")).toContain("flex-shrink: 0");
    expect(rule(status, ".status-branch")).toContain("flex-shrink: 1");
  });

  it("活动栏徽章的字号不小于 11px", () => {
    const badge = rule("src/renderer/components/ActivityBar.css", ".activity-badge");
    expect(badge).toContain("font-size: var(--mc-fs-xs)");
  });
});

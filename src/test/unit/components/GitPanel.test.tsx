/**
 * 源代码管理面板：分支、提交区、暂存 / 更改两组文件、AI 审查结果。
 * 操作仍然走 window.mindcode.git；每次改动仓库状态后通知文件树与状态栏刷新。
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { iconGlyphs } from "../styles/css-helpers";

const review = vi.hoisted(() => ({ reviewStagedFiles: vi.fn(), fixIssue: vi.fn() }));
vi.mock("../../../renderer/services/codeReviewService", () => review);

const gitRefresh = vi.hoisted(() => ({ requestGitRefresh: vi.fn() }));
vi.mock("../../../renderer/hooks/useGitStatus", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  requestGitRefresh: gitRefresh.requestGitRefresh,
}));

import { GitPanel } from "../../../renderer/components/GitPanel";

const WS = "/ws";
const ok = <T,>(data?: T): { success: true; data?: T } => ({ success: true, data });

const git = {
  isRepo: vi.fn(),
  currentBranch: vi.fn(),
  status: vi.fn(),
  stage: vi.fn(),
  unstage: vi.fn(),
  commit: vi.fn(),
  discard: vi.fn(),
  diff: vi.fn(),
};
const ai = { chat: vi.fn() };
const dialog = { showMessageBox: vi.fn() };

const STAGED = { path: "src/app.ts", status: "modified", staged: true };
const CHANGED = { path: "src/utils/greet.ts", status: "modified", staged: false };
const UNTRACKED = { path: "notes.md", status: "untracked", staged: false };

async function renderPanel(): Promise<HTMLElement> {
  const { container } = render(<GitPanel workspacePath={WS} />);
  await waitFor(() => expect(git.status).toHaveBeenCalled());
  await screen.findByText("feature/login");
  return container;
}

beforeEach(() => {
  for (const fn of Object.values(git)) fn.mockReset();
  git.isRepo.mockResolvedValue(ok(true));
  git.currentBranch.mockResolvedValue(ok("feature/login"));
  git.status.mockResolvedValue(ok([STAGED, CHANGED, UNTRACKED]));
  git.stage.mockResolvedValue(ok());
  git.unstage.mockResolvedValue(ok());
  git.commit.mockResolvedValue(ok());
  git.discard.mockResolvedValue(ok());
  git.diff.mockResolvedValue(ok("+ line"));
  ai.chat.mockReset();
  dialog.showMessageBox.mockReset();
  review.reviewStagedFiles.mockReset();
  review.fixIssue.mockReset();
  gitRefresh.requestGitRefresh.mockReset();
  vi.stubGlobal("mindcode", { git, ai, dialog });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("GitPanel", () => {
  it("不是 Git 仓库时说明，并可以初始化", async () => {
    git.isRepo.mockResolvedValue(ok(false));
    render(<GitPanel workspacePath={WS} />);
    expect(await screen.findByText("当前文件夹不是 Git 仓库")).toBeTruthy();
    expect(screen.getByRole("button", { name: "初始化仓库" })).toBeTruthy();
  });

  it("分支、两组文件（文件名、目录、状态字母）与计数；没有图标字形", async () => {
    const container = await renderPanel();
    const staged = screen.getByRole("group", { name: "暂存的更改" });
    expect(within(staged).getByText("app.ts")).toBeTruthy();
    expect(within(staged).getByText("src")).toBeTruthy();
    expect(within(staged).getByText("M").getAttribute("title")).toBe("已修改");
    const changed = screen.getByRole("group", { name: "更改" });
    expect(within(changed).getByText("greet.ts")).toBeTruthy();
    expect(within(changed).getByText("src/utils")).toBeTruthy();
    expect(within(changed).getByText("U").getAttribute("title")).toBe("未跟踪");
    expect(within(staged).getByText("1")).toBeTruthy();
    expect(within(changed).getByText("2")).toBeTruthy();
    expect(iconGlyphs(container.textContent ?? "")).toEqual([]);
  });

  it("“AI 审查”和“提交”是并排的两个按钮；只有“提交”是主按钮", async () => {
    await renderPanel();
    const reviewButton = screen.getByRole("button", { name: "AI 审查" });
    const commit = screen.getByRole("button", { name: "提交" });
    expect(reviewButton.parentElement).toBe(commit.parentElement);
    expect(reviewButton.classList.contains("mc-button--primary")).toBe(false);
    expect(commit.classList.contains("mc-button--primary")).toBe(true);
  });

  it("没有提交说明时“提交”停用；填了以后提交，清空输入并通知刷新", async () => {
    await renderPanel();
    const commit = screen.getByRole("button", { name: "提交" }) as HTMLButtonElement;
    expect(commit.disabled).toBe(true);
    const input = screen.getByPlaceholderText("提交说明") as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: "修复登录" } });
    expect(commit.disabled).toBe(false);
    fireEvent.click(commit);
    await waitFor(() => expect(git.commit).toHaveBeenCalledWith(WS, "修复登录"));
    await waitFor(() => expect(input.value).toBe(""));
    expect(gitRefresh.requestGitRefresh).toHaveBeenCalled();
  });

  it("提交还没结束时再按回车，不会提交第二次", async () => {
    git.commit.mockImplementation(() => new Promise(() => {}));
    await renderPanel();
    const input = screen.getByPlaceholderText("提交说明");
    fireEvent.change(input, { target: { value: "x" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(git.commit).toHaveBeenCalledTimes(1);
  });

  it("没有暂存内容时“提交”和“AI 审查”都停用", async () => {
    git.status.mockResolvedValue(ok([CHANGED]));
    await renderPanel();
    fireEvent.change(screen.getByPlaceholderText("提交说明"), { target: { value: "x" } });
    expect((screen.getByRole("button", { name: "提交" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "AI 审查" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("暂存 / 取消暂存单个文件与整组，并在之后通知刷新", async () => {
    await renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "暂存 greet.ts" }));
    await waitFor(() => expect(git.stage).toHaveBeenCalledWith(WS, ["src/utils/greet.ts"]));
    await waitFor(() => expect(gitRefresh.requestGitRefresh).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: "取消暂存 app.ts" }));
    await waitFor(() => expect(git.unstage).toHaveBeenCalledWith(WS, ["src/app.ts"]));

    fireEvent.click(screen.getByRole("button", { name: "暂存全部" }));
    await waitFor(() =>
      expect(git.stage).toHaveBeenCalledWith(WS, ["src/utils/greet.ts", "notes.md"]),
    );

    fireEvent.click(screen.getByRole("button", { name: "取消全部暂存" }));
    await waitFor(() => expect(git.unstage).toHaveBeenCalledWith(WS, ["src/app.ts"]));
    await waitFor(() => expect(gitRefresh.requestGitRefresh).toHaveBeenCalledTimes(4));
  });

  it("暂存失败时显示原因", async () => {
    git.stage.mockResolvedValue({ success: false, error: "index.lock 已存在" });
    await renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "暂存 greet.ts" }));
    expect(await screen.findByText("暂存失败：index.lock 已存在")).toBeTruthy();
  });

  it("放弃更改要先确认；未跟踪的文件没有这个按钮", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await renderPanel();
    expect(screen.queryByRole("button", { name: "放弃更改 notes.md" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "放弃更改 greet.ts" }));
    expect(git.discard).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "放弃更改 greet.ts" }));
    await waitFor(() => expect(git.discard).toHaveBeenCalledWith(WS, "src/utils/greet.ts"));
  });

  it("AI 审查：显示摘要与问题，可以修复；没有图标字形", async () => {
    review.reviewStagedFiles.mockResolvedValue({
      issues: [
        {
          id: "i1",
          filePath: "src/app.ts",
          line: 12,
          severity: "error",
          category: "security",
          title: "硬编码的密钥",
          description: "不要把密钥写进源码",
          fixable: true,
        },
      ],
      summary: { totalFiles: 1, totalIssues: 1, errors: 1, warnings: 0, infos: 0 },
      duration: 42,
    });
    review.fixIssue.mockResolvedValue({ success: true });
    await renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "AI 审查" }));
    const panel = await screen.findByRole("region", { name: "AI 代码审查" });
    expect(await within(panel).findByText("硬编码的密钥")).toBeTruthy();
    expect(within(panel).getByText("1 个文件")).toBeTruthy();
    expect(within(panel).getByText("1 个错误")).toBeTruthy();
    expect(within(panel).getByText("app.ts:12")).toBeTruthy();
    expect(iconGlyphs(panel.textContent ?? "")).toEqual([]);
    fireEvent.click(within(panel).getByRole("button", { name: "修复" }));
    await waitFor(() => expect(review.fixIssue).toHaveBeenCalled());
    await waitFor(() => expect(within(panel).queryByText("硬编码的密钥")).toBeNull());
  });

  it("审查出错时说明失败，而不是显示“没有发现问题”", async () => {
    review.reviewStagedFiles.mockRejectedValue(new Error("API Key 无效"));
    await renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "AI 审查" }));
    const panel = await screen.findByRole("region", { name: "AI 代码审查" });
    expect(await within(panel).findByText("审查失败：API Key 无效")).toBeTruthy();
    expect(within(panel).queryByText("没有发现问题")).toBeNull();
  });

  it("用 AI 生成提交说明：成功时填入；失败时保留已输入的文字并说明原因", async () => {
    ai.chat.mockResolvedValueOnce(ok('"修复登录页的空指针"'));
    await renderPanel();
    const input = screen.getByPlaceholderText("提交说明") as HTMLTextAreaElement;
    const generate = screen.getByRole("button", { name: "用 AI 生成提交说明" });
    fireEvent.click(generate);
    await waitFor(() => expect(input.value).toBe("修复登录页的空指针"));

    fireEvent.change(input, { target: { value: "我自己写的说明" } });
    ai.chat.mockResolvedValueOnce({ success: false, error: "API Key 无效" });
    fireEvent.click(generate);
    expect(await screen.findByText("生成提交说明失败：API Key 无效")).toBeTruthy();
    expect(input.value).toBe("我自己写的说明");
  });
});

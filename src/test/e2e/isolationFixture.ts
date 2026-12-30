import { expect, type Page } from "@playwright/test";
import { existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import type { ApprovalTask } from "../../shared/agentPermissions";
import { providerOptions } from "../../shared/models/providers";

// 仅按平台和本机文件选择场景。组件或登记已存在但自检失败时，完整测试必须报错。
const appleSilicon = process.platform === "darwin" && process.arch === "arm64";
const out = resolve(__dirname, "../../../out");
export const hasIsolationRuntime =
  appleSilicon &&
  ["helper", "base", "Image"].every((name) => existsSync(resolve(out, "mac-isolation-v1", name)));
export const hasTrialRegistration =
  appleSilicon && existsSync(resolve(out, "local-isolation-trial/allowed"));
export const unavailableReason = appleSilicon
  ? "离线环境未准备好或校验失败。请检查本机隔离组件，不会改在本机运行。"
  : process.platform === "win32"
    ? "仅支持项目中的普通文件，不接受链接或其他用户的文件"
    : "当前仅支持 Apple Silicon Mac 开发版";

export async function observeTestStages(page: Page): Promise<string[]> {
  const stages: string[] = [];
  await page.exposeFunction("observeStage", (stage: string) => {
    if (stage !== "revoked") stages.push(stage);
  });
  await page.evaluate(() => {
    window.mindcode.onTestProgress(({ stage }) => {
      void (window as unknown as { observeStage: (s: string) => void }).observeStage(stage);
    });
  });
  return stages;
}

export async function expectBlockedPreview(page: Page): Promise<void> {
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toHaveText(unavailableReason);
  await expect(dialog.getByRole("button", { name: /直接运行一次|用于下一条/ })).toHaveCount(0);
  await expect(dialog.getByRole("checkbox", { name: /审核建议/ })).toHaveCount(0);
  await expect(dialog.getByRole("radio", { name: /审批演练/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".iso-selected")).toHaveCount(0);
}

// 模拟渲染进程仍持有之前的选择。检查具体的拦截原因，避免把账号或摘要错误当成环境保护。
export async function expectBlockedApproval(
  page: Page,
  root: string,
  method: "manual" | "rehearsal" | "automatic",
): Promise<void> {
  const providers = await page.evaluate(() => window.mindcode.providers.list());
  if (!providers.data) throw Error("未加载模拟供应商");
  const path = "math.test.mjs";
  const preview = await page.evaluate(
    ({ root, path }) => window.mindcode.agentApproval({ kind: "previewTest", root, path }),
    { root, path },
  );
  if (hasIsolationRuntime) {
    // 仅缺登记时使用刚核对过的真实范围，试用开关仍要独立阻止授权。
    expect(preview).toMatchObject({ success: true, test: { path } });
  } else {
    expect(preview).toMatchObject({ success: false, error: unavailableReason });
    expect(preview.test).toBeUndefined();
  }
  const task: ApprovalTask = {
    root,
    target: providerOptions(providers.data.rows)[0].id,
    conversation: "isolation",
    message: method,
    mode: "agent",
    policy: method === "manual" ? "manual" : "review",
    intent: "请运行选定的数学测试一次。",
    files: [],
    test: {
      ...(preview.test ?? {
        path,
        files: [path],
        bytes: statSync(resolve(root, path)).size,
        digest: "previous-selection",
      }),
      review: method !== "manual",
      rehearsal: method === "rehearsal",
      autoRun: method === "automatic",
    },
  };
  const start = await page.evaluate(
    (task) => window.mindcode.agentApproval({ kind: "start", task }),
    task,
  );
  if (method === "manual") {
    // 人工模式可以开始对话，申请测试时必须重新核对环境。
    if (!start.success || !start.run) throw Error(start.error ?? "未创建人工任务");
    try {
      const result = await page.evaluate(
        (run) =>
          window.mindcode.agentApproval({
            kind: "prepare",
            run,
            call: "request",
            name: "isolated_test",
            args: {},
          }),
        start.run,
      );
      expect(result).toMatchObject({ success: false, error: unavailableReason });
      expect(result.ticket).toBeUndefined();
    } finally {
      await page.evaluate(
        (run) => window.mindcode.agentApproval({ kind: "cancel", run }),
        start.run,
      );
    }
  } else {
    expect(start).toMatchObject({
      success: false,
      error:
        method === "automatic"
          ? "请核对任务和试用开关。仅支持单项测试，不能同时授权修改文件。"
          : unavailableReason,
    });
    expect(start.run).toBeUndefined();
    expect(start.expiresAt).toBeUndefined();
  }
}

export const yes = '{"decision":"approve","reason":"within_scope"}';
export function isolationFixture(): {
  server: ReturnType<typeof createServer>;
  steps: (string | { path: string; content: string })[];
  requests: string[];
  release: () => void;
} {
  const requests: string[] = [];
  const steps: (string | { path: string; content: string })[] = [];
  let release: (() => void) | undefined;
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    requests.push(raw);
    let next = steps.shift() ?? "unexpected";
    if (next === "hold") {
      await new Promise<void>((done) => {
        release = done;
      });
      next = yes;
    }
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const emit = (data: unknown): void => {
      res.write("data: " + JSON.stringify(data) + "\n\n");
    };
    if (next === "tool" || typeof next === "object") {
      emit({
        type: "content_block_start",
        index: 0,
        content_block: {
          type: "tool_use",
          name: typeof next === "object" ? "workspace_writeFile" : "isolated_test",
          id: "t" + requests.length,
          input: {},
        },
      });
      emit({
        type: "content_block_delta",
        index: 0,
        delta: {
          type: "input_json_delta",
          partial_json: typeof next === "object" ? JSON.stringify(next) : "{}",
        },
      });
      emit({ type: "content_block_stop", index: 0 });
    } else
      emit({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: next } });
    emit({
      type: "message_delta",
      delta: { stop_reason: next === "tool" || typeof next === "object" ? "tool_use" : "end_turn" },
    });
    emit({ type: "message_stop" });
    res.end();
  });
  return { server, requests, steps, release: () => release?.() };
}

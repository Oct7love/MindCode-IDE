import { describe, it, expect } from "vitest";
import { parsePlanReply } from "../../../renderer/components/AIPanel/planReply";
import { transferIssue } from "../../../renderer/components/AIPanel/modeTransfer";
import type { Message } from "../../../renderer/stores";

describe("同来源交接", () => {
  const project = "/project";
  const agent = { id: "company::rev1::modelB", toolCapable: true };
  const original: Message = {
    id: "1",
    role: "user",
    timestamp: new Date(),
    content: "计划",
    target: "company::rev1::modelA",
    project,
  };
  const reply: Message = { ...original, id: "2", role: "assistant", content: "建议" };
  it("同一账号允许不同模型，旧账号、混合来源、缺少项目或来源时拦截", () => {
    expect(transferIssue([original, reply], "2", project, agent)).toBe("");
    for (const target of [undefined, "company::rev2::modelA", "personal::rev1::modelB"]) {
      expect(transferIssue([{ ...original, target }, reply], "2", project, agent)).toContain(
        "来源",
      );
    }
    expect(transferIssue([original, reply], "2", "/other", agent)).toContain("项目");
    expect(transferIssue([original, reply], "2", project, undefined)).toContain("支持工具");
  });
  it("保留普通提问，损坏、重复或循环依赖的计划不能交接", () => {
    expect(parsePlanReply("你用什么软件打开 CSV？")).toEqual({});
    const task = { id: "A", label: "检查示例" };
    for (const tasks of [
      [],
      [task, task],
      [{ ...task, dependsOn: ["A"] }],
      [
        { ...task, dependsOn: ["B"] },
        { ...task, id: "B", dependsOn: ["A"] },
      ],
      [{ ...task, files: "f" }],
    ]) {
      const result = parsePlanReply(JSON.stringify({ tasks }));
      expect(result.planIssue).toContain("保留原文");
      expect(result.plan).toBeUndefined();
    }
    const card = { ...reply, ...parsePlanReply(JSON.stringify({ tasks: [task] })) };
    expect(transferIssue([original, card, { ...card, id: "3" }], "2", project, agent)).toContain(
      "已更新",
    );
  });
});

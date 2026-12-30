import type { Message, Plan } from "../../stores";

const strings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((item) => typeof item === "string" && !!item.trim());

export function parsePlanReply(text: string): Pick<Message, "plan" | "planIssue"> {
  const raw = text.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/i)?.[1] ?? text.trim();
  if (!raw.startsWith("{") && !text.includes('"tasks"')) return {};
  const issue = (detail: string): Pick<Message, "planIssue"> => ({
    planIssue: detail + "，已保留原文。请补充要求后重新生成计划。",
  });
  try {
    const data = JSON.parse(raw);
    if (!Array.isArray(data?.tasks) || !data.tasks.length) return issue("缺少任务");
    const tasks: Plan["tasks"] = [];
    const ids = new Set<string>();
    for (const [i, t] of data.tasks.entries()) {
      if (
        typeof t?.id !== "string" ||
        !t.id.trim() ||
        ids.has(t.id.trim()) ||
        typeof t.label !== "string" ||
        !t.label.trim()
      )
        return issue("第 " + (i + 1) + " 项的编号或名称缺失、重复");
      if (
        !strings(t.files ?? []) ||
        !strings(t.dependsOn ?? []) ||
        (t.acceptance != null && typeof t.acceptance !== "string")
      )
        return issue("第 " + (i + 1) + " 项的文件、依赖或验收条件格式不完整");
      ids.add(t.id.trim());
      tasks.push({
        id: t.id.trim(),
        label: t.label.trim(),
        files: t.files ?? [],
        dependsOn: t.dependsOn ?? [],
        acceptance: t.acceptance?.trim(),
        completed: false,
      });
    }
    const resolved = new Set<string>();
    while (resolved.size < tasks.length) {
      const before = resolved.size;
      for (const t of tasks) if (t.dependsOn?.every((id) => resolved.has(id))) resolved.add(t.id);
      if (before === resolved.size)
        return issue(
          "依赖缺失或循环：" +
            tasks
              .filter((t) => !resolved.has(t.id))
              .map((t) => t.id)
              .join("、"),
        );
    }
    return {
      plan: {
        id: crypto.randomUUID(),
        title: (typeof data.title === "string" && data.title.trim()) || "开发计划",
        goal: typeof data.goal === "string" ? data.goal : "",
        assumptions: strings(data.assumptions) ? data.assumptions : [],
        milestones: [],
        risks: strings(data.risks) ? data.risks : [],
        tasks,
        status: "draft",
        version: 1,
      },
    };
  } catch {
    return issue("计划格式不完整");
  }
}

import type { ApprovalRequest, ApprovalResponse } from "../../shared/agentPermissions";
// Exercise the UI with an in-memory manual gate. Real one-shot approval is covered by main + Electron tests.
export function manualBridge(): (r: ApprovalRequest) => Promise<ApprovalResponse> {
  let action: Extract<ApprovalRequest, { kind: "prepare" }> | undefined;
  return async (r) => {
    if (r.kind === "start") return { success: true, run: "local" };
    if (r.kind === "prepare") {
      action = r;
      return {
        success: true,
        ticket: r.call,
        log: { decision: "manual", time: Date.now(), reviews: 0, reason: "由我确认" },
      };
    }
    if (r.kind === "execute" && action) {
      const { name, args } = action;
      action = undefined;
      if (name === "terminal_execute")
        return window.mindcode.terminal.execute(String(args.command), "/ws");
      return window.mindcode.fs.writeFile("/ws/" + args.path, String(args.content));
    }
    return { success: true };
  };
}

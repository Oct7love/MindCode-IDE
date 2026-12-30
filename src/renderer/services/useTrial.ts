import { useEffect, useState } from "react";
import type { TrialStatus } from "../../shared/agentPermissions";
export const updateEvent = "mindcode:trial-change";

export function useTrial(): TrialStatus | undefined {
  const [status, set] = useState<TrialStatus>();
  useEffect(() => {
    let current = 0;
    function read(): void {
      const request = ++current;
      void window.mindcode
        ?.agentApproval?.({ kind: "trial", action: "status" })
        .then((r) => {
          if (request === current) set(r.trial);
        })
        .catch(() => {
          if (request === current) set(undefined);
        });
    }
    read();
    window.addEventListener(updateEvent, read);
    window.addEventListener("focus", read);
    return () => {
      current++;
      window.removeEventListener(updateEvent, read);
      window.removeEventListener("focus", read);
    };
  }, []);
  return status;
}

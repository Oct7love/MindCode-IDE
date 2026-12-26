import { expect, it, vi } from "vitest";
import { reviewStagedFiles } from "../../../renderer/services/codeReviewService";

it("只审查暂存区新增行，不依赖工作区文件，获取差异失败时中止", async () => {
  const diff = vi.fn().mockResolvedValue({
    success: true,
    data: "+++ b/a.ts\n@@ -2,2 +2,2 @@\n eval(old)\n-var a=1\n+var b=2\n",
  });
  const status = vi.fn().mockResolvedValue({
    success: true,
    data: [{ path: "a.ts", staged: true, status: "modified" }],
  });
  vi.stubGlobal("mindcode", { git: { diff, status } });
  try {
    const review = await reviewStagedFiles("/test");
    expect(diff).toHaveBeenCalledWith("/test", "a.ts", true);
    expect(review.issues).toMatchObject([{ line: 3, code: "var b=2" }]);
    diff.mockResolvedValueOnce({ success: false, error: "无法获取差异" });
    await expect(reviewStagedFiles("/test")).rejects.toThrow("无法获取差异");
  } finally {
    vi.unstubAllGlobals();
  }
});

/** Agent 写文件：确认时用户看到的是哪几行改动，写进去的就只能是那几行 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agentToolService } from "../../../renderer/services/agentToolService";

/** 假的磁盘：路径 → 内容和编码。GBK 存不下表情，写进去会变成问号 */
let disk: Record<string, { data: string; encoding?: string }> = {};
const writeFile = vi.fn();
const createFolder = vi.fn();
let folders: Set<string>;
/** 名字在项目里、真实位置在外面的文件夹（符号链接）：主进程按真实位置判断，会拒绝 */
let outside: Set<string>;

const write = (content: string, path = "src/a.ts"): ReturnType<typeof agentToolService.execute> =>
  agentToolService.execute("workspace_writeFile", { path, content });
const FILE = "/ws/src/a.ts";

beforeEach(() => {
  disk = {};
  folders = new Set(["/ws", "/ws/src"]);
  outside = new Set();
  writeFile
    .mockReset()
    .mockImplementation(async (path: string, data: string, encoding = "utf8") => {
      if (!folders.has(path.replace(/\/[^/]*$/, "")))
        return { success: false, error: `ENOENT: no such file or directory, open '${path}'` };
      disk[path] = {
        data: encoding === "gbk" ? data.replace(/\p{Extended_Pictographic}/gu, "?") : data,
        encoding,
      };
      return { success: true };
    });
  createFolder.mockReset().mockImplementation(async (path: string) => {
    folders.add(path);
    return { success: true };
  });
  vi.stubGlobal("mindcode", {
    fs: {
      readFile: async (path: string) =>
        path in disk ? { success: true, ...disk[path] } : { success: false, error: "ENOENT" },
      writeFile,
      createFolder,
      exists: async (path: string) =>
        outside.has(path)
          ? { success: false, error: "Access denied: path is not in the allowed scope" }
          : { success: true, data: folders.has(path) || path in disk },
    },
  });
  agentToolService.getCheckpoints().forEach((cp) => agentToolService.confirmCheckpoint(cp.id));
  agentToolService.setContext({ workspaceRoot: "/ws", getActiveFile: () => null });
});
afterEach(() => vi.unstubAllGlobals());

describe("换行符跟着原来的文件", () => {
  it.each([
    ["Windows 换行的文件", "a\r\nb\r\nc\r\n", "a\nB\nc\n", "a\r\nB\r\nc\r\n"],
    ["混着用时看哪种多", "a\r\nb\r\nc\n", "a\nB\nc\n", "a\r\nB\r\nc\r\n"],
    ["Unix 换行的文件", "a\nb\n", "a\r\nB\r\n", "a\nB\n"],
    ["原来只有一行，没有换行可循", "a", "a\nb\n", "a\nb\n"],
  ])("%s", async (_name, before, content, after) => {
    disk[FILE] = { data: before };
    expect(await write(content)).toMatchObject({ success: true });
    expect(disk[FILE].data).toBe(after);
  });
});

describe("编码跟着原来的文件", () => {
  it.each(["gbk", "utf8bom", "utf16le"])("%s 的文件写完还是 %s，撤销也是", async (encoding) => {
    disk[FILE] = { data: "// 旧\n", encoding };
    await write("// 新\n");
    expect(disk[FILE]).toEqual({ data: "// 新\n", encoding });
    const [checkpoint] = agentToolService.getCheckpoints();
    expect(await agentToolService.rollback(checkpoint.id)).toMatchObject({ success: true });
    expect(disk[FILE]).toEqual({ data: "// 旧\n", encoding });
  });

  it.each(["gbk", "utf8"])(
    "原来的内容里有读不出来的字符时一个字节都不写：编码认错了，手里的内容已经残缺，写回去和撤销都会毁掉它（当成 %s）",
    async (encoding) => {
      disk[FILE] = { data: "/* Copyright \uFFFD 2010 */\nint x;\n", encoding };
      const result = await write("/* Copyright \uFFFD 2010 */\nint y;\n");
      expect(result.success).toBe(false);
      expect(result.error).toContain("没有写入");
      expect(writeFile).not.toHaveBeenCalled();
      expect(agentToolService.getCheckpoints()).toEqual([]);
    },
  );

  it("原来的编码存不下新内容时不写，说明原因，文件保持原样，也不留待确认的修改", async () => {
    disk[FILE] = { data: "// 旧\n", encoding: "gbk" };
    const result = await write("// 好了 \u{1F389}\n");
    expect(result.success).toBe(false);
    expect(result.error).toContain("GBK");
    expect(disk[FILE]).toEqual({ data: "// 旧\n", encoding: "gbk" });
    expect(agentToolService.getCheckpoints()).toEqual([]);
  });
});

it("写入后又有人改过磁盘内容，拒绝用旧备份覆盖", async () => {
  disk[FILE] = { data: "before" };
  const result = await write("after");
  disk[FILE] = { data: "manual" };
  expect(await agentToolService.rollback(result.checkpointId!)).toMatchObject({ success: false });
  expect(disk[FILE].data).toBe("manual");
  expect(agentToolService.getCheckpoints()).toHaveLength(1);
});
it("同一文件多次写入后一次还原到最早版本", async () => {
  disk[FILE] = { data: "v1" };
  const first = await write("v2");
  await write("v3");
  expect(await agentToolService.rollback(first.checkpointId!)).toMatchObject({ success: true });
  expect(disk[FILE].data).toBe("v1");
  expect(agentToolService.getCheckpoints()).toEqual([]);
});
describe("新文件", () => {
  it("所在的文件夹还没有时先建好再写", async () => {
    expect(await write("x\n", "src/new/deep/b.ts")).toMatchObject({ success: true });
    expect(createFolder).toHaveBeenCalledWith("/ws/src/new/deep");
    expect(disk["/ws/src/new/deep/b.ts"].data).toBe("x\n");
  });

  it("上级文件夹其实指到项目外面时不建也不写：主进程对还不存在的路径不会解析符号链接", async () => {
    outside.add("/ws/linked");
    const result = await write("x\n", "linked/new/b.ts");
    expect(result).toMatchObject({ success: false });
    expect(result.error).toContain("Access denied");
    expect(createFolder).not.toHaveBeenCalled();
    expect(disk).toEqual({});
  });

  it.each(["missing/../linked/new/b.ts", "a\\..\\linked\\new\\b.ts"])(
    "路径里带 .. 时不自动建文件夹：校验的位置和真正走到的位置可能不是同一处（%s）",
    async (path) => {
      expect(await write("x\n", path)).toMatchObject({ success: false });
      expect(createFolder).not.toHaveBeenCalled();
      expect(disk).toEqual({});
    },
  );

  it("别的原因写不进去时照实报错，不去建文件夹", async () => {
    writeFile.mockResolvedValue({ success: false, error: "Access denied" });
    expect(await write("x\n", "../b.ts")).toMatchObject({ success: false, error: "Access denied" });
    expect(createFolder).not.toHaveBeenCalled();
  });
});

describe("写入确认和快照边界", () => {
  it("文件在预览后发生变化，不再复用旧确认", async () => {
    disk[FILE] = { data: "重新保存", encoding: "utf8" };
    const approved = {
      path: FILE,
      workspace: "/ws",
      original: "旧内容",
      content: "新内容",
      encoding: "utf8" as const,
    };
    const args = { path: FILE, content: approved.content };
    for (const original of ["旧内容", null]) {
      const result = await agentToolService.execute("workspace_writeFile", args, {
        ...approved,
        original,
      });
      expect(result.success).toBe(false);
    }
    disk[FILE].data = "旧内容";
    for (const changed of [
      { workspace: "/other" },
      { path: "/ws/b.ts" },
      { content: "不同内容" },
      { encoding: "gbk" as const },
    ]) {
      const result = await agentToolService.execute("workspace_writeFile", args, {
        ...approved,
        ...changed,
      });
      expect(result.success).toBe(false);
    }
    expect(writeFile).not.toHaveBeenCalled();
  });
  it("容量达到上限时不丢弃旧快照，可从最近写入恢复至最早版本", async () => {
    disk[FILE] = { data: "v0", encoding: "utf8" };
    for (let n = 1; n <= 50; n++) expect((await write("v" + n)).success).toBe(true);
    const [first] = agentToolService.getCheckpoints();
    expect((await write("v51")).success).toBe(false);
    expect(agentToolService.getCheckpoints()).toHaveLength(50);
    expect(disk[FILE].data).toBe("v50");
    expect((await agentToolService.rollback(first.id)).success).toBe(true);
    expect(disk[FILE].data).toBe("v0");
    expect(agentToolService.getCheckpoints()).toHaveLength(0);
  });
  it("外部编辑、切换工作区和改变编码都会阻止还原", async () => {
    disk[FILE] = { data: "旧", encoding: "utf8" };
    const { checkpointId } = await write("新");
    disk[FILE].data = "外部保存";
    expect((await write("覆盖")).success).toBe(false);
    disk[FILE] = { data: "新", encoding: "gbk" };
    expect((await agentToolService.rollback(checkpointId!)).success).toBe(false);
    disk[FILE].encoding = "utf8";
    agentToolService.setContext({ workspaceRoot: "/other" });
    expect((await agentToolService.rollback(checkpointId!)).success).toBe(false);
    expect(disk[FILE].data).toBe("新");
  });
});

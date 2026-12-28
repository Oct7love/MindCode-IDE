import * as http from "http";
import * as https from "https";
import { familyFor, type Format } from "../../shared/models/providers";
import { ConfigError } from "./provider-store";

function read(url: string, headers: Record<string, string>): Promise<string> {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith("https:") ? https : http;
    const req = lib.get(url, { headers }, (res) => {
      const status = res.statusCode ?? 0;
      if (status !== 200) {
        res.destroy();
        reject(
          new ConfigError(
            status === 401 || status === 403
              ? "API Key 无效或没有权限"
              : status === 404
                ? "此地址不支持模型列表，请手动添加"
                : status >= 300 && status < 400
                  ? "接口返回跳转，请检查地址"
                  : "无法读取模型列表，HTTP " + status,
          ),
        );
        return;
      }
      let size = 0;
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > 2 * 1024 * 1024) res.destroy(new ConfigError("模型列表超过 2 MB"));
        else chunks.push(chunk);
      });
      res.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      res.on("error", reject);
    });
    const timer = setTimeout(() => req.destroy(new ConfigError("获取模型列表超时")), 15000);
    req.on("close", () => clearTimeout(timer));
    req.on("error", reject);
  });
}

export async function listModels(
  { format, baseUrl, key }: { format: Format; baseUrl: string; key: string },
  get = read,
): Promise<string[]> {
  const anthropic = format === "anthropic";
  const url = baseUrl + (anthropic ? "/v1/models?limit=1000" : "/models");
  const headers: Record<string, string> = anthropic
    ? { "x-api-key": key, "anthropic-version": "2023-06-01" }
    : { Authorization: "Bearer " + key };
  let raw: string;
  try {
    raw = await get(url, headers);
  } catch (e) {
    if (e instanceof ConfigError) throw e;
    throw new ConfigError("连接失败，请检查网络和接口地址");
  }
  try {
    const data: unknown[] = JSON.parse(raw).data;
    if (
      !Array.isArray(data) ||
      data.some((item) => typeof (item as { id?: unknown })?.id !== "string")
    )
      throw Error();
    const ids = data
      .map((item) => (item as { id?: unknown })?.id)
      .filter((id): id is string => typeof id === "string" && !!familyFor(id) && !id.includes(key));
    return [...new Set(ids)].sort();
  } catch {
    throw new ConfigError("接口未返回有效模型列表，请检查地址或手动添加");
  }
}

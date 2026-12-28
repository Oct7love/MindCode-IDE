import type OpenAI from "openai";
import type { ResponseInputItem, ResponseOutputItem } from "openai/resources/responses/responses";
import type { ChatMessage, ToolCallbacks, ToolSchema } from "@shared/types/ai";
import { previousRound, rememberRound, parseCalls, imageUrls } from "./tool-rounds";
import { replyEndError } from "./reply-end";

function inputItems(messages: ChatMessage[], target: string): ResponseInputItem[] {
  const input: ResponseInputItem[] = [];
  for (const message of messages) {
    const { role, content, toolCalls, toolCallId } = message;
    const previous = previousRound(target, message);
    if (previous?.protocol === "responses") {
      input.push(...previous.output);
    } else if (role === "tool") {
      if (!toolCallId) throw new Error("工具结果缺少 ID");
      input.push({ type: "function_call_output", call_id: toolCallId, output: content });
    } else if (message.images?.length) {
      input.push({
        role: "user",
        content: [
          { type: "input_text", text: content },
          ...imageUrls(message).map((image_url) => ({
            type: "input_image" as const,
            image_url,
            detail: "auto" as const,
          })),
        ],
      });
    } else {
      if (content || !toolCalls?.length) input.push({ role, content });
      for (const call of toolCalls ?? [])
        input.push({
          type: "function_call",
          call_id: call.id,
          name: call.name,
          arguments: JSON.stringify(call.arguments),
        });
    }
  }
  return input;
}

export async function streamResponses(
  client: OpenAI,
  model: string,
  target: string,
  limit: number,
  messages: ChatMessage[],
  tools: ToolSchema[],
  cb: ToolCallbacks,
): Promise<boolean> {
  const stream = await client.responses.create(
    {
      model,
      stream: true,
      store: false,
      max_output_tokens: limit,
      input: inputItems(messages, target),
      tools: tools.map((t) => ({
        type: "function",
        name: t.name,
        description: t.description,
        parameters: t.parameters,
        strict: false,
      })),
    },
    { signal: cb.signal },
  );
  let text = "";
  let output: ResponseOutputItem[] | undefined;
  for await (const event of stream) {
    if (event.type === "response.output_text.delta") {
      text += event.delta;
      cb.onToken(event.delta);
    } else if (event.type === "response.completed") {
      if (event.response.status && event.response.status !== "completed")
        throw new Error("工具响应未完成");
      output = event.response.output;
    } else if (
      event.type === "response.failed" ||
      event.type === "response.incomplete" ||
      event.type === "error"
    ) {
      throw new Error("模型响应中断，未执行工具");
    }
  }
  cb.signal?.throwIfAborted();
  // 只消费完成事件的完整输出。增量参数、并行调用或断流时绝不提前执行。
  if (!output) throw new Error("模型响应未完成");
  const raw: { id: string; name: string; args: string }[] = [];
  let finalText = "",
    refused = false;
  for (const item of output) {
    if (item.type === "function_call") {
      if (item.status && item.status !== "completed") throw new Error("工具参数未完成");
      raw.push({ id: item.call_id, name: item.name, args: item.arguments });
    } else if (item.type === "message") {
      for (const part of item.content) {
        if (part.type === "refusal") refused = true;
        if (part.type === "output_text") finalText += part.text;
      }
    } else if (item.type !== "reasoning") throw new Error("模型返回未声明的工具");
  }
  const error = replyEndError({
    refused,
    hitLimit: false,
    finished: true,
    hasText: !!(text || finalText),
    toolCalls: raw.length,
  });
  if (error) throw error;
  if (!text && finalText) {
    text = finalText;
    cb.onToken(text);
  }
  if (!text && !raw.length) throw new Error("模型没有返回回答");
  const calls = parseCalls(raw, tools);
  if (calls.length) {
    rememberRound(target, calls, { protocol: "responses", output });
    cb.onToolCall(calls);
  }
  cb.onComplete(text);
  return !!calls.length;
}

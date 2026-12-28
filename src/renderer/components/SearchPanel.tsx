/**
 * 搜索面板（侧栏）：在工作区文件里搜索文字，可以整批替换。
 * fs:searchInFiles 返回的 file 是绝对路径，relativePath 是相对工作区的路径；主进程的搜索不分大小写，
 * “区分大小写”在这里对结果再筛一遍。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EncodingId } from "../../shared/types/encoding";
import type { SearchMatch } from "../../shared/types/ipc";
import { useFileStore } from "../stores";
import { McIcons } from "./McIcons";
import { excerpt } from "./searchExcerpt";
import "./SearchPanel.css";

const MAX_RESULTS = 200;
/** 默认展开前几个文件的结果 */
const EXPANDED_BY_DEFAULT = 5;

interface FileResult {
  filePath: string;
  name: string;
  dir: string;
  matches: SearchMatch[];
}

interface Props {
  workspacePath: string | null;
  onOpenFile: (path: string, name: string, position?: { line: number; column: number }) => void;
}

function toRegExp(query: string, caseSensitive: boolean, capture = false): RegExp {
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(capture ? `(${escaped})` : escaped, caseSensitive ? "g" : "gi");
}

function highlight(text: string, query: string, caseSensitive: boolean): React.ReactNode {
  if (!query) return text;
  // 按带捕获组的正则拆分后，奇数位就是命中的片段
  return text.split(toRegExp(query, caseSensitive, true)).map((part, i) =>
    i % 2 === 1 ? (
      <mark key={i} className="search-hit">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

function groupByFile(hits: SearchMatch[]): FileResult[] {
  const map = new Map<string, FileResult>();
  for (const hit of hits) {
    if (!hit.file) continue;
    let entry = map.get(hit.file);
    if (!entry) {
      const rel = (hit.relativePath || hit.file).replace(/\\/g, "/");
      const cut = rel.lastIndexOf("/");
      entry = {
        filePath: hit.file,
        name: rel.slice(cut + 1),
        dir: cut > 0 ? rel.slice(0, cut) : "",
        matches: [],
      };
      map.set(hit.file, entry);
    }
    entry.matches.push(hit);
  }
  return Array.from(map.values());
}

/** 同一行里的多次命中只显示一行，点了去第一处；命中次数仍照实计 */
function oncePerLine(matches: SearchMatch[]): SearchMatch[] {
  return matches.filter((m, i) => i === 0 || matches[i - 1].line !== m.line);
}

export const SearchPanel: React.FC<Props> = ({ workspacePath, onOpenFile }) => {
  const [query, setQuery] = useState("");
  /** 当前结果对应的关键词：高亮、筛选和替换都以它为准，而不是输入框里还没搜的文字 */
  const [searchedQuery, setSearchedQuery] = useState("");
  const [hits, setHits] = useState<SearchMatch[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [showReplace, setShowReplace] = useState(false);
  const [replaceText, setReplaceText] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [replaceFailures, setReplaceFailures] = useState(0);
  /** 因为有未保存修改而跳过的文件数 */
  const [replaceSkipped, setReplaceSkipped] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestRef = useRef(0);

  useEffect(() => {
    inputRef.current?.focus();
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const doSearch = useCallback(
    async (q: string) => {
      const request = ++requestRef.current;
      if (!q.trim() || !workspacePath || !window.mindcode?.fs?.searchInFiles) {
        setHits([]);
        setSearchedQuery("");
        setError(null);
        setSearching(false);
        return;
      }
      setSearching(true);
      let found: SearchMatch[] = [];
      let failure: string | null = null;
      try {
        const res = await window.mindcode.fs.searchInFiles({
          workspacePath,
          query: q,
          maxResults: MAX_RESULTS,
        });
        if (res?.success && res.data) found = res.data;
        else failure = res?.error || "未知错误";
      } catch (err) {
        failure = err instanceof Error ? err.message : String(err);
      }
      // 更晚发出的搜索已经在路上或已经回来：这次的结果作废
      if (request !== requestRef.current) return;
      setHits(found);
      setSearchedQuery(q);
      setError(failure);
      setExpanded(
        new Set(
          groupByFile(found)
            .slice(0, EXPANDED_BY_DEFAULT)
            .map((r) => r.filePath),
        ),
      );
      setSearching(false);
    },
    [workspacePath],
  );

  // 换了工作区：旧结果作废，还在路上的搜索也作废
  useEffect(() => {
    requestRef.current++;
    if (timerRef.current) clearTimeout(timerRef.current);
    setHits([]);
    setSearchedQuery("");
    setError(null);
    setSearching(false);
    setReplaceFailures(0);
    setReplaceSkipped(0);
  }, [workspacePath]);

  const onChange = useCallback(
    (v: string) => {
      setQuery(v);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => doSearch(v), 300);
    },
    [doSearch],
  );

  const searchNow = (): void => {
    if (timerRef.current) clearTimeout(timerRef.current);
    void doSearch(query);
  };

  const results = useMemo(
    () =>
      groupByFile(
        caseSensitive
          ? hits.filter(
              (hit) =>
                hit.text.includes(searchedQuery) ||
                // 主进程给的行文字去了首尾空白、只留 200 字；看不全的不能断定大小写不一致
                hit.text.length >= 200 ||
                searchedQuery !== searchedQuery.trim(),
            )
          : hits,
      ),
    [hits, caseSensitive, searchedQuery],
  );
  const total = results.reduce((sum, file) => sum + file.matches.length, 0);

  const toggle = (fp: string): void =>
    setExpanded((p) => {
      const n = new Set(p);
      if (n.has(fp)) n.delete(fp);
      else n.add(fp);
      return n;
    });

  const open = (file: FileResult, match: SearchMatch): void => {
    // 路径原样传：文件树和标签都按系统原样的路径比较
    onOpenFile(file.filePath, file.name, {
      line: match.line,
      column: match.column,
    });
  };

  /** 替换一个文件；读不到或写不进去返回 false */
  const replaceInFile = useCallback(
    async (filePath: string): Promise<boolean> => {
      const fs = window.mindcode?.fs;
      if (!fs) return false;
      const readRes = await fs.readFile(filePath);
      if (!readRes?.success || typeof readRes.data !== "string") return false;
      // 用函数给出替换内容：替换文字里的 $& 之类不会被当成特殊记号
      const next = readRes.data.replace(toRegExp(searchedQuery, caseSensitive), () => replaceText);
      if (next === readRes.data) return true;
      // 解码时已经丢了字符（编码没认对）：写回去会毁掉原文件
      if (readRes.lossless === false || readRes.data.includes("\uFFFD")) return false;
      const writeRes = await fs.writeFile(filePath, next, readRes.encoding as EncodingId);
      if (!writeRes?.success) return false;
      // 开着的标签直接换成新内容，否则之后一保存就把替换结果盖回去
      const store = useFileStore.getState();
      const tab = store.openFiles.find((f) => f.path === filePath && !f.isPreview);
      if (tab && !tab.isDirty) store.reloadFromDisk(tab.id, next, readRes.encoding);
      return true;
    },
    [searchedQuery, replaceText, caseSensitive],
  );

  const truncated = hits.length >= MAX_RESULTS;
  /** 不能替换的原因；null 表示可以。结果必须对应输入框里现在的关键词，而且是完整的 */
  let replaceBlocked: string | null = null;
  if (searching || query !== searchedQuery) replaceBlocked = "等搜索完成后再替换";
  else if (results.length === 0) replaceBlocked = "没有可替换的内容";
  else if (truncated)
    replaceBlocked = `结果超过 ${MAX_RESULTS} 个，没有全部列出，请先用更具体的关键词缩小范围`;

  const replaceAll = useCallback(async () => {
    if (replaceBlocked) return;
    const confirmed = window.confirm(
      `把 ${results.length} 个文件里的“${searchedQuery}”${replaceText ? `替换为“${replaceText}”` : "全部删除"}？会直接写入磁盘，不能撤销。`,
    );
    if (!confirmed) return;
    setReplacing(true);
    let failures = 0;
    let skipped = 0;
    for (const file of results) {
      const dirty = useFileStore
        .getState()
        .openFiles.some((f) => f.path === file.filePath && f.isDirty);
      if (dirty) {
        skipped++;
        continue;
      }
      const ok = await replaceInFile(file.filePath).catch(() => false);
      if (!ok) failures++;
    }
    setReplaceFailures(failures);
    setReplaceSkipped(skipped);
    setReplacing(false);
    void doSearch(searchedQuery);
  }, [replaceBlocked, replaceText, searchedQuery, results, replaceInFile, doSearch]);

  if (!workspacePath) {
    return <div className="search-panel search-panel-empty">先打开一个文件夹，再在其中搜索</div>;
  }

  let summary: string;
  if (error) summary = `搜索失败：${error}`;
  else if (searching) summary = "正在搜索…";
  else if (!searchedQuery) summary = "输入关键词开始搜索";
  else if (total === 0)
    summary = truncated
      ? `前 ${MAX_RESULTS} 个结果里没有大小写一致的，请换更具体的关键词`
      : "没有结果";
  else {
    const partial = truncated ? `（只显示前 ${MAX_RESULTS} 个）` : "";
    summary = `${total} 个结果，${results.length} 个文件${partial}`;
  }

  return (
    <div className="search-panel">
      <div className="search-inputs">
        <button
          type="button"
          className={`mc-icon-button search-replace-toggle${showReplace ? " open" : ""}`}
          aria-label="替换"
          aria-expanded={showReplace}
          title={showReplace ? "收起替换" : "展开替换"}
          onClick={() => setShowReplace(!showReplace)}
        >
          <McIcons.ChevronRight size={14} />
        </button>
        <div className="search-fields">
          <div className="search-field">
            <input
              ref={inputRef}
              type="text"
              className="search-input"
              value={query}
              placeholder="在文件中搜索"
              aria-label="在文件中搜索"
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229)
                  searchNow();
              }}
            />
            <button
              type="button"
              className="search-option"
              aria-pressed={caseSensitive}
              aria-label="区分大小写"
              title="区分大小写"
              onClick={() => setCaseSensitive(!caseSensitive)}
            >
              Aa
            </button>
          </div>
          {showReplace && (
            <div className="search-field">
              <input
                type="text"
                className="search-input"
                value={replaceText}
                placeholder="替换为"
                aria-label="替换为"
                onChange={(e) => setReplaceText(e.target.value)}
              />
            </div>
          )}
        </div>
      </div>

      <div className="search-summary">
        <span className={error ? "search-error" : undefined} role="status">
          {summary}
        </span>
        {showReplace && (
          <button
            type="button"
            className="mc-button search-replace-all"
            onClick={replaceAll}
            disabled={replacing || replaceBlocked !== null}
            title={replaceBlocked ?? undefined}
          >
            {replacing ? "正在替换…" : "全部替换"}
          </button>
        )}
      </div>
      {replaceFailures > 0 && (
        <div className="search-summary search-error">有 {replaceFailures} 个文件没有替换成功</div>
      )}

      {replaceSkipped > 0 && (
        <div className="search-summary">{replaceSkipped} 个文件有未保存的修改，已跳过</div>
      )}

      <div className="search-results">
        {results.map((file) => {
          const isOpen = expanded.has(file.filePath);
          return (
            <div key={file.filePath}>
              <button
                type="button"
                className="search-file"
                aria-expanded={isOpen}
                title={file.dir ? `${file.dir}/${file.name}` : file.name}
                onClick={() => toggle(file.filePath)}
              >
                {isOpen ? <McIcons.ChevronDown size={12} /> : <McIcons.ChevronRight size={12} />}
                <span className="search-file-name">{file.name}</span>
                {file.dir && <span className="search-file-dir">{file.dir}</span>}
                <span className="search-file-count">{file.matches.length}</span>
              </button>
              {isOpen &&
                oncePerLine(file.matches).map((m) => (
                  <button
                    type="button"
                    key={m.line}
                    className="search-match"
                    title={`第 ${m.line} 行`}
                    onClick={() => open(file, m)}
                  >
                    <span className="search-match-line">{m.line}</span>
                    <span className="search-match-text">
                      {highlight(
                        excerpt(m.text.trim(), searchedQuery, caseSensitive),
                        searchedQuery,
                        caseSensitive,
                      )}
                    </span>
                  </button>
                ))}
            </div>
          );
        })}
      </div>
    </div>
  );
};

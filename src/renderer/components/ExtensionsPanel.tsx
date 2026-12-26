/**
 * ExtensionsPanel - 扩展管理面板
 *
 * 提供扩展搜索、安装/卸载、推荐列表等功能。
 * 数据来源于 Open VSX 市场。
 */
import React, { useState, useCallback, useEffect } from "react";
import { marketplaceService, type ExtensionInfo } from "../../core/plugins/marketplace";
import { extensionMeta } from "../utils/extensionMeta";
import { ExtensionMarketplace } from "./ExtensionMarketplace";
import { McIcons } from "./McIcons";
import "./ExtensionsPanel.css";

/** 推荐列表显示的最大数量 */
const MAX_FEATURED_COUNT = 6;

const ExtensionIcon: React.FC<{ ext: ExtensionInfo }> = ({ ext }) => (
  <span className="ext-item-icon">
    {ext.iconUrl ? (
      <img src={ext.iconUrl} alt="" className="ext-icon-img" />
    ) : (
      <McIcons.Extensions size={16} />
    )}
  </span>
);

export const ExtensionsPanel: React.FC = React.memo(() => {
  const [search, setSearch] = useState("");
  const [installed, setInstalled] = useState<ExtensionInfo[]>([]);
  const [featured, setFeatured] = useState<ExtensionInfo[]>([]);
  const [loading, setLoading] = useState<string | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showMarketplace, setShowMarketplace] = useState(false);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setLoadFailed(false);
    try {
      setInstalled(marketplaceService.getInstalled());
      const list = search
        ? await marketplaceService.search(search)
        : await marketplaceService.getFeatured();
      setFeatured(list.slice(0, MAX_FEATURED_COUNT));
    } catch (err) {
      console.error("[Extensions] 加载失败:", err);
      setLoadFailed(true);
    } finally {
      setIsLoading(false);
    }
  }, [search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleInstall = async (ext: ExtensionInfo) => {
    setLoading(ext.id);
    setFailedId(null);
    const ok = await marketplaceService.install(ext.id);
    if (!ok) setFailedId(ext.id);
    await loadData();
    setLoading(null);
  };

  const handleUninstall = async (ext: ExtensionInfo) => {
    setLoading(ext.id);
    await marketplaceService.uninstall(ext.id);
    await loadData();
    setLoading(null);
  };

  const closeMarketplace = (): void => {
    setShowMarketplace(false);
    loadData();
  };

  return (
    <div className="extensions-panel">
      <div className="ext-search-box">
        <input
          type="search"
          placeholder="搜索扩展"
          aria-label="搜索扩展"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="ext-search-input"
        />
      </div>

      <div className="ext-scroll">
        {installed.length > 0 && (
          <div className="ext-section">
            <div className="ext-section-title">已安装（{installed.length}）</div>
            {installed.map((ext) => (
              <div key={ext.id} className="ext-item">
                <ExtensionIcon ext={ext} />
                <div className="ext-item-info">
                  <div className="ext-item-name" title={ext.displayName}>
                    {ext.displayName}
                  </div>
                  <div className="ext-item-meta">{ext.author}</div>
                </div>
                <button
                  type="button"
                  className="mc-icon-button"
                  title="卸载"
                  aria-label={`卸载 ${ext.displayName}`}
                  onClick={() => handleUninstall(ext)}
                  disabled={loading === ext.id}
                >
                  <McIcons.Trash size={14} />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="ext-section">
          <div className="ext-section-title">{search ? "搜索结果" : "推荐（Open VSX）"}</div>
          {loadFailed ? (
            <div className="ext-state">
              <span>扩展列表加载失败</span>
              <button type="button" className="mc-button" onClick={loadData}>
                重试
              </button>
            </div>
          ) : isLoading && featured.length === 0 ? (
            <div className="ext-state">正在加载…</div>
          ) : featured.length === 0 ? (
            <div className="ext-state">{search ? "没有匹配的扩展" : "暂时没有推荐的扩展"}</div>
          ) : (
            featured.map((ext) => (
              <div key={ext.id} className="ext-item">
                <ExtensionIcon ext={ext} />
                <div className="ext-item-info">
                  <div className="ext-item-name" title={ext.displayName}>
                    {ext.displayName}
                  </div>
                  <div className="ext-item-meta">
                    {failedId === ext.id ? (
                      <span className="ext-item-error">安装失败</span>
                    ) : (
                      extensionMeta(ext)
                    )}
                  </div>
                </div>
                {ext.installed ? (
                  <span className="ext-item-installed">已安装</span>
                ) : (
                  <button
                    type="button"
                    className="mc-button ext-item-install"
                    aria-label={`安装 ${ext.displayName}`}
                    onClick={() => handleInstall(ext)}
                    disabled={loading === ext.id}
                  >
                    {loading === ext.id ? "安装中…" : "安装"}
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      <div className="ext-panel-footer">
        <button
          type="button"
          className="mc-button ext-open-marketplace"
          onClick={() => setShowMarketplace(true)}
        >
          <McIcons.Extensions size={14} />
          打开扩展市场
        </button>
      </div>
      <ExtensionMarketplace isOpen={showMarketplace} onClose={closeMarketplace} />
    </div>
  );
});

ExtensionsPanel.displayName = "ExtensionsPanel";

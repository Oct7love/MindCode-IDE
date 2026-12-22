import React from "react";
import { McIcons, type McIconProps } from "./McIcons";
import "./ActivityBar.css";

export type SidebarTab = "files" | "search" | "git" | "ext" | "debug" | "settings";

interface ActivityBarProps {
  tab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  /** 有改动的文件数；大于 0 时在源代码管理按钮上显示角标 */
  gitChangeCount?: number;
}

interface ActivityItem {
  tab: SidebarTab;
  label: string;
  testId: string;
  Icon: React.FC<McIconProps>;
}

const TOP_ITEMS: ActivityItem[] = [
  { tab: "files", label: "资源管理器", testId: "activity-explorer", Icon: McIcons.Files },
  { tab: "search", label: "搜索", testId: "activity-search", Icon: McIcons.Search },
  { tab: "git", label: "源代码管理", testId: "activity-git", Icon: McIcons.SourceControl },
  { tab: "debug", label: "运行和调试", testId: "activity-debug", Icon: McIcons.Debug },
  { tab: "ext", label: "扩展", testId: "activity-extensions", Icon: McIcons.Extensions },
];

const BOTTOM_ITEMS: ActivityItem[] = [
  { tab: "settings", label: "设置", testId: "activity-settings", Icon: McIcons.Settings },
];

export const ActivityBar: React.FC<ActivityBarProps> = ({ tab, onTabChange, gitChangeCount }) => {
  const renderItem = (item: ActivityItem): React.ReactElement => {
    const isActive = tab === item.tab;
    const badge = item.tab === "git" && gitChangeCount && gitChangeCount > 0 ? gitChangeCount : 0;
    return (
      <button
        key={item.tab}
        type="button"
        className={`activity-action${isActive ? " active" : ""}`}
        onClick={() => onTabChange(item.tab)}
        title={item.label}
        aria-label={badge > 0 ? `${item.label}，${badge} 处改动` : item.label}
        aria-current={isActive ? "page" : undefined}
        data-testid={item.testId}
      >
        <item.Icon />
        {badge > 0 && (
          <span className="activity-badge" data-testid="activity-git-badge">
            {badge > 99 ? "99+" : badge}
          </span>
        )}
      </button>
    );
  };

  return (
    <nav className="activitybar" data-testid="activity-bar" aria-label="主导航">
      <div className="activitybar-top">{TOP_ITEMS.map(renderItem)}</div>
      <div className="activitybar-bottom">{BOTTOM_ITEMS.map(renderItem)}</div>
    </nav>
  );
};

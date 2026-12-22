/**
 * 变量列表：显示当前作用域的变量，有子项的可以展开
 */

import React, { useState } from "react";
import type { Variable } from "../../../core/debugger";
import { McIcons } from "../McIcons";

interface VariablesViewProps {
  variables: Variable[];
}

export const VariablesView: React.FC<VariablesViewProps> = ({ variables }) => {
  const [expandedVars, setExpandedVars] = useState<Set<string>>(new Set());

  const toggleExpand = (varName: string): void => {
    setExpandedVars((prev) => {
      const next = new Set(prev);
      if (next.has(varName)) {
        next.delete(varName);
      } else {
        next.add(varName);
      }
      return next;
    });
  };

  const renderVariable = (variable: Variable, level = 0): React.ReactNode => {
    const children = variable.children ?? [];
    const hasChildren = children.length > 0;
    const isExpanded = expandedVars.has(variable.name);
    const indent = { paddingLeft: `${12 + level * 12}px` };
    const cells = (
      <>
        <span className="debug-variable-chevron">
          {hasChildren &&
            (isExpanded ? <McIcons.ChevronDown size={12} /> : <McIcons.ChevronRight size={12} />)}
        </span>
        <span className="debug-variable-name">{variable.name}</span>
        <span className="debug-variable-separator">:</span>
        <span className="debug-variable-type">{variable.type}</span>
        <span className="debug-variable-value">{variable.value}</span>
      </>
    );

    return (
      <div key={variable.name} className="debug-variable">
        {hasChildren ? (
          <button
            type="button"
            className="debug-variable-row"
            style={indent}
            aria-expanded={isExpanded}
            onClick={() => toggleExpand(variable.name)}
          >
            {cells}
          </button>
        ) : (
          <div className="debug-variable-row" style={indent}>
            {cells}
          </div>
        )}
        {isExpanded && children.map((child) => renderVariable(child, level + 1))}
      </div>
    );
  };

  if (variables.length === 0) return <div className="debug-state">当前作用域没有变量</div>;

  return <div className="debug-list">{variables.map((v) => renderVariable(v))}</div>;
};

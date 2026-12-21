import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MindCodeLogo } from "../../../renderer/components/MindCodeLogo";

describe("MindCodeLogo", () => {
  it("是带名称的图像，默认 18px", () => {
    render(<MindCodeLogo />);
    const logo = screen.getByRole("img", { name: "MindCode" });
    expect(logo.getAttribute("width")).toBe("18");
    expect(logo.getAttribute("height")).toBe("18");
  });

  it("按 size 缩放", () => {
    render(<MindCodeLogo size={38} />);
    const logo = screen.getByRole("img", { name: "MindCode" });
    expect(logo.getAttribute("width")).toBe("38");
    expect(logo.getAttribute("height")).toBe("38");
  });

  it("纯几何：没有滤镜、渐变、内联样式", () => {
    const { container } = render(<MindCodeLogo className="brand" />);
    expect(container.querySelector("filter, linearGradient, radialGradient")).toBeNull();
    const svg = container.querySelector("svg") as SVGSVGElement;
    expect(svg.getAttribute("style")).toBeNull();
    expect(svg.classList.contains("brand")).toBe(true);
  });

  it("使用规格指定的三种品牌色", () => {
    const { container } = render(<MindCodeLogo />);
    const html = container.innerHTML.toLowerCase();
    expect(html).toContain("#161924");
    expect(html).toContain("#eceef4");
    expect(html).toContain("#7c86ff");
  });
});

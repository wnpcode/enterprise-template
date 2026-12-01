import { render, screen } from "@testing-library/react";
import { badgeVariants } from "../../generated/tokens";
import { expectNoA11yViolations } from "../../test/axe";
import { Badge } from "./Badge";

describe("Badge", () => {
  it("defaults to neutral", () => {
    render(<Badge>New</Badge>);
    expect(screen.getByText("New")).toHaveAttribute("data-variant", "neutral");
  });

  it.each(badgeVariants)("renders %s variant", (variant) => {
    render(<Badge variant={variant}>Label</Badge>);
    expect(screen.getByText("Label")).toHaveAttribute("data-variant", variant);
  });

  it("merges className and spreads props", () => {
    render(
      <Badge className="extra" data-testid="b">
        Label
      </Badge>,
    );
    expect(screen.getByTestId("b")).toHaveClass("extra", "rounded-(--ds-badge-radius)");
  });

  it("has no a11y violations", async () => {
    const { container } = render(<Badge variant="success">Active</Badge>);
    await expectNoA11yViolations(container);
  });
});

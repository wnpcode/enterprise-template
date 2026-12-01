import { createRef } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buttonSizes, buttonVariants } from "../../generated/tokens";
import { expectNoA11yViolations } from "../../test/axe";
import { Button } from "./Button";

describe("Button", () => {
  it("defaults to type=button", () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute("type", "button");
  });

  it("allows overriding type", () => {
    render(<Button type="submit">Save</Button>);
    expect(screen.getByRole("button")).toHaveAttribute("type", "submit");
  });

  it("applies primary/md by default", () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole("button")).toHaveAttribute("data-variant", "primary");
    expect(screen.getByRole("button")).toHaveAttribute("data-size", "md");
  });

  it.each(buttonVariants)("applies %s variant", (variant) => {
    render(<Button variant={variant}>Go</Button>);
    expect(screen.getByRole("button")).toHaveAttribute("data-variant", variant);
  });

  it.each(buttonSizes)("applies %s size", (size) => {
    render(<Button size={size}>Go</Button>);
    expect(screen.getByRole("button")).toHaveAttribute("data-size", size);
  });

  it("merges className and lets it override", () => {
    render(<Button className="h-20 custom">Go</Button>);
    const button = screen.getByRole("button");
    expect(button).toHaveClass("custom", "h-20");
    expect(button).not.toHaveClass("h-(--ds-button-height)");
  });

  it("lets className override the token colors and radius", () => {
    render(<Button className="rounded-full bg-muted">Go</Button>);
    const button = screen.getByRole("button");
    expect(button).not.toHaveClass("rounded-(--ds-button-radius)");
    expect(button).not.toHaveClass("bg-(color:--ds-button-bg)");
    expect(button).toHaveClass("text-(color:--ds-button-fg)", "text-(length:--ds-button-font-size)");
  });

  it("fires onClick", async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Go</Button>);
    await userEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("blocks click when disabled", async () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Go
      </Button>,
    );
    await userEvent.click(screen.getByRole("button"));
    expect(onClick).not.toHaveBeenCalled();
  });

  it("loading sets aria-busy, disables, keeps name and blocks click", async () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Save
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Save" });
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toBeDisabled();
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("is not busy when not loading", () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole("button")).not.toHaveAttribute("aria-busy");
  });

  it("activates with keyboard", async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Go</Button>);
    await userEvent.tab();
    expect(screen.getByRole("button")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("renders leading and trailing", () => {
    render(
      <Button leading={<i data-testid="lead" />} trailing={<i data-testid="trail" />}>
        Go
      </Button>,
    );
    expect(screen.getByTestId("lead")).toBeInTheDocument();
    expect(screen.getByTestId("trail")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Go" })).toBeInTheDocument();
  });

  it("replaces leading with spinner while loading", () => {
    render(
      <Button loading leading={<i data-testid="lead" />}>
        Go
      </Button>,
    );
    expect(screen.queryByTestId("lead")).not.toBeInTheDocument();
  });

  it("forwards ref", () => {
    const ref = createRef<HTMLButtonElement>();
    render(<Button ref={ref}>Go</Button>);
    expect(ref.current).toBe(screen.getByRole("button"));
  });

  it("has no a11y violations", async () => {
    const { container } = render(
      <Button leading={<i />} trailing={<i />}>
        Save
      </Button>,
    );
    await expectNoA11yViolations(container);
  });

  it("has no a11y violations while loading", async () => {
    const { container } = render(<Button loading>Save</Button>);
    await expectNoA11yViolations(container);
  });
});

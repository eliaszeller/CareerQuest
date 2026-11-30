import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Sources } from "./Sources";

describe("Sources", () => {
  it("credits every dataset with its license", () => {
    render(<Sources onBack={vi.fn()} />);
    expect(screen.getByRole("link", { name: "CC BY 4.0" })).toHaveAttribute("href", "https://creativecommons.org/licenses/by/4.0/");
    expect(screen.getByRole("link", { name: "CC BY-SA 4.0" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Apache 2.0" })).toBeInTheDocument();
    expect(screen.getByText(/USDOL\/ETA has not approved, endorsed, or tested/)).toBeInTheDocument();
    expect(screen.getByText(/not redistributed/)).toBeInTheDocument();
  });

  it("credits BLS and College Board with their terms", () => {
    render(<Sources onBack={vi.fn()} />);
    expect(screen.getByRole("link", { name: /BLS Employment Projections/ })).toHaveAttribute("href", "https://www.bls.gov/emp/tables.htm");
    expect(screen.getByRole("link", { name: "Public domain" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Trends in College Pricing and Student Aid 2025" })).toBeInTheDocument();
    expect(screen.getByText(/Cited figures/)).toBeInTheDocument();
    expect(screen.getByText(/sticker\) prices before financial aid/)).toBeInTheDocument();
  });
});

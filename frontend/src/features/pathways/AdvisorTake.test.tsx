import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdvisorTake } from "./AdvisorTake";
import type { AdvisorResponse } from "./contract";
import { quoteTrailName } from "./model";
import { blueTrail, fakeFetch, greenTrail } from "./testData";

const reply: AdvisorResponse = {
  recommended_trail: "blue", generated_by: "template", model: null,
  facts: [{ id: "F1", text: "Blue trail: 4 years to first paycheck." }],
  points: [{ text: "The blue trail, Four-year nursing degree, is the only trail we can show for this job from where you are now.", facts: ["F1"] }],
};
const request = { soc: "29-1141.00", life_stage: "college", study: "public_in_state" } as const;

afterEach(() => vi.unstubAllGlobals());

describe("Advisor’s take with one trail", () => {
  it("asks plainly, with nothing to lean toward, and quotes the trail's name", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/advisor": reply })));
    render(<AdvisorTake request={request} trails={[blueTrail]} selected="blue" onRecommend={vi.fn()} preference={null} onPreference={vi.fn()} />);
    expect(screen.queryByRole("group", { name: "What should it lean toward?" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Balanced" })).not.toBeInTheDocument();
    expect(screen.getByText("There’s one trail to this job from where you are. Ask for a plain read on it.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ask the advisor" }));
    expect(await screen.findByText("The blue trail (“Four-year nursing degree”) is the only trail we can show for this job from where you are now.")).toBeInTheDocument();
    const call = vi.mocked(fetch).mock.calls.find(([url]) => String(url).endsWith("/advisor"));
    expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({ preference: "balanced" });
    // The facts are plain sentences under one disclosure, with no fact numbers.
    const facts = screen.getByText("Where this comes from").closest("details")!;
    expect(within(facts).getByText("Blue trail: 4 years to first paycheck.")).toBeInTheDocument();
    expect(screen.queryByText("F1")).not.toBeInTheDocument();
  });

  it("still asks what to lean toward when there is more than one trail", () => {
    render(<AdvisorTake request={request} trails={[blueTrail, greenTrail]} selected={null} onRecommend={vi.fn()} preference={null} onPreference={vi.fn()} />);
    expect(screen.getByRole("group", { name: "What should it lean toward?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ask the advisor" })).toBeDisabled();
  });
});

describe("quoting a trail's name in the advisor's words", () => {
  it("changes only the exact opening the advisor writes", () => {
    expect(quoteTrailName("The blue trail, Four-year nursing degree, is the standard route for this job.", [blueTrail])).toBe("The blue trail (“Four-year nursing degree”) is the standard route for this job.");
    expect(quoteTrailName("A cost of the blue trail: four years before nursing pay.", [blueTrail])).toBe("A cost of the blue trail: four years before nursing pay.");
    expect(quoteTrailName("The green trail, Four-year nursing degree, is slower.", [blueTrail])).toBe("The green trail, Four-year nursing degree, is slower.");
  });
});

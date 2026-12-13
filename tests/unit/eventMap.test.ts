import { describe, expect, it } from "vitest";
import { EVENT } from "@/lib/event";

// The hall's name alone once matched a St. Michael's hall in Britain.
describe("venue map", () => {
  it("links to the hall's own Google Maps listing", () => {
    const url = new URL(EVENT.mapLink);
    expect(url.origin + url.pathname).toBe("https://www.google.com/maps/search/");
    expect(url.searchParams.get("api")).toBe("1");
    expect(url.searchParams.get("query_place_id")).toBe("ChIJxyVFrP0MCDsRmx4L7ljsS1k");
    expect(url.searchParams.get("query")).toBe(EVENT.mapQuery);
  });

  it("searches with the city, state and country", () => {
    expect(EVENT.mapQuery).toMatch(/Chembumukku.*Kochi, Kerala 682021, India$/);
  });
});

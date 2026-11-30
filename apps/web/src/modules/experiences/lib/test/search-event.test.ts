import { describe, expect, it } from "vitest";

import { getSearchEventProps } from "../search-event";

describe("search analytics event (#48)", () => {
  it("keeps a known city and the category, never the query text", () => {
    expect(
      getSearchEventProps(
        { q: "sara@mail.com", city: "Riyadh", category: "DESERT" },
        4,
      ),
    ).toEqual({
      hasQuery: true,
      hasDate: false,
      city: "Riyadh",
      category: "DESERT",
      results: 4,
    });
  });

  it.each(["sara@mail.com", "Sara Al-Harbi", "toString", "riyadh"])(
    "drops a city that is not one of ours: %s",
    (city) => {
      const props = getSearchEventProps({ city }, 0);
      expect(props).not.toHaveProperty("city");
      expect(JSON.stringify(props)).not.toContain(city);
    },
  );
});

import { describe, expect, it } from "vitest";
import { parseBedrooms, rankListings } from "./matching";
import type { Property } from "./types";

const base: Omit<Property, "id" | "title"> = {
  account_id: "a",
  created_by: null,
  reference: null,
  listing_type: "sale",
  property_type: "apartment",
  status: "available",
  price: 30_000_000,
  currency: "INR",
  location: null,
  city: null,
  bedrooms: 3,
  bathrooms: 3,
  area_sqft: null,
  description: null,
  image_url: null,
  listing_url: null,
  amenities: [],
  created_at: "",
  updated_at: "",
};
const p = (id: string, patch: Partial<Property>): Property => ({ ...base, id, title: id, ...patch });

describe("parseBedrooms", () => {
  it("reads the first number", () => {
    expect(parseBedrooms("3 BHK")).toBe(3);
    expect(parseBedrooms("2-3")).toBe(2);
    expect(parseBedrooms(null)).toBeNull();
  });
});

describe("rankListings", () => {
  const listings = [
    p("gurgaon-3bhk", { location: "Golf Course Road", city: "Gurugram" }),
    p("noida-3bhk", { location: "Sector 150", city: "Noida" }),
    p("villa", { property_type: "villa", price: 78_000_000, bedrooms: 4, city: "Gurugram" }),
    p("rental", { listing_type: "rent", price: 85_000, city: "Gurugram" }),
    p("sold", { status: "sold", city: "Gurugram" }),
  ];

  it("prefers matching location and type within budget", () => {
    const ranked = rankListings(
      { purpose: "buy", property_type: "flat", preferred_location: "Gurugram", budget_max: 35_000_000, bedrooms: "3" },
      listings,
    );
    expect(ranked.map((r) => r.id)).toEqual(["gurgaon-3bhk", "noida-3bhk"]);
  });

  it("only offers rentals to tenants", () => {
    const ranked = rankListings({ purpose: "rent" }, listings);
    expect(ranked.map((r) => r.id)).toEqual(["rental"]);
  });
});

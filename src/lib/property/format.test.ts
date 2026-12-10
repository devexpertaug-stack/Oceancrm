import { describe, expect, it } from "vitest";
import { formatBudget, formatCallDuration, formatPrice, propertyShareText } from "./format";

describe("formatPrice", () => {
  it("uses lakh / crore for rupees", () => {
    expect(formatPrice(32_500_000, "INR")).toBe("₹3.25 Cr");
    expect(formatPrice(9_800_000, "INR")).toBe("₹98 L");
    expect(formatPrice(45_000, "INR")).toBe("₹45,000");
  });
  it("uses compact forms elsewhere", () => {
    expect(formatPrice(1_250_000, "USD")).toBe("$1.25M");
    expect(formatPrice(850_000, "AED")).toBe("AED 850k");
    expect(formatPrice(null, "USD")).toBe("—");
  });
});

describe("formatBudget", () => {
  it("formats ranges and single bounds", () => {
    expect(formatBudget(8_000_000, 12_000_000, "INR")).toBe("₹80 L – ₹1.2 Cr");
    expect(formatBudget(null, 900_000, "USD")).toBe("≤ $900k");
    expect(formatBudget(null, null, "USD")).toBeNull();
  });
});

describe("formatCallDuration", () => {
  it("formats seconds", () => {
    expect(formatCallDuration(425)).toBe("7m 05s");
    expect(formatCallDuration(0)).toBe("—");
    expect(formatCallDuration(3720)).toBe("1h 02m");
  });
});

describe("propertyShareText", () => {
  it("builds a WhatsApp message", () => {
    const text = propertyShareText(
      {
        title: "Skyline 3 BHK",
        reference: "OE-1",
        listing_type: "sale",
        property_type: "apartment",
        price: 32_500_000,
        currency: "INR",
        location: "Golf Course Road",
        city: "Gurugram",
        bedrooms: 3,
        bathrooms: 3,
        area_sqft: 2150,
        amenities: ["Pool"],
      },
      { forSale: "For sale", forRent: "For rent", perMonth: "/ month", beds: "beds", baths: "baths", sqft: "sq ft" },
    );
    expect(text).toContain("*Skyline 3 BHK* (OE-1)");
    expect(text).toContain("📍 Golf Course Road, Gurugram");
    expect(text).toContain("💰 ₹3.25 Cr · For sale");
    expect(text).toContain("🏠 3 beds · 3 baths · 2,150 sq ft");
  });
});

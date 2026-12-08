import { describe, expect, it } from "vitest";
import { isBangladeshMobile, isEmailAddress } from "./schemas";

describe("isBangladeshMobile", () => {
  it("takes the ways people write a number, as the server does", () => {
    for (const number of [
      "01712345678",
      "01712-345678",
      "+880 1712 345678",
      "8801712345678",
      "০১৭১২৩৪৫৬৭৮",
      " 01312345678 ",
    ]) {
      expect(isBangladeshMobile(number), number).toBe(true);
    }
  });

  it("refuses numbers too short or long, with a wrong operator, or not a mobile", () => {
    for (const number of ["0171234567", "017123456789", "01212345678", "1712345678", "+911712345678", "abc", ""]) {
      expect(isBangladeshMobile(number), number).toBe(false);
    }
  });
});

describe("isEmailAddress", () => {
  it("takes an ordinary address, with spaces around it", () => {
    expect(isEmailAddress("rahima@gmail.com")).toBe(true);
    expect(isEmailAddress(" Rahima.K@shop.com.bd ")).toBe(true);
  });

  it("refuses what the server would refuse", () => {
    for (const email of [
      "not-an-email",
      "rahima@gmail",
      "rahima @gmail.com",
      "@gmail.com",
      "a@b@c.com",
      `${"a".repeat(250)}@b.com`,
    ]) {
      expect(isEmailAddress(email), email).toBe(false);
    }
  });
});

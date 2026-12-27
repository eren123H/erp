import { describe, expect, test } from "vitest";
import { niceTicks } from "@/lib/chart";
import { compareSizes, money, moneyParts, parseMoney, percent, signed, signedMoney, wholeMoney } from "@/lib/format";

describe("para biçimi", () => {
  test.each([
    ["1234567.5", "1.234.567,50"],
    ["2200.00", "2.200,00"],
    ["0", "0,00"],
    ["-160.00", "−160,00"],
    ["-0.00", "0,00"],
    ["999.99", "999,99"],
    // number olsaydı son basamak kayardı
    ["12345678901234567.89", "12.345.678.901.234.567,89"],
  ])("%s → %s", (input, output) => expect(money(input)).toBe(output));

  test("işaretli gösterim", () => {
    expect(signedMoney("2200.00")).toBe("+2.200,00");
    expect(signedMoney("-20.00")).toBe("−20,00");
    expect(signedMoney("0.00")).toBe("0,00");
    expect(signed(-3)).toBe("−3");
  });

  test.each([["18.00", "%18"], ["21.50", "%21,5"], ["0.00", "%0"], ["-4.2", "−%4,2"], ["100", "%100"]])(
    "oran %s → %s", (input, output) => expect(percent(input)).toBe(output));
});

describe("kullanıcının yazdığı tutar", () => {
  test.each([
    ["1.250,50", "1250.50"], ["1250,5", "1250.5"], ["1250.50", "1250.50"], ["1.250", "1250"],
    ["1688", "1688"], ["-1.880,00", "-1880.00"], [" 90 ", "90"],
    ["1.300.000.000,50", "1300000000.50"], ["1300000000,5", "1300000000.5"],
  ])("%s → %s", (input, output) => expect(parseMoney(input)).toBe(output));

  test.each(["", "abc", "1,234.50", "12.34.56", "1e5", "10,999", "--5", "NaN", "1234567890123"])("%s reddedilir", (input) =>
    expect(parseMoney(input)).toBeNull());
});

test("bedenler raftaki sırayla dizilir", () => {
  expect(["XL", "S", "L", "M"].sort(compareSizes)).toEqual(["S", "M", "L", "XL"]);
  expect(["44", "40", "42"].sort(compareSizes)).toEqual(["40", "42", "44"]);
  expect(["5 numara", "4 numara"].sort(compareSizes)).toEqual(["4 numara", "5 numara"]);
  expect(["3XL", "XXS", "L", "2XL", "XS", "XL", "S", "xxxl", "M"].sort(compareSizes)).toEqual(["XXS", "XS", "S", "M", "L", "XL", "2XL", "3XL", "xxxl"]);
});

test("büyük yazılan tutar ikiye bölünür, kuruş kaybolmaz", () => {
  expect(moneyParts("130871.16")).toEqual(["130.871", ",16"]);
  expect(moneyParts("-0.50")).toEqual(["−0", ",50"]);
  expect(moneyParts("0")).toEqual(["0", ",00"]);
});

test("tam lira yazılan tutar kesilmez, yuvarlanır", () => {
  expect(wholeMoney("5224.99")).toBe("5.225");
  expect(wholeMoney("122562.85")).toBe("122.563");
  expect(wholeMoney("-2723.35")).toBe("−2.723");
  expect(wholeMoney("-0.40")).toBe("0");
  expect(wholeMoney("0")).toBe("0");
  // number olsaydı son basamak kayardı
  expect(wholeMoney("90071992547409930.50")).toBe("90.071.992.547.409.931");
});

test("grafiğin çizgileri yuvarlak sayılardır ve bütün değerleri kapsar", () => {
  expect(niceTicks([7663, 85])).toEqual([0, 2000, 4000, 6000, 8000]);
  expect(niceTicks([37500, 9000])).toEqual([0, 10000, 20000, 30000, 40000]);
  expect(niceTicks([5, 1])).toEqual([0, 2, 4, 6]);
  expect(niceTicks([1])).toEqual([0, 1]);
  expect(niceTicks([9, 2])).toEqual([0, 5, 10]);
  expect(niceTicks([])).toEqual([0, 1]);
  expect(niceTicks([4000, -700])).toEqual([-2000, 0, 2000, 4000]);
});

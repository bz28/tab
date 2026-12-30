/**
 * The categories every new user starts with, and where Plaid's categories
 * land in them (docs/decisions/2026-12-29_default_categories.md). Pure data.
 *
 * Plaid sends each row a main category (FOOD_AND_DRINK) and a finer one
 * (FOOD_AND_DRINK_COFFEE). A finer one is mapped only where it splits better
 * than the main one; every other row lands in its main category's home.
 */
import type { CategoryColor } from "./state";

export interface DefaultCategory {
  name: string;
  color: CategoryColor;
  children?: string[];
}

export const DEFAULT_CATEGORIES: DefaultCategory[] = [
  { name: "Food & drink", color: "amber", children: ["Restaurants", "Groceries", "Coffee", "Bars"] },
  { name: "Transport", color: "blue", children: ["Rides", "Gas", "Transit", "Parking"] },
  { name: "Shopping", color: "pink" },
  { name: "Entertainment", color: "purple" },
  { name: "Travel", color: "teal" },
  { name: "Bills & utilities", color: "gray", children: ["Rent", "Utilities", "Phone & internet", "Insurance", "Loan payments"] },
  { name: "Health", color: "red" },
  { name: "Personal care", color: "pink" },
  { name: "Home", color: "amber" },
  { name: "Services", color: "gray" },
  { name: "Taxes & government", color: "gray" },
  { name: "Fees", color: "gray" },
  { name: "Gifts", color: "red" },
  { name: "Income", color: "green" },
];

/**
 * Plaid's words → the default category's name. `null`: no category on
 * purpose (a credit card payment is your own money moving, a Transfer).
 * Plaid's TRANSFER_IN and TRANSFER_OUT aren't here: a transfer to a person
 * is yours to file.
 */
export const DEFAULT_BANK_MAP: Record<string, string | null> = {
  FOOD_AND_DRINK: "Food & drink",
  FOOD_AND_DRINK_RESTAURANT: "Restaurants",
  FOOD_AND_DRINK_FAST_FOOD: "Restaurants",
  FOOD_AND_DRINK_GROCERIES: "Groceries",
  FOOD_AND_DRINK_COFFEE: "Coffee",
  FOOD_AND_DRINK_BEER_WINE_AND_LIQUOR: "Bars",
  TRANSPORTATION: "Transport",
  TRANSPORTATION_TAXIS_AND_RIDE_SHARES: "Rides",
  TRANSPORTATION_GAS: "Gas",
  TRANSPORTATION_PUBLIC_TRANSIT: "Transit",
  TRANSPORTATION_PARKING: "Parking",
  TRANSPORTATION_TOLLS: "Parking",
  GENERAL_MERCHANDISE: "Shopping",
  GENERAL_MERCHANDISE_GIFTS_AND_NOVELTIES: "Gifts",
  ENTERTAINMENT: "Entertainment",
  TRAVEL: "Travel",
  RENT_AND_UTILITIES: "Bills & utilities",
  RENT_AND_UTILITIES_RENT: "Rent",
  RENT_AND_UTILITIES_GAS_AND_ELECTRICITY: "Utilities",
  RENT_AND_UTILITIES_WATER: "Utilities",
  RENT_AND_UTILITIES_SEWAGE_AND_WASTE_MANAGEMENT: "Utilities",
  RENT_AND_UTILITIES_OTHER_UTILITIES: "Utilities",
  RENT_AND_UTILITIES_INTERNET_AND_CABLE: "Phone & internet",
  RENT_AND_UTILITIES_TELEPHONE: "Phone & internet",
  LOAN_PAYMENTS: "Loan payments",
  LOAN_PAYMENTS_CREDIT_CARD_PAYMENT: null,
  GENERAL_SERVICES: "Services",
  GENERAL_SERVICES_INSURANCE: "Insurance",
  MEDICAL: "Health",
  PERSONAL_CARE: "Personal care",
  HOME_IMPROVEMENT: "Home",
  GOVERNMENT_AND_NON_PROFIT: "Taxes & government",
  GOVERNMENT_AND_NON_PROFIT_DONATIONS: "Gifts",
  BANK_FEES: "Fees",
  INCOME: "Income",
};

/** The main category a finer one refines (FOOD_AND_DRINK for FOOD_AND_DRINK_COFFEE), when the map has it; null for a main one. */
export function mainOf(words: string): string | null {
  const mains = Object.keys(DEFAULT_BANK_MAP).filter((k) => words.startsWith(`${k}_`));
  return mains.sort((a, b) => a.length - b.length)[0] ?? null;
}

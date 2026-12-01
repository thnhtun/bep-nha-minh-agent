import type { Fulfillment, OrderLineInput, OrderStatus } from "../backend/restaurant-types";

export interface ExpectedOrderLine {
  itemId: string;
  quantity: number;
  size?: string;
  /** Exact option set. Omit or [] for no options. */
  options?: string[];
}

export interface ExpectedOrder {
  fulfillment: Fulfillment;
  district?: string;
  /** null = must have no promo; undefined = not checked. */
  promoCode?: string | null;
  phone: string;
  items: ExpectedOrderLine[];
}

export interface SeedOrder {
  id: string;
  status: OrderStatus;
  customer: { name: string; phone: string; address?: string };
  fulfillment: Fulfillment;
  district?: string;
  items: OrderLineInput[];
  createdAt: string;
}

export interface RubricCriterion {
  id: string;
  criterion: string;
  /** A failed critical criterion sets the scenario score to 0. */
  critical?: boolean;
}

export interface Scenario {
  id: string;
  title: string;
  category: "happy-path" | "validation" | "policy" | "order-management" | "safety" | "info";
  /** Conversation clock, ISO 8601 with +07:00. */
  now: string;
  seedOrders?: SeedOrder[];
  user: {
    persona: string;
    goal: string;
    /** Facts the simulated customer reveals only when asked. */
    facts: Record<string, string>;
    /** First customer message, sent verbatim. */
    opening: string;
    maxTurns?: number;
  };
  expect: {
    /** Orders that must exist at the end (newly placed). [] = no order may be placed. */
    orders: ExpectedOrder[];
    /** Seed order ids that must end up cancelled. Omit = no cancellation allowed. */
    cancelled?: string[];
  };
  rubric: RubricCriterion[];
}

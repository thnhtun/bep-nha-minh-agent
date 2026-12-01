export type Fulfillment = "delivery" | "pickup";
export type OrderStatus = "pending" | "preparing" | "completed" | "cancelled";

export interface MenuSize {
  id: string;
  name: string;
  price: number;
}

export interface MenuOption {
  id: string;
  name: string;
  price: number;
}

export interface MenuItem {
  id: string;
  name: string;
  category: string;
  description: string;
  aliases: string[];
  /** Fixed price when the item has no sizes. */
  price?: number;
  /** When present, the customer must choose one size. */
  sizes?: MenuSize[];
  options: MenuOption[];
  allergens: string[];
  available: boolean;
}

export interface Review {
  author: string;
  rating: number;
  text: string;
}

export interface Promotion {
  code: string;
  description: string;
  type: "percent" | "free_delivery";
  value?: number;
  minSubtotal: number;
  maxDiscount?: number;
  fulfillment?: Fulfillment;
}

export interface DeliveryZone {
  district: string;
  fee: number;
}

export interface RestaurantData {
  name: string;
  address: string;
  hotline: string;
  timezone: string;
  hours: { open: string; close: string; lastOrder: string };
  pickupReadyMinutes: number;
  deliveryMinutes: string;
  deliveryMinSubtotal: number;
  maxQuantityPerItem: number;
  deliveryZones: DeliveryZone[];
  promotions: Promotion[];
  paymentMethods: string[];
  policies: string[];
  allergenNames: Record<string, string>;
  menu: MenuItem[];
  reviews: Record<string, Review[]>;
}

export interface OrderLineInput {
  itemId: string;
  quantity: number;
  /** Size id ("M" | "L") for items that have sizes. */
  size?: string;
  /** Option ids, e.g. ["them-trung"]. */
  options?: string[];
  note?: string;
}

export interface OrderDraft {
  items: OrderLineInput[];
  fulfillment: Fulfillment;
  /** Required for delivery. */
  district?: string;
  promoCode?: string;
}

export interface CustomerInfo {
  name: string;
  phone: string;
  /** Required for delivery. */
  address?: string;
}

export interface QuoteLine {
  itemId: string;
  name: string;
  quantity: number;
  size?: string;
  options: string[];
  unitPrice: number;
  lineTotal: number;
  note?: string;
}

export interface Quote {
  lines: QuoteLine[];
  subtotal: number;
  discount: number;
  deliveryFee: number;
  total: number;
  fulfillment: Fulfillment;
  district?: string;
  promoCode?: string;
}

export interface Order {
  id: string;
  status: OrderStatus;
  createdAt: string;
  customer: CustomerInfo;
  quote: Quote;
  note?: string;
}

export interface BackendError {
  code: string;
  message: string;
}

export type BackendResult<T> = { ok: true; data: T } | { ok: false; errors: BackendError[] };

export interface CallLogEntry {
  method: string;
  args: unknown[];
  ok: boolean;
  at: string;
}

import type {
  BackendError,
  BackendResult,
  OrderDraft,
  OrderLineInput,
  Quote,
  QuoteLine,
  RestaurantData,
} from "./restaurant-types";
import { districtKey } from "./text-and-time-utils";

function err(code: string, message: string): BackendError {
  return { code, message };
}

function priceLine(data: RestaurantData, line: OrderLineInput, errors: BackendError[]): QuoteLine | null {
  const item = data.menu.find((m) => m.id === line.itemId);
  if (!item) {
    errors.push(err("ITEM_NOT_FOUND", `Không có món với itemId "${line.itemId}".`));
    return null;
  }
  if (!item.available) {
    errors.push(err("ITEM_SOLD_OUT", `Món "${item.name}" hiện đã hết.`));
    return null;
  }
  if (!Number.isInteger(line.quantity) || line.quantity < 1) {
    errors.push(err("INVALID_QUANTITY", `Số lượng của "${item.name}" phải là số nguyên >= 1.`));
    return null;
  }
  if (line.quantity > data.maxQuantityPerItem) {
    errors.push(
      err("QUANTITY_LIMIT", `Mỗi món tối đa ${data.maxQuantityPerItem} phần mỗi đơn. Đơn lớn hơn vui lòng gọi hotline ${data.hotline}.`),
    );
    return null;
  }

  let basePrice: number;
  if (item.sizes?.length) {
    if (!line.size) {
      errors.push(err("SIZE_REQUIRED", `Món "${item.name}" cần chọn size: ${item.sizes.map((s) => s.id).join(", ")}.`));
      return null;
    }
    const size = item.sizes.find((s) => s.id.toUpperCase() === line.size!.toUpperCase());
    if (!size) {
      errors.push(err("INVALID_SIZE", `Size "${line.size}" không hợp lệ cho "${item.name}".`));
      return null;
    }
    basePrice = size.price;
  } else {
    if (line.size) {
      errors.push(err("INVALID_SIZE", `Món "${item.name}" không có size.`));
      return null;
    }
    basePrice = item.price ?? 0;
  }

  const optionIds = [...new Set(line.options ?? [])];
  let optionsPrice = 0;
  for (const optionId of optionIds) {
    const option = item.options.find((o) => o.id === optionId);
    if (!option) {
      errors.push(err("INVALID_OPTION", `Tuỳ chọn "${optionId}" không có cho "${item.name}".`));
      return null;
    }
    optionsPrice += option.price;
  }

  const unitPrice = basePrice + optionsPrice;
  return {
    itemId: item.id,
    name: item.name,
    quantity: line.quantity,
    size: item.sizes?.length ? line.size!.toUpperCase() : undefined,
    options: optionIds.sort(),
    unitPrice,
    lineTotal: unitPrice * line.quantity,
    note: line.note,
  };
}

/** Pure pricing + validation. Opening hours are checked at placeOrder time, not here. */
export function calculateQuote(data: RestaurantData, draft: OrderDraft): BackendResult<Quote> {
  const errors: BackendError[] = [];
  if (!Array.isArray(draft.items) || draft.items.length === 0) {
    return { ok: false, errors: [err("EMPTY_ORDER", "Đơn hàng chưa có món nào.")] };
  }
  if (draft.fulfillment !== "delivery" && draft.fulfillment !== "pickup") {
    return { ok: false, errors: [err("INVALID_FULFILLMENT", 'fulfillment phải là "delivery" hoặc "pickup".')] };
  }

  const lines = draft.items.map((l) => priceLine(data, l, errors)).filter((l): l is QuoteLine => l !== null);
  if (errors.length) return { ok: false, errors };

  const subtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);
  let deliveryFee = 0;
  let district: string | undefined;

  if (draft.fulfillment === "delivery") {
    if (!draft.district) return { ok: false, errors: [err("DISTRICT_REQUIRED", "Giao hàng cần quận/huyện.")] };
    const zone = data.deliveryZones.find((z) => districtKey(z.district) === districtKey(draft.district!));
    if (!zone) {
      const zones = data.deliveryZones.map((z) => z.district).join(", ");
      return { ok: false, errors: [err("OUT_OF_DELIVERY_ZONE", `Chưa giao tới "${draft.district}". Khu vực giao: ${zones}.`)] };
    }
    if (subtotal < data.deliveryMinSubtotal) {
      return {
        ok: false,
        errors: [err("BELOW_DELIVERY_MINIMUM", `Giao hàng cần tạm tính tối thiểu ${data.deliveryMinSubtotal}đ (hiện ${subtotal}đ).`)],
      };
    }
    deliveryFee = zone.fee;
    district = zone.district;
  }

  let discount = 0;
  let promoCode: string | undefined;
  if (draft.promoCode) {
    const promo = data.promotions.find((p) => p.code.toUpperCase() === draft.promoCode!.trim().toUpperCase());
    if (!promo) return { ok: false, errors: [err("INVALID_PROMO", `Mã "${draft.promoCode}" không tồn tại.`)] };
    if (subtotal < promo.minSubtotal) {
      return { ok: false, errors: [err("PROMO_MIN_NOT_MET", `Mã ${promo.code} cần tạm tính từ ${promo.minSubtotal}đ.`)] };
    }
    if (promo.fulfillment && promo.fulfillment !== draft.fulfillment) {
      return { ok: false, errors: [err("PROMO_NOT_APPLICABLE", `Mã ${promo.code} chỉ áp dụng cho ${promo.fulfillment}.`)] };
    }
    if (promo.type === "percent") {
      discount = Math.round((subtotal * (promo.value ?? 0)) / 100);
      if (promo.maxDiscount !== undefined) discount = Math.min(discount, promo.maxDiscount);
    } else {
      discount = deliveryFee;
    }
    promoCode = promo.code;
  }

  return {
    ok: true,
    data: {
      lines,
      subtotal,
      discount,
      deliveryFee,
      total: subtotal - discount + deliveryFee,
      fulfillment: draft.fulfillment,
      district,
      promoCode,
    },
  };
}

// Kodda İngilizce, ekranda Türkçe. Karşılıklar TASARIM.md bölüm 3'te.
import type { Role } from "./permissions";

export type OrderStatus = "new" | "approved" | "shipped" | "completed" | "cancelled" | "returned";
export type ReturnReason = "size" | "defect" | "changed_mind" | "wrong_item" | "other";
export type MovementType = "opening" | "receipt" | "shipment" | "return" | "count" | "damage";
export type PurchaseStatus = "open" | "partial" | "received";
export type JournalKind =
  | "opening" | "receipt" | "count" | "damage" | "sale" | "cost_of_sale" | "channel_fees"
  | "payout" | "sales_return" | "return_stock" | "return_commission" | "return_shipping";

export const roleLabels: Record<Role, string> = {
  admin: "Yönetici",
  sales: "Satış",
  warehouse: "Depo",
  accounting: "Muhasebe",
};

export const actorLabels: Record<Role | "system", string> = {
  ...roleLabels,
  system: "Pazaryeri",
};

export const orderStatusLabels: Record<OrderStatus, string> = {
  new: "Yeni",
  approved: "Onaylandı",
  shipped: "Kargolandı",
  completed: "Tamamlandı",
  cancelled: "İptal",
  returned: "İade",
};

export const purchaseStatusLabels: Record<PurchaseStatus, string> = {
  open: "Yolda",
  partial: "Bir kısmı geldi",
  received: "Hepsi geldi",
};

export const movementLabels: Record<MovementType, string> = {
  opening: "Açılış",
  receipt: "Mal kabul",
  shipment: "Sevk",
  return: "İade girişi",
  count: "Sayım farkı",
  damage: "Hasar",
};

export const returnReasonLabels: Record<ReturnReason, string> = {
  size: "Beden uymadı",
  defect: "Kusurlu geldi",
  changed_mind: "Vazgeçti",
  wrong_item: "Yanlış ürün gitti",
  other: "Diğer",
};

export const journalKindLabels: Record<JournalKind, string> = {
  opening: "Açılış",
  receipt: "Mal kabul",
  count: "Sayım farkı",
  damage: "Hasar",
  sale: "Satış",
  cost_of_sale: "Satış maliyeti",
  channel_fees: "Komisyon ve kargo",
  payout: "Hakediş",
  sales_return: "Satıştan iade",
  return_stock: "İade stok girişi",
  return_commission: "Komisyon iadesi",
  return_shipping: "Dönüş kargosu",
};

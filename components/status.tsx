import { orderStatusLabels, purchaseStatusLabels, type OrderStatus, type PurchaseStatus } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { Stamp } from "./slip";

const orderTones = {
  new: "ink",
  approved: "ink",
  shipped: "blue",
  completed: "quiet",
  cancelled: "quiet",
  returned: "red",
} as const satisfies Record<OrderStatus, string>;

const purchaseTones = { open: "ink", partial: "blue", received: "quiet" } as const satisfies Record<PurchaseStatus, string>;

const textTones = {
  ink: "font-semibold",
  blue: "font-semibold text-primary",
  quiet: "text-muted-foreground",
  red: "font-semibold text-destructive",
};

export const OrderStamp = ({ status }: { status: OrderStatus }) => (
  <Stamp tone={orderTones[status]}>{orderStatusLabels[status]}</Stamp>
);

export const PurchaseStamp = ({ status }: { status: PurchaseStatus }) => (
  <Stamp tone={purchaseTones[status]}>{purchaseStatusLabels[status]}</Stamp>
);

/** Listelerdeki sade durum yazısı. */
export const OrderStatusText = ({ status }: { status: OrderStatus }) => (
  <span className={cn(textTones[orderTones[status]])}>{orderStatusLabels[status]}</span>
);

export const PurchaseStatusText = ({ status }: { status: PurchaseStatus }) => (
  <span className={cn(textTones[purchaseTones[status]])}>{purchaseStatusLabels[status]}</span>
);

// TASARIM.md bölüm 4'teki rol tablosu. Hem sayfalar hem işlemler buraya bakar.

export const roles = ["admin", "sales", "warehouse", "accounting"] as const;
export type Role = (typeof roles)[number];

const permissions = {
  "products.edit": ["admin"],
  "stock.adjust": ["admin", "warehouse"],
  "purchasing.view": ["admin", "warehouse", "accounting"],
  "purchasing.edit": ["admin"],
  "purchasing.receive": ["admin", "warehouse"],
  "orders.edit": ["admin", "sales"],
  "orders.ship": ["admin", "warehouse"],
  "returns.create": ["admin", "sales", "warehouse"],
  "waitlist.view": ["admin", "sales", "warehouse"],
  "waitlist.edit": ["admin", "sales"],
  "accounting.view": ["admin", "accounting"],
  "accounting.edit": ["accounting"],
  "cost.view": ["admin", "accounting"],
  "settings.edit": ["admin"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof permissions;

export function isRole(value: unknown): value is Role {
  return roles.includes(value as Role);
}

export function can(role: Role, permission: Permission): boolean {
  return (permissions[permission] as readonly Role[]).includes(role);
}

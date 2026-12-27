// TASARIM.md bölüm 4'teki rol tablosu. Hem sayfalar hem işlemler buraya bakar.

export const roles = ["admin", "sales", "warehouse", "accounting"] as const;
export type Role = (typeof roles)[number];

/** Siteyi kullanan: demoda rolünü seçen ziyaretçi, gerçek kurulumda şifresiyle giren kişi. */
export type Viewer = { userId: number | null; name: string | null; roles: Role[]; isDemo: boolean };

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
  "users.edit": ["admin"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof permissions;

/** Müşteri adı gerçek kurulumda tutulmaz, bekleyen listesi orada kapalıdır. Demoda da hesap yoktur. */
const demoOnly: readonly Permission[] = ["waitlist.view", "waitlist.edit"];
const realOnly: readonly Permission[] = ["users.edit"];

export function isRole(value: unknown): value is Role {
  return roles.includes(value as Role);
}

/** Bu işe izin veren rol. Kişinin birkaç rolü varsa kayda bu yazılır; hiçbiri izin vermiyorsa boş döner. */
export function roleFor(viewer: Pick<Viewer, "roles" | "isDemo">, permission: Permission): Role | undefined {
  if ((viewer.isDemo ? realOnly : demoOnly).includes(permission)) return undefined;
  return permissions[permission].find((role) => viewer.roles.includes(role));
}

export function can(viewer: Pick<Viewer, "roles" | "isDemo">, permission: Permission): boolean {
  return roleFor(viewer, permission) !== undefined;
}

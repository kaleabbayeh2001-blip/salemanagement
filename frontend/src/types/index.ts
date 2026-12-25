// ── Auth ─────────────────────────────────────────────
export type UserRole =
  | 'GENERAL_MANAGER'
  | 'SALES_PERSON'
  | 'ORDER_BOOKER'
  | 'ACCOUNTANT'
  | 'STOREKEEPER'
  | 'SYSTEM_ADMIN';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  employeeCode: string;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
}

// ── Products ─────────────────────────────────────────
export interface Brand {
  id: string;
  name: string;
  manufacturer: string;
  isActive: boolean;
}

export interface SkuConfig {
  id: string;
  productId: string;
  piecesPerBox: number;
  boxesPerCarton: number;
  purchasePrice: number;
  uom: string;
  minimumBoxes?: number;
  priceTiers?: ProductPriceTier[];
}

export type PriceTier = 'WHOLESALE' | 'RETAIL';

export interface ProductPriceTier {
  id: string;
  productId: string;
  tier: PriceTier;
  price: number;
}

export interface Product {
  id: string;
  brandId: string;
  sku: string;
  name: string;
  flavor?: string;
  weightGrams?: number;
  isActive: boolean;
  brand?: Brand;
  skuConfig?: SkuConfig;
}

// ── Outlets ─────────────────────────────────────────
export type OutletStatus = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED' | 'NEW';
export type OutletType = 'SUPERMARKET' | 'MINIMARKET' | 'WHOLESALE' | 'RETAIL';

export interface Landmark {
  id: string;
  name: string;
  code: string;    // 2–4 char prefix used in outletCode, e.g. "BO", "KA"
  nextSeq: number;
}

export interface OutletShelfItem {
  id: string;
  outletId: string;
  productId: string;
  shelfCount: number;
  expiryDate?: string;
  product?: Product;
}

export interface Outlet {
  id: string;
  outletCode: string;
  name: string;
  ownerName: string;
  phone?: string;
  address?: string;
  landmark?: string;
  gpsLat?: number;
  gpsLng?: number;
  routeId: string;
  sequence?: number;
  outletType: OutletType;
  status: OutletStatus;
  isVerified: boolean;
  verifiedAt?: string;
  lastVisitDate?: string;
  lastOrderDate?: string;
  lastDeliveryDate?: string;
  route?: { name: string; territory?: { name: string } };
  shelfItems?: OutletShelfItem[];
}

// ── Routes ─────────────────────────────────────────
export interface Territory {
  id: string;
  name: string;
  region?: string;
  isActive: boolean;
}

export interface Route {
  id: string;
  routeCode: string;
  name: string;
  territoryId: string;
  isActive: boolean;
  territory?: Territory;
  routeAssignments?: RouteAssignment[];
}

export type AssignmentRole = 'SALESPERSON' | 'ORDER_BOOKER';
export type ScheduleType  = 'WEEKLY_RECURRING' | 'ONE_TIME';
export type DayOfWeek     = 'SUN' | 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT';

export interface RouteAssignment {
  id: string;
  routeId: string;
  userId: string;
  role: AssignmentRole;
  scheduleType: ScheduleType;
  daysOfWeek: DayOfWeek[];
  date?: string;
  isActive: boolean;
  user?: { id: string; name: string; employeeCode: string; role: UserRole };
  route?: { id: string; name: string; routeCode: string };
}

// ── Orders ─────────────────────────────────────────
export type OrderStatus =
  | 'DRAFT' | 'SUBMITTED' | 'CONFIRMED' | 'APPROVED'
  | 'READY_FOR_DELIVERY' | 'DISPATCHED' | 'DELIVERED'
  | 'PARTIALLY_DELIVERED' | 'FAILED' | 'CANCELLED';

export interface OrderItem {
  id: string;
  orderId: string;
  productId: string;
  qtyBoxes: number;
  qtyPieces: number;
  unitPrice: number;
  totalPrice: number;
  product?: Product;
}

export interface Order {
  id: string;
  orderNumber: string;
  outletId: string;
  orderBookerId: string;
  routeId: string;
  orderDate: string;
  deliveryDate?: string;
  status: OrderStatus;
  notes?: string;
  totalBoxes: number;
  totalValue: number;
  outlet?: Outlet;
  orderBooker?: { name: string; employeeCode: string };
  route?: Route;
  items?: OrderItem[];
  delivery?: Delivery | null;
}

export interface OrderStatusLog {
  id: string;
  orderId: string;
  fromStatus?: OrderStatus;
  toStatus: OrderStatus;
  userId: string;
  notes?: string;
  createdAt: string;
  user?: { name: string; role: UserRole };
}

// ── Deliveries ─────────────────────────────────────
export type DeliveryStatus =
  | 'PENDING' | 'IN_TRANSIT' | 'DELIVERED' | 'PARTIALLY_DELIVERED' | 'FAILED';

export type FailureReason =
  | 'OUTLET_CLOSED' | 'CUSTOMER_UNAVAILABLE' | 'CUSTOMER_CANCELLED'
  | 'INSUFFICIENT_CASH' | 'WRONG_LOCATION' | 'PRODUCT_UNAVAILABLE'
  | 'PRICE_ISSUE' | 'CUSTOMER_REFUSED' | 'ROUTE_PROBLEM' | 'OTHER';

export interface DeliveryItem {
  id: string;
  deliveryId: string;
  orderItemId: string;
  originalBoxes: number;
  adjustedBoxes: number;
  additionalBoxes: number;
  deliveredBoxes: number;
  variance: number;
  adjustmentReason?: string;
  orderItem?: OrderItem;
}

export type FollowUpStatus = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'ABANDONED';

export interface Delivery {
  id: string;
  orderId: string;
  salespersonId: string;
  scheduledDate: string;
  deliveredAt?: string;
  status: DeliveryStatus;
  failureReason?: FailureReason;
  failureNotes?: string;
  followUpNotes?: string;
  followedUpAt?: string;
  followUpStatus?: FollowUpStatus;
  retryAttempts?: number;
  order?: Order;
  salesperson?: { name: string };
  items?: DeliveryItem[];
}

// ── Stock Check (real-time before confirming delivery) ──
export type StockStatus = 'AVAILABLE' | 'INSUFFICIENT' | 'OUT_OF_STOCK';

// ── Delivery pricing correction (preview) ──
export interface DeliveryPricingItem {
  orderItemId: string;
  productName: string;
  productId: string;
  qtyBoxes: number;
  currentUnitPrice: number;
  currentLineTotal: number;
  wholesalePrice: number | null;
  retailPrice: number | null;
}

export interface DeliveryPricingCashInfo {
  applicable: boolean;
  blockReason: string | null;
  cashCollected: number | null;
}

export interface DeliveryPricingPreview {
  deliveryId: string;
  orderNumber: string;
  outletName: string;
  outletType: OutletType;
  currentTier: 'WHOLESALE' | 'RETAIL';
  deliveryStatus: DeliveryStatus;
  items: DeliveryPricingItem[];
  currentTotal: number;
  wholesaleTotal: number;
  retailTotal: number;
  cashInfo: DeliveryPricingCashInfo;
}

export interface StockCheckItem {
  orderItemId: string;
  productId: string;
  productSku: string;
  productName: string;
  flavor?: string;
  brand: string;
  uom: string;
  unitPrice: number;
  requiredBoxes: number;
  availableBoxes: number;
  shortfallBoxes: number;
  isAvailable: boolean;
  stockStatus: StockStatus;
}

export interface StockCheckResult {
  deliveryId: string;
  salespersonId: string;
  canProceed: boolean;
  summary: {
    totalItems: number;
    availableItems: number;
    outOfStockItems: number;
    insufficientItems: number;
  };
  items: StockCheckItem[];
}

// ── Van stock item (for delivery item swap product selector) ──
export interface DeliveryVanStockItem {
  productId: string;
  availableBoxes: number;
  product: {
    id: string;
    sku: string;
    name: string;
    flavor?: string;
  } | null;
}

// ── Salesperson / Van Stock ─────────────────────────
export interface SalespersonStock {
  id: string;
  salespersonId: string;
  productId: string;
  batchId: string;
  qtyBoxes: number;
  isBelowMinimum: boolean;
  /** Flattened from the earliest Inventory row for this batch — most accurate FIFO receipt date */
  receivedAt?: string;
  salesperson?: { id: string; name: string; employeeCode: string };
  product?: Product & { skuConfig?: SkuConfig & { minimumBoxes?: number } };
  batch?: {
    batchNumber: string;
    mfgDate?: string;
    expiryDate?: string;
    /** Batch registration date — reliable proxy for warehouse receipt date */
    createdAt?: string;
  };
}

export interface StockAlert {
  id: string;
  salespersonId: string;
  productId: string;
  currentBoxes: number;
  minimumBoxes: number;
  isResolved: boolean;
  resolvedAt?: string;
  resolvedById?: string;
  createdAt: string;
  salesperson?: { id: string; name: string; employeeCode: string };
  product?: Product;
}

// ── Inventory ─────────────────────────────────────
export interface Batch {
  id: string;
  productId: string;
  batchNumber: string;
  mfgDate?: string;
  expiryDate?: string;
  qualityStatus: string;
}

export interface Inventory {
  id: string;
  productId: string;
  batchId: string;
  warehouseId: string;
  qtyPieces: number;
  qtyBoxes: number;
  qtyCartons: number;
  product?: Product;
  batch?: Batch;
  warehouse?: { name: string };
}

// ── Stock Report (financial review) ───────────────
// Shape returned by GET /api/reports/stock. sellingPrice / purchasePrice on
// product.skuConfig are per BOX (see orders.controller.ts).
export interface StockReportInventory extends Inventory {
  receivedAt?: string;
  availableBoxes: number;
  product?: Product;
  batch?: Batch & { createdAt?: string };
  warehouse?: { id: string; code: string; name: string };
}

export interface StockReportSummary {
  productId: string;
  product: (Product & { skuConfig?: SkuConfig; brand?: Brand }) | null;
  warehouseBoxes: number;
  spBoxes: number;
  totalBoxes: number;
  _sum: { qtyBoxes: number };
}

export interface StockReportTotals {
  warehouseBoxes: number;
  spBoxes: number;
  totalBoxes: number;
}

export interface StockReport {
  inventory: StockReportInventory[];
  summary: StockReportSummary[];
  stockTotals: StockReportTotals;
  expiringProducts: StockReportInventory[];
}

// ── Cash ─────────────────────────────────────────
export type DepositMethod = 'BANK' | 'CASH' | 'SPLIT';

/** Preset bank names shown in the dropdown; salesperson can also type free text. */
export const PRESET_BANKS = ['CBE', 'TeleBirr'] as const;

export interface BankDeposit {
  id: string;
  cashRecordId: string;
  bankName: string;    // 'CBE' | 'TeleBirr' | free text
  amount: number;
  depositRef: string;
  depositDate?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CashRecord {
  id: string;
  salespersonId: string;
  recordDate: string;
  cashCollected: number;
  cashDeposited: number;
  bankDeposited: number;      // aggregate total of all BankDeposit rows
  cashHandedOver: number;
  depositMethod?: DepositMethod;
  depositRef?: string;        // legacy single-bank ref
  receivedBy?: string;
  depositDate?: string;
  variance: number;
  notes?: string;
  reconciledBy?: string;
  reconciledAt?: string;
  createdAt?: string;
  updatedAt?: string;
  salesperson?: { name: string; employeeCode: string };
  bankDeposits?: BankDeposit[];  // per-bank breakdown (populated when included)
}

// ── Live SP Status ─────────────────────────────────
export interface LiveSpStatus {
  salesperson: { id: string; name: string; employeeCode: string };
  deliveries: {
    total: number; delivered: number; partial: number;
    failed: number; pending: number; fulfillmentRate: string;
  };
  stock: { boxesOrdered: number; boxesDelivered: number };
  cash: {
    collected: number; deposited: number; variance: number;
    isReconciled: boolean; status: string;
  };
}

// ── Users ─────────────────────────────────────────
export interface User {
  id: string;
  employeeCode: string;
  name: string;
  email: string;
  phone?: string;
  role: UserRole;
  isActive: boolean;
  routeId?: string;
  route?: { name: string };
}

// ── KPI ─────────────────────────────────────────
export interface SalespersonKpi {
  outletsVisited: number;
  productiveOutlets: number;
  visitTarget: number;
  productiveTarget: number;
  visitAchievement: string;
  productiveAchievement: string;
  boxesDelivered: number;
  deliveries: number;
  deliveredCount: number;
  failedCount: number;
  deliveryFulfillmentRate: string;
  cashCollected: number;
  cashDeposited: number;
  cashVariance: number;
}

export interface OrderBookerKpi {
  outletsVisited: number;
  productiveOutlets: number;
  visitTarget: number;
  productiveTarget: number;
  visitAchievement: string;
  productiveAchievement: string;
  ordersCreated: number;
  boxesOrdered: number;
  avgOrderBoxes: string;
  avgOrderTarget: number;
  previousDayFollowUps: number;
  failedDeliveriesFollowedUp: number;
}

// ── Pagination ─────────────────────────────────
export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
}

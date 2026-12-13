import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Check,
  CircleAlert,
  CreditCard,
  Download,
  FileSpreadsheet,
  FileText,
  Globe,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Store,
  TicketPercent,
  Trash2,
  Wallet,
  WalletCards,
  X,
} from "lucide-react";
import { storefrontCategories } from "./storefrontCatalog";
import { compressImageForUpload, fileToDataUrl } from "./storefrontMedia";
import { PWAInstallButton } from "./PwaInstall";
import { SellerOrderMessages, SellerOrderPage } from "./SellerOrderPanels";
import { SellerPaystackPanel, SellerSubscriptionsPanel } from "./SellerBillingPanels";
import "./styles.css";

const BulkCatalogueImporter = lazy(() =>
  import("./BulkCatalogueImporter").then((m) => ({ default: m.BulkCatalogueImporter }))
);
const SellerShopControls = lazy(() =>
  import("./SellerShopControls").then((m) => ({ default: m.SellerShopControls }))
);
const SellerDomains = lazy(() =>
  import("./SellerDomains").then((m) => ({ default: m.SellerDomains }))
);
const DisputesPanel = lazy(() =>
  import("./DisputesPanel").then((m) => ({ default: m.DisputesPanel }))
);
const WhatsAppCampaignStudio = lazy(() =>
  import("./WhatsAppCampaignStudio").then((m) => ({ default: m.WhatsAppCampaignStudio }))
);

function Deferred({ children }: { children: any }) {
  return (
    <Suspense
      fallback={
        <div className="dasnet-route-loading" role="status">
          Loading…
        </div>
      }
    >
      {children}
    </Suspense>
  );
}

const sellerCategoryOptions = Array.from(
  new Set(
    storefrontCategories.flatMap((category) => [
      category.name,
      ...category.subcategories.filter((child) => !child.startsWith("All ")),
    ])
  )
);

const storeAccentColors = [
  { name: "Marketplace orange", value: "#e47a13" },
  { name: "Ocean blue", value: "#2563eb" },
  { name: "Forest green", value: "#16803d" },
  { name: "Rose pink", value: "#db2777" },
  { name: "Royal purple", value: "#7c3aed" },
  { name: "Deep teal", value: "#0f766e" },
  { name: "Classic red", value: "#c62828" },
  { name: "Charcoal", value: "#374151" },
  { name: "Luxury gold", value: "#9a7628" },
];

type SellerTabId =
  | "overview"
  | "orders"
  | "products"
  | "payments"
  | "paystack"
  | "transactions"
  | "payouts"
  | "api"
  | "tickets"
  | "notifications"
  | "account"
  | "settings"
  | "policies"
  | "coupons"
  | "reports"
  | "domains"
  | "campaigns"
  | "subscriptions";

const ALL_SELLER_TABS: SellerTabId[] = [
  "overview",
  "orders",
  "products",
  "payments",
  "paystack",
  "transactions",
  "payouts",
  "api",
  "tickets",
  "notifications",
  "account",
  "settings",
  "policies",
  "coupons",
  "reports",
  "domains",
  "campaigns",
  "subscriptions",
];

async function readApiResponse(response: Response) {
  const raw = await response.text();
  let data: any = {};
  try {
    data = raw ? JSON.parse(raw) : {};
  } catch {
    data = {
      error: response.ok
        ? "The server returned an unreadable response."
        : `Server error (HTTP ${response.status}). Please retry and share the time if it continues.`,
    };
  }
  if (!response.ok && !data.error) data.error = `Request failed (HTTP ${response.status}).`;
  return data;
}

async function uploadToObjectStorage(url: string, file: File, label = "File") {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "PUT",
      headers: { "Content-Type": file.type || "application/octet-stream" },
      body: file,
    });
  } catch (e: any) {
    throw Error(
      label +
        " could not reach object storage. Check the storage endpoint and browser network access, then retry. " +
        (e?.message || "")
    );
  }
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    const code = new RegExp("<Code>([^<]+)</Code>", "i").exec(body)?.[1];
    const message = new RegExp("<Message>([^<]+)</Message>", "i").exec(body)?.[1];
    throw Error(
      label +
        " rejected by storage (HTTP " +
        response.status +
        ")" +
        (code ? " · " + code : "") +
        (message ? " · " + message : "")
    );
  }
  return response;
}

async function uploadSellerMedia(
  file: File,
  kind: "products" | "branding" | "avatars",
  maxDimension = 1200
): Promise<string> {
  const compressed = await compressImageForUpload(file, {
    maxDimension,
    quality: 0.82,
    preferWebp: true,
  });
  const sign = await fetch("/api/merchant?action=product-image-upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({
      kind,
      fileName: compressed.name,
      contentType: compressed.type,
      size: compressed.size,
    }),
  });
  const sd = await readApiResponse(sign);
  if (sign.ok && sd.uploadUrl && (sd.previewUrl || sd.mediaRef)) {
    await uploadToObjectStorage(sd.uploadUrl, compressed, "Image");
    return String(sd.previewUrl || sd.mediaRef);
  }
  if (sd?.fallbackAllowed) {
    const dataUrl = await fileToDataUrl(compressed);
    if (dataUrl.length > 260000) {
      throw Error("Compressed image is still too large. Choose a smaller image.");
    }
    return dataUrl;
  }
  throw Error(sd?.error || "Could not upload image.");
}

function Brand() {
  return (
    <a className="brand" href="/" aria-label="DASMARKET home">
      <svg className="brand-svg" viewBox="0 0 40 40" role="img" aria-hidden="true">
        <rect x="1" y="1" width="38" height="38" rx="9" fill="#0068B5" />
        <path
          d="M11 10h8.8c6.7 0 11.2 4.1 11.2 10s-4.5 10-11.2 10H11V10Zm8.3 15.6c3.8 0 6.1-2 6.1-5.6s-2.3-5.6-6.1-5.6h-2.8v11.2h2.8Z"
          fill="#ffffff"
        />
        <rect x="28" y="9" width="3.2" height="8" rx="1" fill="#f59e0b" />
      </svg>
      <span>DASMARKET</span>
    </a>
  );
}

export function SellerDashboard({
  initialOrderNumber = "",
  initialSubscriptionCheckoutPlanId = "",
}: {
  initialOrderNumber?: string;
  initialSubscriptionCheckoutPlanId?: string;
}) {
  const currentDashboardPath = window.location.pathname;
  // The /king entry point is the Kingsley dashboard home, never an order detail.
  const isKingsleyDashboardRoot = currentDashboardPath.replace(/\\/+$/, "") === "/king";
  const dashboardBasePath =
    currentDashboardPath === "/king" || currentDashboardPath.startsWith("/king/")
      ? "/king"
      : "/dashboard";
  const getDashboardRoutePath = () =>
    dashboardBasePath === "/king"
      ? currentDashboardPath.replace(/^\/king(?=\/|$)/, "/dashboard")
      : currentDashboardPath;
  const dashboardUrl = (suffix = "") => dashboardBasePath + suffix;
  const [subscriptionCheckoutPlanId, setSubscriptionCheckoutPlanId] = useState(
    initialSubscriptionCheckoutPlanId
  );
  const isSellerEditorRoute =
    getDashboardRoutePath() === "/dashboard/products/new" ||
    (getDashboardRoutePath().endsWith("/edit") &&
      getDashboardRoutePath().startsWith("/dashboard/products/"));
  const isSellerDetailRoute =
    (getDashboardRoutePath().startsWith("/dashboard/products/") && !isSellerEditorRoute) ||
    getDashboardRoutePath().startsWith("/dashboard/transactions/");

  const [customStoreDomain, setCustomStoreDomain] = useState("");
  const [orderChatMessages, setOrderChatMessages] = useState<any[]>([]);
  const [orderChatAttachments, setOrderChatAttachments] = useState<any[]>([]);
  const [orderChatDraft, setOrderChatDraft] = useState("");
  const [orderChatSending, setOrderChatSending] = useState(false);
  const [orderChatError, setOrderChatError] = useState("");
  const [routeMessage, setRouteMessage] = useState(false);

  const [testCatalogBusy, setTestCatalogBusy] = useState(false);
  const [productSearch, setProductSearch] = useState("");
  const [productStockFilter, setProductStockFilter] = useState<
    "all" | "published" | "hidden" | "low_stock" | "out_of_stock"
  >("all");
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [bulkCategory, setBulkCategory] = useState("");
  const [bulkStockValue, setBulkStockValue] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [quickEdit, setQuickEdit] = useState<{
    id: string;
    field: "price" | "stock";
    value: string;
  } | null>(null);
  const [quickEditBusy, setQuickEditBusy] = useState(false);
  const [transactionSearch, setTransactionSearch] = useState("");
  const [showBulkImporter, setShowBulkImporter] = useState(false);

  const [paymentPromptPhone, setPaymentPromptPhone] = useState("");
  const [paymentPromptMethod, setPaymentPromptMethod] = useState("till");
  const [paymentPrompting, setPaymentPrompting] = useState(false);
  const [paymentPromptMessage, setPaymentPromptMessage] = useState("");

  const [sellerInitialReportId, setSellerInitialReportId] = useState(() => {
    const p = getDashboardRoutePath();
    const id = p.startsWith("/dashboard/reports/")
      ? decodeURIComponent(p.slice("/dashboard/reports/".length).split("/")[0] || "")
      : "";
    return id && id !== "new" ? id : "";
  });

  const [subscriptionClock, setSubscriptionClock] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setSubscriptionClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<{ displayName?: string; phone?: string } | null>(null);
  const [error, setError] = useState("");
  const [shop, setShop] = useState<{
    name: string;
    slug: string;
    status?: string;
    description: string;
    logoUrl?: string;
    whatsappNumber?: string;
    contactPhone?: string;
    contactEmail?: string;
    termsAndConditions?: string;
    privacyPolicy?: string;
    returnPolicy?: string;
    deliveryPolicy?: string;
    faqs?: Array<{ question: string; answer: string }>;
    theme?: string;
  } | null>(null);

  const [products, setProducts] = useState<any[]>([]);
  const [productStats, setProductStats] = useState<{
    totalProducts: number;
    activeProducts: number;
    hiddenProducts: number;
    lowStockCount: number;
    outOfStockCount: number;
    categories: Array<{ name: string; count: number }>;
    lowStockProducts: any[];
  }>({
    totalProducts: 0,
    activeProducts: 0,
    hiddenProducts: 0,
    lowStockCount: 0,
    outOfStockCount: 0,
    categories: [],
    lowStockProducts: [],
  });
  const [productsTotal, setProductsTotal] = useState(0);
  const [productsOffset, setProductsOffset] = useState(0);
  const [productsHasMore, setProductsHasMore] = useState(false);
  const [loadingMoreProducts, setLoadingMoreProducts] = useState(false);
  const [loadingProductDetail, setLoadingProductDetail] = useState(false);
  const [orders, setOrders] = useState<any[]>([]);

  const [tab, setTab] = useState<SellerTabId>(() => {
    if (getDashboardRoutePath().startsWith("/dashboard/reports")) return "reports";
    if (getDashboardRoutePath().startsWith("/dashboard/subscriptions")) return "subscriptions";
    const params = new URLSearchParams(window.location.search);
    if (params.get("subscription") === "1") return "subscriptions";
    const requested = params.get("tab") || "";
    return (ALL_SELLER_TABS.includes(requested as SellerTabId) ? requested : "overview") as SellerTabId;
  });

  const [editing, setEditing] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [orderFilter, setOrderFilter] = useState("all");
  const [period, setPeriod] = useState("7");
  const [hoveredChartDay, setHoveredChartDay] = useState<number | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profile, setProfile] = useState<any>({
    displayName: "",
    email: "",
    phone: "",
    avatarUrl: "",
  });
  const [tickets, setTickets] = useState<any[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [selectedDetail, setSelectedDetail] = useState<any>(null);
  const [routeOrderNumber, setRouteOrderNumber] = useState(
    isKingsleyDashboardRoot ? "" : initialOrderNumber
  );
  const [ticketForm, setTicketForm] = useState<any>({
    subject: "",
    category: "general",
    message: "",
  });
  const [credentialForm, setCredentialForm] = useState<any>({
    accountType: "CustomerBuyGoodsOnline",
    environment: "production",
    shortcode: "",
    consumerKey: "",
    consumerSecret: "",
    passkey: "",
  });
  const [credentialStatus, setCredentialStatus] = useState<any>({
    till: { configured: false },
    paybill: { configured: false },
  });
  const [emailConfig, setEmailConfig] = useState<any>({
    fromName: "",
    fromEmail: "",
    replyToEmail: "",
    notificationEmail: "",
    apiKey: "",
  });
  const [emailStatus, setEmailStatus] = useState<any>({
    configured: false,
    fromEmail: "",
    replyToEmail: "",
  });
  const [emailTestTo, setEmailTestTo] = useState("");
  const [emailTestSending, setEmailTestSending] = useState(false);
  const [payoutForm, setPayoutForm] = useState<any>({
    tillPartyB: "",
    paybillPartyB: "",
    accountReference: "",
    defaultPayoutMethod: "till",
  });
  const [subscriptionData, setSubscriptionData] = useState<any>(null);

  const productsLoadedRef = useRef(false);
  const productDetailSeqRef = useRef(0);

  async function fetchMerchantProductsPage(
    offsetVal = 0,
    searchTerm = productSearch,
    append = false,
    filterVal = productStockFilter
  ) {
    if (append) setLoadingMoreProducts(true);
    try {
      const params = new URLSearchParams({
        action: "products",
        limit: "50",
        offset: String(offsetVal),
        filter: filterVal,
      });
      if (searchTerm.trim()) params.set("search", searchTerm.trim());
      const r = await fetch("/api/merchant?" + params.toString(), {
        credentials: "same-origin",
        cache: "no-store",
      });
      const d = await readApiResponse(r);
      if (!r.ok) throw Error(d.error || "Could not load catalogue");
      const incoming: any[] = Array.isArray(d.products) ? d.products : [];
      if (d.shop) setShop(d.shop);
      if (!append) setSelectedProductIds([]);
      setProducts((current: any[]) => {
        if (!append) return incoming;
        const known = new Set(current.map((item: any) => item.id));
        return [...current, ...incoming.filter((item: any) => !known.has(item.id))];
      });
      setProductsTotal(Number(d.total ?? incoming.length));
      setProductsOffset(offsetVal + incoming.length);
      setProductsHasMore(Boolean(d.hasMore));
      if (d.stats) {
        setProductStats({
          totalProducts: Number(d.stats.totalProducts || 0),
          activeProducts: Number(d.stats.activeProducts || 0),
          hiddenProducts: Number(
            d.stats.hiddenProducts ??
              Math.max(0, Number(d.stats.totalProducts || 0) - Number(d.stats.activeProducts || 0))
          ),
          lowStockCount: Number(d.stats.lowStockCount || 0),
          outOfStockCount: Number(d.stats.outOfStockCount || 0),
          categories: Array.isArray(d.stats.categories) ? d.stats.categories : [],
          lowStockProducts: Array.isArray(d.stats.lowStockProducts) ? d.stats.lowStockProducts : [],
        });
      }
      productsLoadedRef.current = true;
      return d;
    } finally {
      if (append) setLoadingMoreProducts(false);
    }
  }

  async function hydrateProductDetail(productId: string, target: "edit" | "detail") {
    if (!productId) return;
    const seq = ++productDetailSeqRef.current;
    setLoadingProductDetail(true);
    try {
      const r = await fetch(
        "/api/merchant?action=product-detail&id=" + encodeURIComponent(productId),
        { credentials: "same-origin", cache: "no-store" }
      );
      const d = await readApiResponse(r);
      if (!r.ok || !d.product || seq !== productDetailSeqRef.current) return;
      const full = d.product;
      setProducts((current) =>
        current.map((item) => (String(item.id) === String(full.id) ? full : item))
      );
      if (target === "edit") {
        setEditing((cur: any) =>
          cur && String(cur.id) === String(full.id)
            ? {
                ...full,
                type: full.type,
                price: String(full.price),
                stock: full.stockQuantity ?? "",
                metadata: full.metadata || {},
              }
            : cur
        );
      } else {
        setSelectedDetail((cur: any) =>
          cur?.type === "product" && String(cur.data?.id) === String(full.id)
            ? { type: "product", data: full }
            : cur
        );
      }
    } catch {
    } finally {
      if (seq === productDetailSeqRef.current) setLoadingProductDetail(false);
    }
  }

  async function load() {
    setError("");
    const s = await fetch("/api/auth?action=session", {
      credentials: "same-origin",
      cache: "no-store",
    });
    const sd = await readApiResponse(s);
    if (!s.ok) {
      window.location.href = "/login";
      return;
    }
    setUser(sd.user);
    setLoading(false);

    const [r, o] = await Promise.all([
      fetch(
        "/api/merchant?action=products&limit=50&offset=0&filter=" +
          encodeURIComponent(productStockFilter) +
          (productSearch.trim() ? "&search=" + encodeURIComponent(productSearch.trim()) : ""),
        { credentials: "same-origin", cache: "no-store" }
      ),
      fetch("/api/merchant?action=orders", { credentials: "same-origin", cache: "no-store" }),
    ]);
    const [d, od] = await Promise.all([readApiResponse(r), readApiResponse(o)]);
    if (!r.ok) throw Error(d.error || "Could not load catalogue");
    if (!o.ok) throw Error(od.error || "Could not load orders");
    setShop(d.shop);
    setSelectedProductIds([]);
    setProducts(d.products || []);
    setProductsTotal(Number(d.total ?? (d.products || []).length));
    setProductsOffset((d.products || []).length);
    setProductsHasMore(Boolean(d.hasMore));
    if (d.stats) {
      setProductStats({
        totalProducts: Number(d.stats.totalProducts || 0),
        activeProducts: Number(d.stats.activeProducts || 0),
        hiddenProducts: Number(
          d.stats.hiddenProducts ??
            Math.max(0, Number(d.stats.totalProducts || 0) - Number(d.stats.activeProducts || 0))
        ),
        lowStockCount: Number(d.stats.lowStockCount || 0),
        outOfStockCount: Number(d.stats.outOfStockCount || 0),
        categories: Array.isArray(d.stats.categories) ? d.stats.categories : [],
        lowStockProducts: Array.isArray(d.stats.lowStockProducts) ? d.stats.lowStockProducts : [],
      });
    }
    productsLoadedRef.current = true;
    setOrders(od.orders || []);
    setLoading(false);

    void (async () => {
      try {
        const dr = await fetch("/api/custom-domain", {
          credentials: "same-origin",
          cache: "no-store",
        });
        const dd = await readApiResponse(dr);
        if (dr.ok) {
          const activeDomain = (dd.domains || []).find(
            (domain: any) =>
              (domain.verified || domain.storefrontVerified) && domain.storefrontVerified !== false
          );
          setCustomStoreDomain(activeDomain?.hostname || "");
        }
      } catch (domainLoadError) {
        console.warn("Custom storefront domain could not be loaded.", domainLoadError);
      }
      try {
        const sr = await fetch("/api/merchant?action=subscription", {
          credentials: "same-origin",
          cache: "no-store",
        });
        const sub = await readApiResponse(sr);
        if (sr.ok) setSubscriptionData(sub);
      } catch (subscriptionLoadError) {
        console.warn("Subscription status could not be loaded.", subscriptionLoadError);
      }
    })();

    const currentPath = getDashboardRoutePath();
    const isReportsRoute =
      currentPath === "/dashboard/reports" || currentPath.startsWith("/dashboard/reports/");
    const isSubscriptionCheckout = currentPath.startsWith("/dashboard/subscriptions/checkout/");
    const routeParts = currentPath.replace(/^\/dashboard\/?/, "").split("/").filter(Boolean);
    const isMessages = !isReportsRoute && routeParts[routeParts.length - 1] === "message";
    const dashboardTabRoutes = ALL_SELLER_TABS.filter((t) => t !== "reports");
    const isDashboardTabRoute =
      routeParts.length === 1 && (dashboardTabRoutes as readonly string[]).includes(routeParts[0]);
    const isEditorPath =
      routeParts[0] === "products" && (routeParts[1] === "new" || routeParts[2] === "edit");
    const isSellerRecordRoute =
      routeParts.length === 2 &&
      (routeParts[0] === "products" || routeParts[0] === "transactions") &&
      !isEditorPath;
    const activeOrderNumber =
      isKingsleyDashboardRoot ||
      isReportsRoute ||
      isSubscriptionCheckout ||
      isDashboardTabRoute ||
      isSellerRecordRoute
        ? ""
        : decodeURIComponent(
            routeParts[isMessages ? routeParts.length - 2 : routeParts.length - 1] || ""
          );

    if (isReportsRoute) {
      setRouteMessage(false);
      setRouteOrderNumber("");
      setSelectedDetail(null);
      const reportPart = currentPath.slice("/dashboard/reports/".length).split("/")[0] || "";
      setSellerInitialReportId(reportPart && reportPart !== "new" ? decodeURIComponent(reportPart) : "");
      setTab("reports");
    } else if (isSubscriptionCheckout) {
      setRouteMessage(false);
      setRouteOrderNumber("");
      setSelectedDetail(null);
      setSubscriptionCheckoutPlanId(decodeURIComponent(routeParts[2] || ""));
      setTab("subscriptions");
    } else if (isEditorPath) {
      setRouteMessage(false);
      setRouteOrderNumber("");
      setSelectedDetail(null);
      setSubscriptionCheckoutPlanId("");
      setTab("products");
      const productId = routeParts[1] === "new" ? "" : decodeURIComponent(routeParts[1]);
      const product = (d.products || []).find((item: any) => String(item.id) === productId);
      setEditing(
        product
          ? {
              ...product,
              type: product.type,
              price: String(product.price),
              stock: product.stockQuantity ?? "",
              metadata: product.metadata || {},
            }
          : {
              id: productId || undefined,
              name: "",
              description: "",
              type: "physical",
              price: "",
              stock: "",
              sku: "",
              images: [],
              metadata: {},
            }
      );
      if (productId) void hydrateProductDetail(productId, "edit");
    } else if (isSellerDetailRoute) {
      setRouteMessage(false);
      setRouteOrderNumber("");
      setSubscriptionCheckoutPlanId("");
      const type = routeParts[0] === "products" ? "product" : "transaction";
      const targetId = decodeURIComponent(routeParts[1] || "");
      const record = (type === "product" ? d.products || [] : []).find(
        (item: any) => String(item.id) === targetId
      );
      setSelectedDetail(record ? { type, data: record } : null);
      setTab(type === "product" ? "products" : "transactions");
      if (type === "product" && targetId) {
        void (async () => {
          const seq = ++productDetailSeqRef.current;
          setLoadingProductDetail(true);
          try {
            const pr = await fetch(
              "/api/merchant?action=product-detail&id=" + encodeURIComponent(targetId),
              { credentials: "same-origin", cache: "no-store" }
            );
            const pd = await readApiResponse(pr);
            if (pr.ok && pd.product && seq === productDetailSeqRef.current) {
              setSelectedDetail({ type: "product", data: pd.product });
            }
          } catch {
          } finally {
            if (seq === productDetailSeqRef.current) setLoadingProductDetail(false);
          }
        })();
      }
    } else {
      setSubscriptionCheckoutPlanId("");
      setRouteMessage(isMessages);
      if (activeOrderNumber) {
        const activeOrder = (od.orders || []).find(
          (item: any) => item.order_number === activeOrderNumber
        );
        if (activeOrder) {
          setSelectedDetail({ type: "order", data: activeOrder });
          setRouteOrderNumber(activeOrderNumber);
          setPaymentPromptPhone(activeOrder.customer_phone || "");
          setTab("orders");
        } else {
          setSelectedDetail(null);
          setRouteOrderNumber(activeOrderNumber);
        }
      } else {
        const params = new URLSearchParams(window.location.search);
        const requested =
          params.get("subscription") === "1"
            ? "subscriptions"
            : params.get("tab") || routeParts[0] || "";
        setTab(
          (ALL_SELLER_TABS.includes(requested as SellerTabId) ? requested : "overview") as SellerTabId
        );
      }
    }

    try {
      const urls = [
        "profile",
        "payment-settings",
        "tickets",
        "transactions",
        "api-credentials",
        "email-credentials",
      ];
      const rs = await Promise.all(
        urls.map((x) =>
          fetch("/api/store?action=" + x, { credentials: "same-origin", cache: "no-store" }).catch(
            () => null
          )
        )
      );
      const ds = await Promise.all(rs.map(async (resp) => (resp ? readApiResponse(resp) : {})));
      if (rs[0]?.ok) {
        const personalProfile = ds[0].profile || {};
        setProfile(personalProfile);
        if (String(personalProfile.displayName || "").trim()) {
          setUser((current: any) => ({ ...current, displayName: personalProfile.displayName }));
        }
      }
      if (rs[1]?.ok) {
        setPaymentPromptMethod(ds[1].defaultPayoutMethod || "till");
        setPayoutForm({
          tillPartyB: ds[1].tillPartyB || "",
          paybillPartyB: ds[1].paybillPartyB || "",
          accountReference: ds[1].accountReference || "",
          defaultPayoutMethod: ds[1].defaultPayoutMethod || "till",
        });
        setCredentialForm((v: any) => ({
          ...v,
          shortcode: ds[1].shortcode || "",
          accountType: ds[1].accountType || "CustomerBuyGoodsOnline",
          environment: ds[1].environment || "production",
        }));
      }
      if (rs[2]?.ok) setTickets(ds[2].tickets || []);
      if (rs[3]?.ok) {
        setTransactions(ds[3].transactions || []);
        const route = getDashboardRoutePath().split("/").filter(Boolean);
        if (route.length === 3 && route[0] === "dashboard" && route[1] === "transactions") {
          const found = (ds[3].transactions || []).find(
            (item: any) => String(item.id) === decodeURIComponent(route[2])
          );
          if (found) setSelectedDetail({ type: "transaction", data: found });
        }
      }
      if (rs[4]?.ok) {
        const status = ds[4].credentialsByType || {
          till: { configured: false },
          paybill: { configured: false },
        };
        setCredentialStatus(status);
        const selected = ds[1].defaultPayoutMethod === "paybill" ? "paybill" : "till";
        setCredentialForm((v: any) => ({
          ...v,
          shortcode: status[selected]?.shortcode || "",
          environment: status[selected]?.environment || "production",
        }));
      }
      if (rs[5]?.ok) {
        const status = ds[5] || {};
        setEmailStatus(status);
        setEmailConfig((v: any) => ({
          ...v,
          fromName: shop?.name || "",
          fromEmail: status.fromEmail || "",
          replyToEmail: status.replyToEmail || "",
          notificationEmail: status.notificationEmail || ds[0]?.profile?.email || "",
          apiKey: "",
        }));
      }
    } catch (optionalError) {
      console.warn("Some optional seller dashboard data could not be loaded.", optionalError);
    }
  }

  useEffect(() => {
    load()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!productsLoadedRef.current || tab !== "products") return;
    const timer = window.setTimeout(() => {
      fetchMerchantProductsPage(0, productSearch, false, productStockFilter).catch((e) =>
        setError(e.message)
      );
    }, 200);
    return () => window.clearTimeout(timer);
  }, [productSearch, productStockFilter, tab]);

  useEffect(() => {
    if (!routeOrderNumber) return;
    let active = true;
    let busy = false;
    let stopped = false;
    const refreshOrder = async () => {
      if (busy || stopped) return;
      busy = true;
      try {
        const r = await fetch("/api/merchant?action=orders", {
          credentials: "same-origin",
          cache: "no-store",
        });
        const d = await readApiResponse(r);
        if (!r.ok) throw Error(d.error || "Could not refresh order");
        if (!active) return;
        const latest = (d.orders || []).find((item: any) => item.order_number === routeOrderNumber);
        if (latest) {
          setOrders(d.orders || []);
          setSelectedDetail((current: any) =>
            current?.type === "order" && current.data.id === latest.id
              ? { ...current, data: latest }
              : current
          );
          const st = String(latest.status || "").toLowerCase();
          const del = String(latest.delivery_status || "").toLowerCase();
          const pay = String(latest.payment_status || "").toLowerCase();
          if (st === "cancelled" || (st === "fulfilled" && del === "delivered" && pay === "succeeded")) {
            stopped = true;
          }
        }
      } catch (e: any) {
        if (active) setError(e.message);
      } finally {
        busy = false;
      }
    };
    refreshOrder();
    const timer = window.setInterval(() => {
      if (!document.hidden && !stopped) void refreshOrder();
    }, 20000);
    const onVis = () => {
      if (!document.hidden && !stopped) void refreshOrder();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [routeOrderNumber]);

  useEffect(() => {
    const syncRoute = () => {
      const currentPath = getDashboardRoutePath();
      const isReportsRoute =
        currentPath === "/dashboard/reports" || currentPath.startsWith("/dashboard/reports/");
      if (currentPath.startsWith("/dashboard/subscriptions/checkout/")) {
        setRouteMessage(false);
        setRouteOrderNumber("");
        setSelectedDetail(null);
        setSubscriptionCheckoutPlanId(decodeURIComponent(currentPath.split("/")[4] || ""));
        setTab("subscriptions");
        return;
      }
      const detailParts = currentPath.split("/").filter(Boolean);
      if (
        !(
          detailParts[0] === "dashboard" &&
          detailParts[1] === "products" &&
          (detailParts[2] === "new" || detailParts[3] === "edit")
        )
      ) {
        setEditing(null);
      }
      if (
        detailParts[0] === "dashboard" &&
        detailParts[1] === "products" &&
        (detailParts[2] === "new" || detailParts[3] === "edit")
      ) {
        setSelectedDetail(null);
        setRouteOrderNumber("");
        setSubscriptionCheckoutPlanId("");
        setTab("products");
        const id = detailParts[2] === "new" ? "" : decodeURIComponent(detailParts[2]);
        const found = products.find((item: any) => String(item.id) === id);
        setEditing(
          found
            ? {
                ...found,
                type: found.type,
                price: String(found.price),
                stock: found.stockQuantity ?? "",
                metadata: found.metadata || {},
              }
            : {
                id: id || undefined,
                name: "",
                description: "",
                type: "physical",
                price: "",
                stock: "",
                sku: "",
                images: [],
                metadata: {},
              }
        );
        if (id) void hydrateProductDetail(id, "edit");
        return;
      }
      if (
        detailParts.length === 3 &&
        detailParts[0] === "dashboard" &&
        ["products", "transactions"].includes(detailParts[1])
      ) {
        const type = detailParts[1] === "products" ? "product" : "transaction";
        const list = type === "product" ? products : transactions;
        const id = decodeURIComponent(detailParts[2]);
        const record = list.find((item: any) => String(item.id) === id);
        setRouteMessage(false);
        setRouteOrderNumber("");
        setSubscriptionCheckoutPlanId("");
        setSelectedDetail(record ? { type, data: record } : null);
        setTab(type === "product" ? "products" : "transactions");
        if (type === "product" && id) void hydrateProductDetail(id, "detail");
        return;
      }
      setSubscriptionCheckoutPlanId("");
      if (isReportsRoute) {
        setRouteMessage(false);
        setRouteOrderNumber("");
        setSelectedDetail(null);
        const reportPart = currentPath.slice("/dashboard/reports/".length).split("/")[0] || "";
        setSellerInitialReportId(
          reportPart && reportPart !== "new" ? decodeURIComponent(reportPart) : ""
        );
        setTab("reports");
        return;
      }
      const parts = currentPath.replace(/^\/dashboard\/?/, "").split("/").filter(Boolean);
      const isMessages = parts[parts.length - 1] === "message";
      const dashboardTabs = ALL_SELLER_TABS.filter((t) => t !== "reports");
      const isTabRoute =
        parts.length === 1 && (dashboardTabs as readonly string[]).includes(parts[0]);
      const number = isTabRoute
        ? ""
        : parts.length
        ? decodeURIComponent(parts[isMessages ? parts.length - 2 : parts.length - 1] || "")
        : "";
      setRouteMessage(isMessages);
      setRouteOrderNumber(number);
      if (number) {
        const match = orders.find((item: any) => item.order_number === number);
        if (match) {
          setSelectedDetail({ type: "order", data: match });
          setPaymentPromptPhone(match.customer_phone || "");
        }
        setTab("orders");
      } else {
        setSelectedDetail(null);
        const requested =
          new URLSearchParams(window.location.search).get("tab") || parts[0] || "";
        setTab(
          (ALL_SELLER_TABS.includes(requested as SellerTabId) ? requested : "overview") as SellerTabId
        );
      }
    };
    window.addEventListener("popstate", syncRoute);
    return () => window.removeEventListener("popstate", syncRoute);
  }, [orders, products, transactions]);

  function navigateSellerTab(nextTab: SellerTabId) {
    if (!ALL_SELLER_TABS.includes(nextTab)) return;
    const target = nextTab === "overview" ? dashboardUrl() : dashboardUrl("/" + encodeURIComponent(nextTab));
    if (getDashboardRoutePath() + window.location.search !== target) {
      window.history.pushState({ sellerTab: nextTab }, "", target);
    }
    setRouteMessage(false);
    setRouteOrderNumber("");
    setSelectedDetail(null);
    setSubscriptionCheckoutPlanId("");
    setTab(nextTab);
    setError("");
    setNotice("");
    setMobileMenuOpen(false);
    window.scrollTo(0, 0);
  }

  function openSubscriptionCheckout(planId: string) {
    setSubscriptionCheckoutPlanId(planId);
    setTab("subscriptions");
    setRouteMessage(false);
    setRouteOrderNumber("");
    setSelectedDetail(null);
    window.history.pushState(
      { subscriptionCheckoutPlanId: planId },
      "",
      dashboardUrl("/subscriptions/checkout/" + encodeURIComponent(planId))
    );
    window.scrollTo(0, 0);
  }

  function closeSubscriptionCheckout() {
    setSubscriptionCheckoutPlanId("");
    window.history.pushState({ sellerTab: "subscriptions" }, "", dashboardUrl("/subscriptions"));
    setTab("subscriptions");
    window.scrollTo(0, 0);
  }

  function openProductEditor(product?: any) {
    const next = product
      ? {
          ...product,
          type: product.type,
          price: String(product.price),
          stock: product.stockQuantity ?? "",
          metadata: product.metadata || {},
        }
      : {
          name: "",
          description: "",
          type: "physical",
          price: "",
          stock: "",
          sku: "",
          images: [],
          metadata: {},
        };
    setEditing(next);
    setSelectedDetail(null);
    setTab("products");
    const target = product
      ? dashboardUrl("/products/" + encodeURIComponent(String(product.id)) + "/edit")
      : dashboardUrl("/products/new");
    window.history.pushState({ productEditor: true }, "", target);
    window.scrollTo(0, 0);
    if (product?.id) void hydrateProductDetail(String(product.id), "edit");
  }

  function closeProductEditor() {
    productDetailSeqRef.current++;
    setLoadingProductDetail(false);
    setEditing(null);
    window.history.pushState({ sellerTab: "products" }, "", dashboardUrl("/products"));
    window.scrollTo(0, 0);
  }

  function openSellerDetail(type: "product" | "transaction", data: any) {
    setSelectedDetail({ type, data });
    setTab(type === "product" ? "products" : "transactions");
    setRouteOrderNumber("");
    const target =
      dashboardUrl("/" +
      (type === "product" ? "products" : "transactions") +
      "/" +
      encodeURIComponent(String(data.id)));
    if (window.location.pathname !== target) {
      window.history.pushState({ sellerDetailType: type, sellerDetailId: data.id }, "", target);
    }
    window.scrollTo(0, 0);
    if (type === "product" && data?.id) void hydrateProductDetail(String(data.id), "detail");
  }

  function closeSellerDetail() {
    productDetailSeqRef.current++;
    setLoadingProductDetail(false);
    const target = dashboardUrl("/" + (selectedDetail?.type === "transaction" ? "transactions" : "products"));
    setSelectedDetail(null);
    window.history.pushState({}, "", target);
    setTab(selectedDetail?.type === "transaction" ? "transactions" : "products");
    window.scrollTo(0, 0);
  }

  function openOrder(order: any) {
    const number = String(order.order_number || "");
    window.history.pushState({ orderNumber: number }, "", dashboardUrl("/" + encodeURIComponent(number)));
    setRouteMessage(false);
    setRouteOrderNumber(number);
    setTab("orders");
    setSelectedDetail({ type: "order", data: order });
    setPaymentPromptPhone(order.customer_phone || "");
    window.scrollTo(0, 0);
  }

  function closeOrder() {
    window.history.pushState({ sellerTab: "orders" }, "", dashboardUrl("/orders"));
    setRouteMessage(false);
    setRouteOrderNumber("");
    setSelectedDetail(null);
    setTab("orders");
    window.scrollTo(0, 0);
  }

  function openOrderMessages() {
    if (!routeOrderNumber) return;
    window.history.pushState(
      { orderNumber: routeOrderNumber, message: true },
      "",
      dashboardUrl("/" + encodeURIComponent(routeOrderNumber) + "/message")
    );
    setRouteMessage(true);
    window.scrollTo(0, 0);
  }

  function closeOrderMessages() {
    window.history.pushState({}, "", dashboardUrl("/" + encodeURIComponent(routeOrderNumber)));
    setRouteMessage(false);
  }

  useEffect(() => {
    if (selectedDetail?.type !== "order") {
      setOrderChatMessages([]);
      setOrderChatError("");
      return;
    }
    let live = true;
    const refresh = () =>
      fetch(
        "/api/merchant?action=order-chat&orderId=" + encodeURIComponent(selectedDetail.data.id),
        { credentials: "same-origin", cache: "no-store" }
      )
        .then(async (r) => {
          const d = await readApiResponse(r);
          if (!r.ok) throw Error(d.error || "Could not load conversation");
          if (live) {
            setOrderChatMessages(d.messages || []);
            setOrderChatAttachments(d.attachments || []);
          }
        })
        .catch((e) => {
          if (live) setOrderChatError(e.message);
        });
    refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) refresh();
    }, 15000);
    const onVis = () => {
      if (!document.hidden) refresh();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      live = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [selectedDetail?.type, selectedDetail?.data?.id]);

  useEffect(() => {
    if (selectedDetail?.type === "order") {
      setPaymentPromptPhone(selectedDetail.data.customer_phone || "");
    }
  }, [selectedDetail?.type, selectedDetail?.data?.id]);

  async function sendMerchantMessage(e: any) {
    e.preventDefault();
    if (!orderChatDraft.trim() || orderChatSending || selectedDetail?.type !== "order") return;
    setOrderChatSending(true);
    setOrderChatError("");
    try {
      const r = await fetch("/api/merchant?action=order-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ orderId: selectedDetail.data.id, message: orderChatDraft }),
      });
      const d = await readApiResponse(r);
      if (!r.ok) throw Error(d.error || "Message could not be sent");
      setOrderChatMessages(d.messages || []);
      setOrderChatDraft("");
    } catch (e: any) {
      setOrderChatError(e.message);
    } finally {
      setOrderChatSending(false);
    }
  }

  async function uploadMerchantAttachment(file?: File) {
    if (!file || selectedDetail?.type !== "order") return;
    if (file.size > 10485760) {
      setOrderChatError("Each attachment must be 10 MB or smaller.");
      return;
    }
    setOrderChatError("");
    try {
      const sign = await fetch("/api/store?action=chat-attachment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          orderId: selectedDetail.data.id,
          mode: "upload",
          fileName: file.name,
          contentType: file.type,
          size: file.size,
        }),
      });
      const sd = await readApiResponse(sign);
      if (!sign.ok) throw Error(sd.error || "Could not prepare upload");
      const put = await fetch(sd.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!put.ok) throw Error("File upload failed. Please retry.");
      const done = await fetch("/api/store?action=chat-attachment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          orderId: selectedDetail.data.id,
          mode: "complete",
          attachmentId: sd.attachmentId,
        }),
      });
      const dd = await readApiResponse(done);
      if (!done.ok) throw Error(dd.error || "Could not confirm upload");
      setOrderChatAttachments((a) => [...a, dd.attachment]);
    } catch (e: any) {
      setOrderChatError(e.message);
    }
  }

  async function downloadMerchantAttachment(id: string) {
    try {
      const r = await fetch("/api/store?action=chat-attachment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          orderId: selectedDetail.data.id,
          mode: "download",
          attachmentId: id,
        }),
      });
      const d = await readApiResponse(r);
      if (!r.ok) throw Error(d.error || "Download unavailable");
      window.open(d.url, "_blank", "noopener,noreferrer");
    } catch (e: any) {
      setOrderChatError(e.message);
    }
  }

  async function logout() {
    await fetch("/api/auth?action=logout", { method: "POST", credentials: "same-origin" });
    window.location.href = "/login";
  }

  async function saveProduct(e: any) {
    e.preventDefault();
    if (loadingProductDetail) return;
    setSaving(true);
    setNotice("");
    setError("");
    try {
      const r = await fetch("/api/merchant?action=product", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(editing),
      });
      const d = await readApiResponse(r);
      if (!r.ok) throw Error(d.error || "Save failed");
      setEditing(null);
      if (
        getDashboardRoutePath().startsWith("/dashboard/products/") &&
        (getDashboardRoutePath().endsWith("/edit") || getDashboardRoutePath().endsWith("/new"))
      ) {
        window.history.pushState({ sellerTab: "products" }, "", dashboardUrl("/products"));
      }
      await fetchMerchantProductsPage(0, productSearch, false);
      setNotice("Product saved successfully.");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function uploadBulkProductImage(file: File): Promise<string> {
    const compressed = await compressImageForUpload(file, {
      maxDimension: 1200,
      quality: 0.82,
      preferWebp: true,
    });
    const sign = await fetch("/api/merchant?action=product-image-upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        kind: "products",
        fileName: compressed.name,
        contentType: compressed.type,
        size: compressed.size,
      }),
    });
    const sd = await readApiResponse(sign);
    if (!sign.ok || !sd.uploadUrl || !sd.imageKey) {
      throw Error(sd?.error || "Could not prepare ZIP image upload.");
    }
    await uploadToObjectStorage(sd.uploadUrl, compressed, "Product image " + compressed.name);
    return String(sd.imageKey);
  }

  async function exportInventoryCsv() {
    setError("");
    try {
      const r = await fetch("/api/merchant?action=products-export", {
        credentials: "same-origin",
      });
      if (!r.ok) {
        const d = await readApiResponse(r);
        throw Error(d.error || "Could not export inventory CSV.");
      }
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "dasmarket-inventory.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      setError(e?.message || "Could not export inventory CSV.");
    }
  }

  async function removeProduct(id: string) {
    if (!window.confirm("Delete this product? This cannot be undone.")) return;
    const r = await fetch("/api/merchant?action=product&id=" + encodeURIComponent(id), {
      method: "DELETE",
      credentials: "same-origin",
    });
    const d = await readApiResponse(r);
    if (!r.ok) {
      setError(d.error || "Delete failed");
      return;
    }
    await fetchMerchantProductsPage(0, productSearch, false);
    setNotice("Product deleted.");
  }

  async function setStatus(id: string, active: boolean) {
    const r = await fetch("/api/merchant?action=product-status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ id, active }),
    });
    const d = await readApiResponse(r);
    if (!r.ok) {
      setError(d.error || "Update failed");
      return;
    }
    setSelectedDetail((current: any) =>
      current?.type === "product" && current.data.id === id
        ? { ...current, data: { ...current.data, active } }
        : current
    );
    await fetchMerchantProductsPage(0, productSearch, false);
    setNotice(active ? "Product published." : "Product hidden from your shop.");
  }

  function toggleProductSelection(id: string) {
    setSelectedProductIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function toggleSelectAllProducts(visibleIds: string[]) {
    if (!visibleIds.length) return;
    const allSelected = visibleIds.every((id) => selectedProductIds.includes(id));
    if (allSelected) {
      setSelectedProductIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedProductIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  }

  async function runBulkProductAction(
    operation: "publish" | "hide" | "delete" | "set_category" | "set_stock" | "adjust_stock",
    opts?: { category?: string; stock?: string; delta?: number }
  ) {
    if (!selectedProductIds.length || bulkBusy) return;
    if (
      operation === "delete" &&
      !window.confirm(
        `Delete ${selectedProductIds.length} selected product${
          selectedProductIds.length === 1 ? "" : "s"
        }? This cannot be undone.`
      )
    ) {
      return;
    }
    setBulkBusy(true);
    setError("");
    setNotice("");
    try {
      const payload: Record<string, any> = {
        operation,
        ids: selectedProductIds,
      };
      if (operation === "set_category") payload.category = opts?.category ?? bulkCategory;
      if (operation === "set_stock") payload.stock = opts?.stock ?? bulkStockValue;
      if (operation === "adjust_stock") payload.delta = opts?.delta ?? 0;
      const r = await fetch("/api/merchant?action=products-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(payload),
      });
      const d = await readApiResponse(r);
      if (!r.ok) throw Error(d.error || "Bulk action failed.");
      await fetchMerchantProductsPage(0, productSearch, false, productStockFilter);
      setSelectedProductIds([]);
      if (operation === "set_stock") setBulkStockValue("");
      if (operation === "set_category") setBulkCategory("");
      const actionLabel: Record<string, string> = {
        publish: "published",
        hide: "hidden",
        delete: "deleted",
        set_category: "categorised",
        set_stock: "updated with new stock",
        adjust_stock: "adjusted",
      };
      setNotice(`${Number(d.affected || 0)} product(s) ${actionLabel[operation] || "updated"}.`);
    } catch (e: any) {
      setError(e?.message || "Bulk update failed.");
    } finally {
      setBulkBusy(false);
    }
  }

  async function saveQuickEdit() {
    if (!quickEdit || quickEditBusy) return;
    setQuickEditBusy(true);
    setError("");
    try {
      const payload =
        quickEdit.field === "price"
          ? { id: quickEdit.id, price: quickEdit.value }
          : { id: quickEdit.id, stock: quickEdit.value.trim() === "" ? null : quickEdit.value };
      const r = await fetch("/api/merchant?action=product-quick-update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(payload),
      });
      const d = await readApiResponse(r);
      if (!r.ok) throw Error(d.error || "Could not update product.");
      setProducts((prev) =>
        prev.map((item) =>
          String(item.id) === quickEdit.id
            ? {
                ...item,
                price: d.price !== undefined ? Number(d.price) : item.price,
                stockQuantity:
                  d.stockQuantity !== undefined ? d.stockQuantity : item.stockQuantity,
              }
            : item
        )
      );
      setQuickEdit(null);
      setNotice(quickEdit.field === "price" ? "Price updated." : "Stock quantity updated.");
      void fetchMerchantProductsPage(0, productSearch, false, productStockFilter);
    } catch (e: any) {
      setError(e?.message || "Quick update failed.");
    } finally {
      setQuickEditBusy(false);
    }
  }

  async function promptOrderPayment(order: any) {
    if (paymentPrompting) return;
    setPaymentPrompting(true);
    setPaymentPromptMessage("");
    try {
      const r = await fetch("/api/payments?action=order-prompt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          orderId: order.id,
          phone: paymentPromptPhone || order.customer_phone,
          paymentMethod: paymentPromptMethod,
        }),
      });
      const d = await readApiResponse(r);
      if (!r.ok) throw Error(d.error || "Could not send payment prompt");
      setPaymentPromptMessage(d.message || "STK prompt sent.");
      setNotice("M-PESA payment prompt sent for " + order.order_number + ".");
      await load();
    } catch (e: any) {
      setPaymentPromptMessage(e.message || "Payment prompt failed.");
    } finally {
      setPaymentPrompting(false);
    }
  }

  async function updateDeliveryStatus(id: string, deliveryStatus: string) {
    const r = await fetch("/api/merchant?action=order-delivery-status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ id, deliveryStatus }),
    });
    const d = await readApiResponse(r);
    if (!r.ok) {
      setError(d.error || "Delivery update failed");
      return;
    }
    setSelectedDetail((current: any) =>
      current?.type === "order" && current.data.id === id
        ? { ...current, data: { ...current.data, delivery_status: deliveryStatus } }
        : current
    );
    await load();
    setNotice("Delivery status updated. The buyer can now see this update.");
  }

  async function updateOrder(id: string, status: string) {
    const r = await fetch("/api/merchant?action=order-status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ id, status }),
    });
    const d = await readApiResponse(r);
    if (!r.ok) {
      setError(d.error || "Update failed");
      return;
    }
    setSelectedDetail((current: any) =>
      current?.type === "order" && current.data.id === id
        ? { ...current, data: { ...current.data, status } }
        : current
    );
    await load();
    setNotice("Order status updated.");
  }

  async function saveSettings(e: any) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const r = await fetch("/api/merchant?action=settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          name: shop?.name,
          description: shop?.description || "",
          logoUrl: shop?.logoUrl || "",
          whatsappNumber: shop?.whatsappNumber || "",
          theme: shop?.theme || "#e47a13",
        }),
      });
      const d = await readApiResponse(r);
      if (!r.ok) throw Error(d.error || "Settings save failed");
      setNotice("Shop settings saved.");
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  const money = (n: number) =>
    "KES " + Number(n || 0).toLocaleString("en-KE", { maximumFractionDigits: 0 });
  const pending = orders.filter((o) =>
    ["pending", "confirmed", "processing"].includes(String(o.status).toLowerCase())
  );
  const orderValue = orders.reduce((sum, o) => sum + Number(o.total || 0), 0);
  const paidOrders = orders.filter((o) =>
    ["succeeded", "success", "paid"].includes(String(o.payment_status || "").toLowerCase())
  );
  const fulfilledOrders = orders.filter(
    (o) =>
      String(o.status || "").toLowerCase() === "fulfilled" ||
      String(o.delivery_status || "").toLowerCase() === "delivered"
  );
  const paymentSuccessRate = orders.length
    ? Math.round((paidOrders.length / orders.length) * 100)
    : 0;
  const avgOrderValue = orders.length ? Math.round(orderValue / orders.length) : 0;
  const fulfilmentRate = orders.length
    ? Math.round((fulfilledOrders.length / orders.length) * 100)
    : 0;

  const topSellingMap = new Map<string, { name: string; units: number; revenue: number }>();
  for (const order of orders) {
    if (String(order.status || "").toLowerCase() === "cancelled") continue;
    for (const item of order.items || []) {
      const label = String(item?.name || "").trim();
      if (!label) continue;
      const key = label.toLowerCase();
      const qty = Math.max(1, Number(item?.quantity || 1));
      const rev = Number(item?.lineTotal || 0) / 100 || Number(item?.unitPrice || 0) / 100 * qty;
      const cur = topSellingMap.get(key) || { name: label, units: 0, revenue: 0 };
      cur.units += qty;
      cur.revenue += rev;
      topSellingMap.set(key, cur);
    }
  }
  const topSellingProducts = Array.from(topSellingMap.values())
    .sort((a, b) => b.revenue - a.revenue || b.units - a.units)
    .slice(0, 5);

  const totalProductsCount = productStats.totalProducts || products.length;
  const activeProductsCount = productStats.totalProducts
    ? productStats.activeProducts
    : products.filter((p) => p.active).length;
  const hiddenProductsCount = productStats.totalProducts
    ? productStats.hiddenProducts
    : products.filter((p) => !p.active).length;
  const lowStock = productStats.lowStockProducts.length
    ? productStats.lowStockProducts
    : products.filter((p) => p.stockQuantity !== null && Number(p.stockQuantity) <= 5 && p.active);
  const lowStockCount = productStats.totalProducts ? productStats.lowStockCount : lowStock.length;
  const outOfStockCount = productStats.totalProducts
    ? productStats.outOfStockCount
    : products.filter((p) => p.stockQuantity !== null && Number(p.stockQuantity) === 0).length;

  const filteredOrders = orders.filter((o) => {
    const q = query.trim().toLowerCase();
    const matches =
      !q ||
      [o.order_number, o.customer_name, o.customer_phone, o.status].some((v) =>
        String(v || "").toLowerCase().includes(q)
      );
    return matches && (orderFilter === "all" || String(o.status).toLowerCase() === orderFilter);
  });

  const days = Array.from({ length: Number(period) }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (Number(period) - 1 - i));
    d.setHours(0, 0, 0, 0);
    const next = new Date(d);
    next.setDate(next.getDate() + 1);
    const list = orders.filter((o) => {
      const t = new Date(o.created_at);
      return t >= d && t < next;
    });
    return {
      label: d.toLocaleDateString("en-KE", { day: "numeric", month: "short" }),
      count: list.length,
      value: list.reduce((s, o) => s + Number(o.total || 0), 0),
    };
  });
  const maxValue = Math.max(1, ...days.map((d) => d.value));
  const periodValueTotal = days.reduce((s, d) => s + d.value, 0);
  const periodOrderTotal = days.reduce((s, d) => s + d.count, 0);
  const activeBarSummary =
    hoveredChartDay !== null && days[hoveredChartDay] ? days[hoveredChartDay] : null;

  const categories = productStats.categories.length
    ? productStats.categories
    : ["Digital products", "Data bundles", "Shop products"]
        .map((name) => ({ name, count: products.filter((p) => p.category === name).length }))
        .filter((x) => x.count > 0);

  const notifications = [
    ...orders.slice(0, 4).map((o) => ({
      title: "New order " + o.order_number,
      detail: o.customer_name + " · " + money(o.total),
      time: o.created_at,
      kind: "order",
      data: o,
    })),
    ...lowStock.slice(0, 3).map((p) => ({
      title: "Low stock: " + p.name,
      detail: String(p.stockQuantity) + " remaining",
      time: "",
      kind: "stock",
      data: p,
    })),
  ].slice(0, 6);

  function exportOrders() {
    const rows = [
      ["Order number", "Date", "Customer", "Phone", "Total KES", "Status"],
      ...filteredOrders.map((o) => [
        o.order_number,
        o.created_at,
        o.customer_name,
        o.customer_phone,
        o.total,
        o.status,
      ]),
    ];
    const csv =
      "\ufeff" +
      rows
        .map((row) => row.map((v) => '"' + String(v ?? "").replace(/"/g, '""') + '"').join(","))
        .join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "dasnet-orders-" + new Date().toISOString().slice(0, 10) + ".csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const storeUrl = shop
    ? customStoreDomain
      ? "https://" + customStoreDomain
      : "https://" + shop.slug + ".dasmarket.co.ke"
    : "";

  async function copyStore() {
    if (!storeUrl) return;
    try {
      await navigator.clipboard.writeText(storeUrl);
      setNotice("Store link copied.");
    } catch {
      setNotice(storeUrl);
    }
  }

  const nav: Array<{
    id: SellerTabId;
    label: string;
    icon: any;
    group: "Workspace" | "Commerce" | "Storefront" | "Billing & Account";
  }> = [
    { id: "overview", label: "Overview", icon: LayoutDashboard, group: "Workspace" },
    { id: "notifications", label: "Notifications", icon: Bell, group: "Workspace" },
    { id: "reports", label: "Reports & Disputes", icon: MessageCircle, group: "Workspace" },
    { id: "products", label: "Products", icon: Package, group: "Commerce" },
    { id: "orders", label: "Orders & Sales", icon: ShoppingBag, group: "Commerce" },
    { id: "coupons", label: "Coupons & Offers", icon: TicketPercent, group: "Commerce" },
    { id: "settings", label: "Shop Settings", icon: Settings, group: "Storefront" },
    { id: "domains", label: "Custom Domain", icon: Globe, group: "Storefront" },
    { id: "campaigns", label: "WhatsApp Campaigns", icon: MessageCircle, group: "Storefront" },
    { id: "policies", label: "Shop Policies", icon: FileText, group: "Storefront" },
    { id: "transactions", label: "Transactions", icon: WalletCards, group: "Billing & Account" },
    { id: "payouts", label: "Payout Settings", icon: Wallet, group: "Billing & Account" },
    { id: "paystack", label: "Card Payments", icon: CreditCard, group: "Billing & Account" },
    { id: "api", label: "API & Email", icon: ShieldCheck, group: "Billing & Account" },
    { id: "subscriptions", label: "Subscriptions", icon: CreditCard, group: "Billing & Account" },
    { id: "account", label: "My Account", icon: Store, group: "Billing & Account" },
    { id: "tickets", label: "Support Tickets", icon: HelpCircle, group: "Billing & Account" },
  ];
  const navGroups = ["Workspace", "Commerce", "Storefront", "Billing & Account"] as const;
  const title =
    nav.find((x) => x.id === tab)?.label ||
    (tab === "payments" ? "Payments" : "Overview");

  const subscriptionSummaryText = (() => {
    const sub = subscriptionData?.subscription;
    if (!sub) return "Choose a plan to activate";
    if (sub.status === "trialing") {
      const endMs = new Date(sub.trial_ends_at || sub.current_period_end || 0).getTime();
      if (endMs > subscriptionClock) {
        const ms = Math.max(0, endMs - subscriptionClock);
        const d = Math.floor(ms / 86400000);
        const h = Math.floor((ms % 86400000) / 3600000);
        const m = Math.floor((ms % 3600000) / 60000);
        const s = Math.floor((ms % 60000) / 1000);
        return `Free trial · ${d}d ${h}h ${m}m ${s}s left`;
      }
      return "Trial expired";
    }
    if (sub.status === "active") {
      return (
        "Renews " +
        (sub.current_period_end
          ? new Date(sub.current_period_end).toLocaleDateString("en-KE")
          : "—")
      );
    }
    return String(sub.status || "Active");
  })();

  const productLimit = Number(subscriptionData?.subscription?.features?.product_limit ?? 50);
  const productLimitReached = productLimit > 0 && totalProductsCount >= productLimit;

  return (
    <main
      className={mobileMenuOpen ? "seller-app mobile-menu-open" : "seller-app"}
      data-theme="light"
    >
      <>
        {mobileMenuOpen && (
          <button
            className="seller-mobile-scrim"
            aria-label="Close navigation"
            onClick={() => setMobileMenuOpen(false)}
          />
        )}
        <aside className="seller-rail">
          <div className="seller-brand">
            <Brand />
          </div>

          <div className="seller-profile">
            <div className="seller-avatar">
              {profile.avatarUrl ? (
                <img src={profile.avatarUrl} alt={user?.displayName || "Seller"} />
              ) : (
                (user?.displayName || "S").slice(0, 1).toUpperCase()
              )}
            </div>
            <div className="seller-profile-copy">
              <strong>{user?.displayName || "Seller"}</strong>
              <small>{shop?.name || "My Store"}</small>
            </div>
          </div>

          {navGroups.map((group) => (
            <div className="seller-nav-group" key={group}>
              <div className="seller-nav-caption">{group}</div>
              <nav className="seller-nav" aria-label={group}>
                {nav
                  .filter((item) => item.group === group)
                  .map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={tab === item.id ? "seller-nav-link active" : "seller-nav-link"}
                      onClick={() => navigateSellerTab(item.id)}
                    >
                      <item.icon size={15} />
                      <span>{item.label}</span>
                      {item.id === "orders" && pending.length > 0 && <b>{pending.length}</b>}
                      {item.id === "notifications" && notifications.length > 0 && (
                        <b>{notifications.length}</b>
                      )}
                    </button>
                  ))}
              </nav>
            </div>
          ))}

          <div className="seller-rail-bottom">
            <div className="seller-help-card">
              <strong>Merchant support</strong>
              <span>Store, custom domain, or payout setup questions?</span>
              <button type="button" onClick={() => navigateSellerTab("tickets")}>
                Open support ticket
              </button>
            </div>
            <button type="button" className="seller-nav-link" onClick={logout}>
              <LogOut size={15} />
              <span>Sign out</span>
            </button>
          </div>
        </aside>
      </>

      <section className="seller-workarea">
        <header className="seller-topbar">
          <div className="seller-topbar-title">
            <button
              type="button"
              className="seller-mobile-menu-btn"
              aria-label="Toggle navigation"
              onClick={() => setMobileMenuOpen((v) => !v)}
            >
              {mobileMenuOpen ? <X size={19} /> : <Menu size={19} />}
            </button>
            <div className="seller-topbar-breadcrumb">
              <span className="seller-topbar-shop">{shop?.name || "Seller Workspace"}</span>
              <span className="seller-topbar-sep" aria-hidden="true">
                /
              </span>
              <h1>{title}</h1>
            </div>
          </div>

          <div className="seller-top-actions">
            {storeUrl && (
              <a
                className="seller-secondary-btn seller-topbar-visit-btn"
                href={storeUrl}
                target="_blank"
                rel="noreferrer"
              >
                Visit store <ArrowUpRight size={14} />
              </a>
            )}
            <PWAInstallButton variant="seller-topbar" />
            <button
              type="button"
              className="seller-icon-btn"
              title="Notifications"
              aria-label="Notifications"
              onClick={() => navigateSellerTab("notifications")}
            >
              <Bell size={16} />
              {notifications.length > 0 && (
                <span className="seller-icon-badge">{notifications.length}</span>
              )}
            </button>
            <button
              type="button"
              className="seller-icon-btn"
              title="Refresh dashboard"
              aria-label="Refresh dashboard"
              onClick={() => {
                load().catch((e) => setError(e.message));
              }}
            >
              <RefreshCw size={16} />
            </button>
            <button
              type="button"
              className="seller-top-user seller-account-trigger"
              onClick={() => navigateSellerTab("account")}
              aria-label="Open seller account overview"
            >
              <span>{(user?.displayName || "S").slice(0, 1).toUpperCase()}</span>
              <strong>{user?.displayName || "Seller"}</strong>
            </button>
          </div>
        </header>

        <div className="seller-content">
          {error && <div className="auth-message error seller-alert">{error}</div>}
          {notice && <div className="auth-message success seller-alert">{notice}</div>}

          {loading ? (
            <div className="sd-skeleton-wrap" aria-busy="true" aria-label="Loading your workspace">
              <div className="sd-skeleton-hero" />
              <div className="sd-skeleton-kpis">
                <div className="sd-skeleton-cell" />
                <div className="sd-skeleton-cell" />
                <div className="sd-skeleton-cell" />
                <div className="sd-skeleton-cell" />
              </div>
              <div className="sd-skeleton-grid">
                <div className="sd-skeleton-panel" />
                <div className="sd-skeleton-panel" />
              </div>
            </div>
          ) : routeOrderNumber ? (
            routeMessage ? (
              <SellerOrderMessages
                order={selectedDetail?.type === "order" ? selectedDetail.data : null}
                orderNumber={routeOrderNumber}
                shop={shop}
                messages={orderChatMessages}
                attachments={orderChatAttachments}
                onUpload={uploadMerchantAttachment}
                onDownload={downloadMerchantAttachment}
                draft={orderChatDraft}
                sending={orderChatSending}
                error={orderChatError}
                onBack={closeOrderMessages}
                onDraftChange={setOrderChatDraft}
                onSubmit={sendMerchantMessage}
              />
            ) : (
              <SellerOrderPage
                order={selectedDetail?.type === "order" ? selectedDetail.data : null}
                orderNumber={routeOrderNumber}
                shop={shop}
                payoutForm={payoutForm}
                paymentPromptPhone={paymentPromptPhone}
                paymentPrompting={paymentPrompting}
                paymentPromptMessage={paymentPromptMessage}
                orderChatMessages={orderChatMessages}
                onBack={closeOrder}
                onOpenMessages={openOrderMessages}
                onPhoneChange={setPaymentPromptPhone}
                paymentPromptMethod={paymentPromptMethod}
                onPaymentMethodChange={setPaymentPromptMethod}
                onPrompt={() =>
                  selectedDetail?.type === "order" && promptOrderPayment(selectedDetail.data)
                }
                onStatusChange={(v) =>
                  selectedDetail?.type === "order" && updateOrder(selectedDetail.data.id, v)
                }
                onDeliveryStatusChange={(v) =>
                  selectedDetail?.type === "order" &&
                  updateDeliveryStatus(selectedDetail.data.id, v)
                }
              />
            )
          ) : (
            <>
              {tab === "overview" && (
                <>
                  {/* Compact Storefront Command Header */}
                  <section className="sd-overview-hero">
                    <div className="sd-overview-identity">
                      <h2>Welcome back, {user?.displayName || "Seller"}</h2>
                      <p>
                        {shop?.name || "Your store"} · Manage listings, M-PESA orders, payouts, and
                        domains from one place.
                      </p>
                      <div className="sd-overview-meta">
                        <a href={storeUrl || dashboardUrl()} target="_blank" rel="noreferrer">
                          {storeUrl ? storeUrl.replace(/^https:\/\//, "") : "Set up your store"}
                        </a>
                        <span aria-hidden="true">·</span>
                        <span>
                          Plan: <strong>{subscriptionData?.subscription?.name || "No active plan"}</strong>{" "}
                          ({subscriptionSummaryText})
                        </span>
                        <span aria-hidden="true">·</span>
                        <button type="button" onClick={() => navigateSellerTab("subscriptions")}>
                          {subscriptionData?.subscription ? "Manage plan" : "Choose plan"}
                        </button>
                      </div>
                    </div>
                    <div className="sd-overview-actions">
                      <button type="button" className="seller-secondary-btn" onClick={copyStore}>
                        <Store size={15} /> Copy store link
                      </button>
                      {storeUrl && (
                        <a
                          className="seller-secondary-btn"
                          href={storeUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Visit store <ArrowUpRight size={14} />
                        </a>
                      )}
                      <button
                        type="button"
                        className="seller-primary-btn"
                        onClick={() => openProductEditor()}
                      >
                        <Plus size={15} /> New product
                      </button>
                    </div>
                  </section>

                  {/* Unified Architectural 4-Column KPI Strip */}
                  <section className="sd-kpi-strip" aria-label="Store metrics summary">
                    <button
                      type="button"
                      className="sd-kpi-cell"
                      onClick={() => navigateSellerTab("transactions")}
                    >
                      <div className="sd-kpi-head">
                        <span>Total order value</span>
                        <WalletCards size={16} aria-hidden="true" />
                      </div>
                      <strong className="sd-num">{money(orderValue)}</strong>
                      <small>Value of orders recorded</small>
                    </button>

                    <button
                      type="button"
                      className="sd-kpi-cell"
                      onClick={() => navigateSellerTab("orders")}
                    >
                      <div className="sd-kpi-head">
                        <span>Orders</span>
                        <ShoppingBag size={16} aria-hidden="true" />
                      </div>
                      <strong className="sd-num">{orders.length.toLocaleString("en-KE")}</strong>
                      <small>{pending.length} awaiting fulfilment</small>
                    </button>

                    <button
                      type="button"
                      className="sd-kpi-cell"
                      onClick={() => navigateSellerTab("products")}
                    >
                      <div className="sd-kpi-head">
                        <span>Catalogue</span>
                        <Package size={16} aria-hidden="true" />
                      </div>
                      <strong className="sd-num">{totalProductsCount.toLocaleString("en-KE")}</strong>
                      <small>{activeProductsCount.toLocaleString("en-KE")} published listings</small>
                    </button>

                    <button
                      type="button"
                      className="sd-kpi-cell"
                      onClick={() => {
                        setProductStockFilter("low_stock");
                        navigateSellerTab("products");
                      }}
                    >
                      <div className="sd-kpi-head">
                        <span>Low stock</span>
                        <CircleAlert size={16} aria-hidden="true" />
                      </div>
                      <strong className="sd-num">{lowStockCount.toLocaleString("en-KE")}</strong>
                      <small>
                        {outOfStockCount > 0
                          ? `${outOfStockCount} out of stock · Click to review`
                          : "Products with 5 or fewer left"}
                      </small>
                    </button>
                  </section>

                  <section className="sd-analytics-strip" aria-label="Order performance metrics">
                    <div className="sd-analytics-item">
                      <span>Payment success</span>
                      <strong className="sd-num">{paymentSuccessRate}%</strong>
                      <small>
                        {paidOrders.length} of {orders.length} paid via M-PESA &amp; card
                      </small>
                    </div>
                    <div className="sd-analytics-item">
                      <span>Average order value</span>
                      <strong className="sd-num">{money(avgOrderValue)}</strong>
                      <small>Across {orders.length} recorded orders</small>
                    </div>
                    <div className="sd-analytics-item">
                      <span>Fulfilment completion</span>
                      <strong className="sd-num">{fulfilmentRate}%</strong>
                      <small>
                        {fulfilledOrders.length} completed · {pending.length} awaiting dispatch
                      </small>
                    </div>
                  </section>

                  {/* Asymmetric Operations Grid */}
                  <div className="seller-dashboard-grid">
                    <div className="seller-dashboard-col">
                      <section className="seller-panel seller-trend-panel">
                        <div className="seller-panel-head">
                          <div>
                            <h2>Order activity</h2>
                            <p>
                              {activeBarSummary
                                ? `${activeBarSummary.label} · ${money(activeBarSummary.value)} (${activeBarSummary.count} ${
                                    activeBarSummary.count === 1 ? "order" : "orders"
                                  })`
                                : "Order value recorded over time"}
                            </p>
                          </div>
                          <div className="sd-segmented" role="group" aria-label="Chart timeframe">
                            {[
                              { id: "7", label: "7D" },
                              { id: "14", label: "14D" },
                              { id: "30", label: "30D" },
                            ].map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                className={period === opt.id ? "is-active" : ""}
                                onClick={() => {
                                  setPeriod(opt.id);
                                  setHoveredChartDay(null);
                                }}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div
                          className="seller-chart"
                          onMouseLeave={() => setHoveredChartDay(null)}
                        >
                          {days.map((d, i) => (
                            <div
                              className="seller-chart-col"
                              key={d.label + "-" + i}
                              onMouseEnter={() => setHoveredChartDay(i)}
                            >
                              <div className="seller-chart-bar-wrap">
                                <div
                                  className={
                                    "seller-chart-bar" +
                                    (d.value > 0 ? " is-populated" : "") +
                                    (hoveredChartDay === i ? " is-hovered" : "")
                                  }
                                  style={{
                                    height: Math.max(4, (d.value / maxValue) * 100) + "%",
                                  }}
                                  title={`${d.label}: ${money(d.value)} · ${d.count} orders`}
                                />
                              </div>
                              {(Number(period) <= 14 || i % 4 === 0 || i === days.length - 1) && (
                                <small>{d.label}</small>
                              )}
                            </div>
                          ))}
                        </div>

                        <div className="seller-chart-foot">
                          <strong className="sd-num">{money(periodValueTotal)}</strong>
                          <span>
                            {periodOrderTotal} {periodOrderTotal === 1 ? "order" : "orders"} in last{" "}
                            {period} days
                          </span>
                        </div>
                      </section>

                      <section className="seller-panel seller-recent-panel">
                        <div className="seller-panel-head">
                          <div>
                            <h2>Recent orders</h2>
                            <p>Latest customer activity</p>
                          </div>
                          <button
                            type="button"
                            className="seller-text-action"
                            onClick={() => navigateSellerTab("orders")}
                          >
                            View all <ArrowRight size={14} />
                          </button>
                        </div>
                        <div className="seller-mini-table">
                          <div className="seller-mini-head">
                            <span>Order</span>
                            <span>Customer</span>
                            <span className="sd-num">Amount</span>
                            <span>Status</span>
                          </div>
                          {orders.slice(0, 6).map((o) => (
                            <button
                              type="button"
                              className="seller-mini-row"
                              key={o.id}
                              onClick={() => openOrder(o)}
                            >
                              <strong className="sd-mono">{o.order_number}</strong>
                              <span>{o.customer_name || "Customer"}</span>
                              <span className="sd-num">{money(o.total)}</span>
                              <em className={"seller-status " + String(o.status).toLowerCase()}>
                                {o.status}
                              </em>
                            </button>
                          ))}
                          {orders.length === 0 && (
                            <div className="sd-empty-inline">
                              <p className="seller-empty">
                                No orders yet. Share your shop link to start receiving M-PESA orders.
                              </p>
                              <button
                                type="button"
                                className="seller-secondary-btn"
                                onClick={copyStore}
                              >
                                Copy store link
                              </button>
                            </div>
                          )}
                        </div>
                      </section>

                      <section className="seller-panel seller-category-panel">
                        <div className="seller-panel-head">
                          <div>
                            <h2>Catalogue breakdown</h2>
                            <p>Listings by category</p>
                          </div>
                        </div>
                        {categories.length ? (
                          categories.map((c) => (
                            <div className="seller-category-row" key={c.name}>
                              <span>{c.name}</span>
                              <b className="sd-num">{c.count.toLocaleString("en-KE")}</b>
                              <div>
                                <i
                                  style={{
                                    width:
                                      (c.count / Math.max(1, totalProductsCount)) * 100 + "%",
                                  }}
                                />
                              </div>
                            </div>
                          ))
                        ) : (
                          <p className="seller-empty">Your product categories will appear here.</p>
                        )}
                      </section>
                    </div>

                    <div className="seller-dashboard-col">
                      <section className="seller-panel seller-quick-panel">
                        <div className="seller-panel-head">
                          <div>
                            <h2>Quick actions</h2>
                            <p>Frequent merchant operations</p>
                          </div>
                        </div>
                        <div className="sd-quick-grid">
                          <button
                            type="button"
                            className="sd-quick-tile is-primary"
                            onClick={() => openProductEditor()}
                          >
                            <Plus size={16} />
                            <span>Add product</span>
                          </button>
                          <button
                            type="button"
                            className="sd-quick-tile"
                            onClick={() => navigateSellerTab("orders")}
                          >
                            <ShoppingBag size={16} />
                            <span>Orders</span>
                          </button>
                          <button
                            type="button"
                            className="sd-quick-tile"
                            onClick={() => navigateSellerTab("payouts")}
                          >
                            <Wallet size={16} />
                            <span>Payouts</span>
                          </button>
                          <button
                            type="button"
                            className="sd-quick-tile"
                            onClick={() => navigateSellerTab("domains")}
                          >
                            <Globe size={16} />
                            <span>Custom domain</span>
                          </button>
                        </div>
                      </section>

                      <section className="seller-panel seller-products-panel">
                        <div className="seller-panel-head">
                          <div>
                            <h2>
                              {topSellingProducts.length ? "Top-selling products" : "Top products"}
                            </h2>
                            <p>
                              {topSellingProducts.length
                                ? "Ranked by order revenue & units sold"
                                : "Your active storefront catalogue"}
                            </p>
                          </div>
                          <button
                            type="button"
                            className="seller-text-action"
                            onClick={() => navigateSellerTab("products")}
                          >
                            View all <ArrowRight size={14} />
                          </button>
                        </div>
                        {topSellingProducts.length > 0
                          ? topSellingProducts.map((tp, idx) => {
                              const match = products.find(
                                (p) => String(p.name || "").toLowerCase() === tp.name.toLowerCase()
                              );
                              return (
                                <button
                                  type="button"
                                  className="seller-product-line sd-product-line-btn"
                                  key={tp.name + "-" + idx}
                                  onClick={() =>
                                    match
                                      ? openSellerDetail("product", match)
                                      : navigateSellerTab("products")
                                  }
                                >
                                  <span className="seller-product-thumb">
                                    {match && ((match.images || [])[0] || match.imageUrl) ? (
                                      <img
                                        src={(match.images || [])[0] || match.imageUrl}
                                        alt=""
                                        loading="lazy"
                                      />
                                    ) : (
                                      <Package size={16} />
                                    )}
                                  </span>
                                  <div>
                                    <strong>{tp.name}</strong>
                                    <small className="sd-num">
                                      {tp.units} {tp.units === 1 ? "unit" : "units"} sold
                                      {match?.stockQuantity !== null &&
                                      match?.stockQuantity !== undefined
                                        ? ` · ${match.stockQuantity} left`
                                        : ""}
                                    </small>
                                  </div>
                                  <b className="sd-num">{money(tp.revenue)}</b>
                                </button>
                              );
                            })
                          : products.slice(0, 5).map((p) => (
                              <button
                                type="button"
                                className="seller-product-line sd-product-line-btn"
                                key={p.id}
                                onClick={() => openSellerDetail("product", p)}
                              >
                                <span className="seller-product-thumb">
                                  {(p.images || [])[0] || p.imageUrl ? (
                                    <img
                                      src={(p.images || [])[0] || p.imageUrl}
                                      alt=""
                                      loading="lazy"
                                    />
                                  ) : (
                                    <Package size={16} />
                                  )}
                                </span>
                                <div>
                                  <strong>{p.name}</strong>
                                  <small>
                                    {p.category || "Uncategorised"} ·{" "}
                                    {p.active ? "Published" : "Hidden"}
                                  </small>
                                </div>
                                <b className="sd-num">{money(p.price)}</b>
                              </button>
                            ))}
                        {products.length === 0 && topSellingProducts.length === 0 && (
                          <div className="sd-empty-inline">
                            <p className="seller-empty">
                              Add your first product to start building your catalogue.
                            </p>
                            <button
                              type="button"
                              className="seller-primary-btn"
                              onClick={() => openProductEditor()}
                            >
                              <Plus size={15} /> Add product
                            </button>
                          </div>
                        )}
                      </section>

                      <section className="seller-panel seller-notification-panel">
                        <div className="seller-panel-head">
                          <div>
                            <h2>Store activity &amp; alerts</h2>
                            <p>Orders and inventory reminders</p>
                          </div>
                          <button
                            type="button"
                            className="seller-text-action"
                            onClick={() => navigateSellerTab("notifications")}
                          >
                            View all <ArrowRight size={14} />
                          </button>
                        </div>
                        {notifications.map((n, i) => (
                          <button
                            type="button"
                            className="seller-notice-row seller-notice-button"
                            key={n.title + i}
                            onClick={() => {
                              if (n.kind === "order") {
                                setTab("orders");
                                openOrder(n.data);
                              } else {
                                setTab("products");
                                openSellerDetail("product", n.data);
                              }
                            }}
                          >
                            <span className={n.kind === "stock" ? "stock" : "order"}>
                              {n.kind === "stock" ? (
                                <CircleAlert size={15} />
                              ) : (
                                <ShoppingBag size={15} />
                              )}
                            </span>
                            <span className="seller-notice-copy">
                              <strong>{n.title}</strong>
                              <small>{n.detail}</small>
                            </span>
                            <time>
                              {n.time ? new Date(n.time).toLocaleDateString("en-KE") : "Now"}
                            </time>
                            <ArrowRight className="seller-notice-arrow" size={14} />
                          </button>
                        ))}
                        {notifications.length === 0 && (
                          <p className="seller-empty">No recent alerts.</p>
                        )}
                      </section>
                    </div>
                  </div>
                </>
              )}

              {tab === "products" && (
                <>
                  <div className="seller-page-heading">
                    <div>
                      <h2>Product catalogue</h2>
                      <p>
                        Create, edit, publish and manage your listings ·{" "}
                        {productLimit > 0
                          ? totalProductsCount.toLocaleString("en-KE") +
                            " / " +
                            productLimit.toLocaleString("en-KE") +
                            " products used"
                          : "Product limit: unlimited"}
                      </p>
                    </div>
                    <div className="seller-product-heading-actions">
                      <button
                        type="button"
                        className="seller-secondary-btn"
                        onClick={exportInventoryCsv}
                      >
                        <Download size={15} /> Export CSV
                      </button>
                      <button
                        type="button"
                        className={showBulkImporter ? "seller-primary-btn" : "seller-secondary-btn"}
                        onClick={() => setShowBulkImporter((v) => !v)}
                      >
                        <FileSpreadsheet size={15} />{" "}
                        {showBulkImporter ? "Close CSV importer" : "Import / update CSV"}
                      </button>
                      <button
                        type="button"
                        className="seller-secondary-btn"
                        disabled={testCatalogBusy}
                        onClick={async () => {
                          if (testCatalogBusy) return;
                          setTestCatalogBusy(true);
                          setError("");
                          setNotice("");
                          try {
                            const r = await fetch("/api/merchant?action=products-test-seed", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              credentials: "same-origin",
                              body: JSON.stringify({}),
                            });
                            const d = await readApiResponse(r);
                            if (!r.ok) throw Error(d.error || "Could not generate test products");
                            await fetchMerchantProductsPage(0, productSearch, false);
                            setNotice(
                              d.message +
                                " Test listings are clearly labelled and do not create orders or sales."
                            );
                          } catch (e: any) {
                            setError(e.message);
                          } finally {
                            setTestCatalogBusy(false);
                          }
                        }}
                      >
                        {testCatalogBusy ? "Generating…" : "Generate 50 test products"}
                      </button>
                      {productLimitReached ? (
                        <button
                          type="button"
                          className="seller-primary-btn"
                          onClick={() => navigateSellerTab("subscriptions")}
                        >
                          Upgrade plan <ArrowUpRight size={15} />
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="seller-primary-btn"
                          onClick={() => openProductEditor()}
                        >
                          <Plus size={15} /> Add product
                        </button>
                      )}
                    </div>
                  </div>

                  {showBulkImporter && !editing && !selectedDetail && (
                    <Deferred>
                      <BulkCatalogueImporter
                        mode="seller"
                        existingProducts={products}
                        onUploadImage={uploadBulkProductImage}
                        onExportCsv={exportInventoryCsv}
                        onImported={async () => {
                          await fetchMerchantProductsPage(0, productSearch, false);
                        }}
                        onClose={() => setShowBulkImporter(false)}
                      />
                    </Deferred>
                  )}

                  {editing && (
                    <form className="seller-editor seller-editor-route" onSubmit={saveProduct}>
                      <div className="seller-editor-route-top">
                        <button
                          type="button"
                          className="seller-secondary-btn"
                          onClick={closeProductEditor}
                        >
                          <ArrowLeft size={15} /> Back to products
                        </button>
                        <span>Product editor</span>
                      </div>
                      {loadingProductDetail && (
                        <p className="seller-muted">Loading full product details…</p>
                      )}
                      <div className="seller-editor-grid">
                        <label>
                          Product name
                          <input
                            required
                            maxLength={120}
                            value={editing.name}
                            onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                          />
                        </label>
                        <label>
                          Product type
                          <select
                            value={editing.type}
                            onChange={(e) => setEditing({ ...editing, type: e.target.value })}
                          >
                            <option value="physical">Shop product</option>
                            <option value="data_bundle">Data bundle</option>
                            <option value="digital">Digital product</option>
                          </select>
                        </label>
                        <label>
                          Store category
                          <select
                            value={editing.metadata?.category || ""}
                            onChange={(e) =>
                              setEditing({
                                ...editing,
                                metadata: { ...(editing.metadata || {}), category: e.target.value },
                              })
                            }
                          >
                            <option value="">Select a category</option>
                            {sellerCategoryOptions.map((category) => (
                              <option key={category} value={category}>
                                {category}
                              </option>
                            ))}
                          </select>
                          <small>
                            Choose the exact category buyers will use to find this listing.
                          </small>
                        </label>
                        <label className="seller-featured-toggle">
                          <input
                            type="checkbox"
                            checked={!!editing.metadata?.spotlight}
                            onChange={(e) =>
                              setEditing({
                                ...editing,
                                metadata: {
                                  ...(editing.metadata || {}),
                                  spotlight: e.target.checked,
                                },
                              })
                            }
                          />{" "}
                          Feature in storefront hero{" "}
                          <small>
                            Choose up to five products. Featured items scroll automatically on your
                            shop.
                          </small>
                        </label>
                        <label>
                          Price (KES)
                          <input
                            required
                            type="number"
                            min="0"
                            step="0.01"
                            value={editing.price}
                            onChange={(e) => setEditing({ ...editing, price: e.target.value })}
                          />
                        </label>
                        <label>
                          Stock quantity
                          <input
                            type="number"
                            min="0"
                            step="1"
                            placeholder="Leave blank if not tracked"
                            value={editing.stock ?? ""}
                            onChange={(e) => setEditing({ ...editing, stock: e.target.value })}
                          />
                        </label>
                        <label className="wide">
                          Description
                          <textarea
                            maxLength={3000}
                            rows={3}
                            value={editing.description}
                            onChange={(e) =>
                              setEditing({ ...editing, description: e.target.value })
                            }
                          />
                        </label>
                        <label>
                          SKU
                          <input
                            maxLength={80}
                            value={editing.sku || ""}
                            onChange={(e) => setEditing({ ...editing, sku: e.target.value })}
                          />
                        </label>
                        <label>
                          Unit of measure
                          <input
                            maxLength={40}
                            placeholder="e.g. piece, kg, pack"
                            value={editing.metadata?.unitOfMeasure || ""}
                            onChange={(e) =>
                              setEditing({
                                ...editing,
                                metadata: {
                                  ...(editing.metadata || {}),
                                  unitOfMeasure: e.target.value,
                                },
                              })
                            }
                          />
                        </label>
                        <label>
                          Purchase cost (KES)
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={editing.metadata?.purchaseCost ?? ""}
                            onChange={(e) =>
                              setEditing({
                                ...editing,
                                metadata: {
                                  ...(editing.metadata || {}),
                                  purchaseCost: e.target.value,
                                },
                              })
                            }
                          />
                        </label>
                        <label>
                          Tax rate (%)
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.01"
                            value={editing.metadata?.taxRate ?? ""}
                            onChange={(e) =>
                              setEditing({
                                ...editing,
                                metadata: { ...(editing.metadata || {}), taxRate: e.target.value },
                              })
                            }
                          />
                        </label>
                        <label>
                          Reorder level
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={editing.metadata?.reorderLevel ?? ""}
                            onChange={(e) =>
                              setEditing({
                                ...editing,
                                metadata: {
                                  ...(editing.metadata || {}),
                                  reorderLevel: e.target.value,
                                },
                              })
                            }
                          />
                        </label>
                        <label>
                          Preferred vendor
                          <input
                            maxLength={120}
                            value={editing.metadata?.preferredVendor || ""}
                            onChange={(e) =>
                              setEditing({
                                ...editing,
                                metadata: {
                                  ...(editing.metadata || {}),
                                  preferredVendor: e.target.value,
                                },
                              })
                            }
                          />
                        </label>
                        <label>
                          Sales account
                          <input
                            maxLength={80}
                            value={editing.metadata?.salesAccount || ""}
                            onChange={(e) =>
                              setEditing({
                                ...editing,
                                metadata: {
                                  ...(editing.metadata || {}),
                                  salesAccount: e.target.value,
                                },
                              })
                            }
                          />
                        </label>
                        <label>
                          Purchase account
                          <input
                            maxLength={80}
                            value={editing.metadata?.purchaseAccount || ""}
                            onChange={(e) =>
                              setEditing({
                                ...editing,
                                metadata: {
                                  ...(editing.metadata || {}),
                                  purchaseAccount: e.target.value,
                                },
                              })
                            }
                          />
                        </label>
                        <label>
                          Inventory account
                          <input
                            maxLength={80}
                            value={editing.metadata?.inventoryAccount || ""}
                            onChange={(e) =>
                              setEditing({
                                ...editing,
                                metadata: {
                                  ...(editing.metadata || {}),
                                  inventoryAccount: e.target.value,
                                },
                              })
                            }
                          />
                        </label>
                        <label className="wide">
                          Tags
                          <input
                            maxLength={250}
                            value={editing.metadata?.tags || ""}
                            onChange={(e) =>
                              setEditing({
                                ...editing,
                                metadata: { ...(editing.metadata || {}), tags: e.target.value },
                              })
                            }
                          />
                        </label>
                        <div className="wide seller-variants-box">
                          <div className="seller-variants-head">
                            <div>
                              <strong>Product variants &amp; options</strong>
                              <small>
                                Optional groups such as Size, Colour, or Storage with per-option
                                price or stock overrides.
                              </small>
                            </div>
                            <button
                              type="button"
                              className="seller-secondary-btn"
                              onClick={() => {
                                const cur = Array.isArray(editing.metadata?.variants)
                                  ? editing.metadata.variants
                                  : [];
                                if (cur.length >= 6) return;
                                setEditing({
                                  ...editing,
                                  metadata: {
                                    ...(editing.metadata || {}),
                                    variants: [
                                      ...cur,
                                      { name: "", options: [{ label: "", price: "", stock: "", sku: "" }] },
                                    ],
                                  },
                                });
                              }}
                            >
                              <Plus size={14} /> Add option group
                            </button>
                          </div>
                          {Array.isArray(editing.metadata?.variants) &&
                            editing.metadata.variants.length > 0 && (
                              <div className="seller-variant-groups">
                                {editing.metadata.variants.map((group: any, gi: number) => (
                                  <div className="seller-variant-group" key={gi}>
                                    <div className="seller-variant-group-head">
                                      <input
                                        maxLength={50}
                                        placeholder="Group name (e.g. Size, Colour, Storage)"
                                        value={group.name || ""}
                                        onChange={(e) => {
                                          const next = [...(editing.metadata?.variants || [])];
                                          next[gi] = { ...next[gi], name: e.target.value };
                                          setEditing({
                                            ...editing,
                                            metadata: {
                                              ...(editing.metadata || {}),
                                              variants: next,
                                            },
                                          });
                                        }}
                                      />
                                      <button
                                        type="button"
                                        className="seller-variant-remove-btn"
                                        aria-label="Remove option group"
                                        onClick={() => {
                                          const next = (editing.metadata?.variants || []).filter(
                                            (_: any, idx: number) => idx !== gi
                                          );
                                          setEditing({
                                            ...editing,
                                            metadata: {
                                              ...(editing.metadata || {}),
                                              variants: next,
                                            },
                                          });
                                        }}
                                      >
                                        <Trash2 size={14} /> Remove group
                                      </button>
                                    </div>
                                    <div className="seller-variant-options">
                                      {(group.options || []).map((opt: any, oi: number) => (
                                        <div className="seller-variant-option-row" key={oi}>
                                          <input
                                            maxLength={60}
                                            placeholder="Option label (e.g. 128 GB, Black)"
                                            value={opt.label ?? ""}
                                            onChange={(e) => {
                                              const next = [...(editing.metadata?.variants || [])];
                                              const opts = [...(next[gi].options || [])];
                                              opts[oi] = { ...opts[oi], label: e.target.value };
                                              next[gi] = { ...next[gi], options: opts };
                                              setEditing({
                                                ...editing,
                                                metadata: {
                                                  ...(editing.metadata || {}),
                                                  variants: next,
                                                },
                                              });
                                            }}
                                          />
                                          <input
                                            type="number"
                                            min="0"
                                            step="0.01"
                                            placeholder="Price KES (optional)"
                                            value={opt.price ?? ""}
                                            onChange={(e) => {
                                              const next = [...(editing.metadata?.variants || [])];
                                              const opts = [...(next[gi].options || [])];
                                              opts[oi] = { ...opts[oi], price: e.target.value };
                                              next[gi] = { ...next[gi], options: opts };
                                              setEditing({
                                                ...editing,
                                                metadata: {
                                                  ...(editing.metadata || {}),
                                                  variants: next,
                                                },
                                              });
                                            }}
                                          />
                                          <input
                                            type="number"
                                            min="0"
                                            step="1"
                                            placeholder="Stock (optional)"
                                            value={opt.stock ?? ""}
                                            onChange={(e) => {
                                              const next = [...(editing.metadata?.variants || [])];
                                              const opts = [...(next[gi].options || [])];
                                              opts[oi] = { ...opts[oi], stock: e.target.value };
                                              next[gi] = { ...next[gi], options: opts };
                                              setEditing({
                                                ...editing,
                                                metadata: {
                                                  ...(editing.metadata || {}),
                                                  variants: next,
                                                },
                                              });
                                            }}
                                          />
                                          <input
                                            maxLength={60}
                                            placeholder="SKU (optional)"
                                            value={opt.sku ?? ""}
                                            onChange={(e) => {
                                              const next = [...(editing.metadata?.variants || [])];
                                              const opts = [...(next[gi].options || [])];
                                              opts[oi] = { ...opts[oi], sku: e.target.value };
                                              next[gi] = { ...next[gi], options: opts };
                                              setEditing({
                                                ...editing,
                                                metadata: {
                                                  ...(editing.metadata || {}),
                                                  variants: next,
                                                },
                                              });
                                            }}
                                          />
                                          <button
                                            type="button"
                                            className="seller-variant-remove-opt"
                                            aria-label="Remove option"
                                            onClick={() => {
                                              const next = [...(editing.metadata?.variants || [])];
                                              next[gi] = {
                                                ...next[gi],
                                                options: (next[gi].options || []).filter(
                                                  (_: any, idx: number) => idx !== oi
                                                ),
                                              };
                                              setEditing({
                                                ...editing,
                                                metadata: {
                                                  ...(editing.metadata || {}),
                                                  variants: next,
                                                },
                                              });
                                            }}
                                          >
                                            <X size={14} />
                                          </button>
                                        </div>
                                      ))}
                                      <button
                                        type="button"
                                        className="seller-variant-add-opt"
                                        onClick={() => {
                                          const next = [...(editing.metadata?.variants || [])];
                                          const opts = [...(next[gi].options || [])];
                                          if (opts.length >= 24) return;
                                          opts.push({ label: "", price: "", stock: "", sku: "" });
                                          next[gi] = { ...next[gi], options: opts };
                                          setEditing({
                                            ...editing,
                                            metadata: {
                                              ...(editing.metadata || {}),
                                              variants: next,
                                            },
                                          });
                                        }}
                                      >
                                        <Plus size={13} /> Add option
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                        </div>
                        <label className="wide">
                          Product images
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            multiple
                            onChange={async (e) => {
                              const files = Array.from(e.target.files || []);
                              if (files.length > 5) {
                                setError("Maximum five images.");
                                return;
                              }
                              if (files.some((f) => f.size > 5242880)) {
                                setError("Each image must be 5 MB or smaller.");
                                return;
                              }
                              setError("");
                              try {
                                const uploaded = await Promise.all(
                                  files.map((file) => uploadSellerMedia(file, "products", 1200))
                                );
                                setEditing((v: any) => ({ ...v, images: uploaded }));
                              } catch (err: any) {
                                setError(err.message);
                              }
                            }}
                          />
                          <small>
                            PNG, JPEG or WebP · automatically compressed and uploaded · up to 5
                            images
                          </small>
                          <div className="seller-image-preview">
                            {(editing.images || []).map((src: string, i: number) => (
                              <img key={i} src={src} alt={"Product " + (i + 1)} />
                            ))}
                          </div>
                        </label>
                      </div>
                      <div className="seller-editor-actions">
                        <button
                          className="seller-primary-btn"
                          disabled={saving || loadingProductDetail}
                        >
                          {saving
                            ? "Saving…"
                            : loadingProductDetail
                            ? "Loading details…"
                            : "Save product"}
                        </button>
                        <button
                          type="button"
                          className="seller-secondary-btn"
                          onClick={closeProductEditor}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="seller-table-panel">
                    <div className="seller-table-toolbar">
                      <strong>
                        {products.length} of{" "}
                        {(productsTotal || totalProductsCount).toLocaleString("en-KE")} matching
                      </strong>
                      <span>
                        {activeProductsCount.toLocaleString("en-KE")} published ·{" "}
                        {hiddenProductsCount.toLocaleString("en-KE")} hidden ·{" "}
                        {lowStockCount.toLocaleString("en-KE")} low stock
                      </span>
                    </div>

                    <div className="sd-products-controls">
                      <div
                        className="sd-segmented sd-filter-tabs"
                        role="tablist"
                        aria-label="Filter products by inventory status"
                      >
                        {(
                          [
                            { id: "all", label: "All", count: totalProductsCount },
                            { id: "published", label: "Published", count: activeProductsCount },
                            { id: "hidden", label: "Hidden", count: hiddenProductsCount },
                            { id: "low_stock", label: "Low stock", count: lowStockCount },
                            { id: "out_of_stock", label: "Out of stock", count: outOfStockCount },
                          ] as const
                        ).map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            role="tab"
                            aria-selected={productStockFilter === f.id}
                            className={productStockFilter === f.id ? "is-active" : ""}
                            onClick={() => setProductStockFilter(f.id)}
                          >
                            {f.label}{" "}
                            <span className="sd-num">({f.count.toLocaleString("en-KE")})</span>
                          </button>
                        ))}
                      </div>
                      <label className="seller-list-search sd-products-search">
                        <Search size={16} />
                        <input
                          value={productSearch}
                          onChange={(e) => setProductSearch(e.target.value)}
                          placeholder="Search products by name, SKU or category"
                        />
                      </label>
                    </div>

                    {selectedProductIds.length > 0 && (
                      <div className="seller-bulk-bar" role="region" aria-label="Bulk product actions">
                        <strong className="sd-num">
                          {selectedProductIds.length}{" "}
                          {selectedProductIds.length === 1 ? "product" : "products"} selected
                        </strong>
                        <div className="seller-bulk-bar-actions">
                          <button
                            type="button"
                            className="seller-secondary-btn"
                            disabled={bulkBusy}
                            onClick={() => runBulkProductAction("publish")}
                          >
                            Publish
                          </button>
                          <button
                            type="button"
                            className="seller-secondary-btn"
                            disabled={bulkBusy}
                            onClick={() => runBulkProductAction("hide")}
                          >
                            Hide
                          </button>
                          <div className="seller-bulk-inline-group">
                            <select
                              aria-label="Assign category to selected"
                              value={bulkCategory}
                              onChange={(e) => setBulkCategory(e.target.value)}
                            >
                              <option value="">Assign category…</option>
                              {sellerCategoryOptions.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="seller-secondary-btn"
                              disabled={bulkBusy || !bulkCategory}
                              onClick={() =>
                                runBulkProductAction("set_category", { category: bulkCategory })
                              }
                            >
                              Apply
                            </button>
                          </div>
                          <div className="seller-bulk-inline-group">
                            <input
                              type="number"
                              min="0"
                              step="1"
                              aria-label="Set stock quantity for selected"
                              placeholder="Set stock"
                              value={bulkStockValue}
                              onChange={(e) => setBulkStockValue(e.target.value)}
                            />
                            <button
                              type="button"
                              className="seller-secondary-btn"
                              disabled={bulkBusy || bulkStockValue === ""}
                              onClick={() =>
                                runBulkProductAction("set_stock", { stock: bulkStockValue })
                              }
                            >
                              Update stock
                            </button>
                          </div>
                          <button
                            type="button"
                            className="seller-secondary-btn danger"
                            disabled={bulkBusy}
                            onClick={() => runBulkProductAction("delete")}
                          >
                            <Trash2 size={14} /> Delete
                          </button>
                          <button
                            type="button"
                            className="seller-text-action"
                            onClick={() => setSelectedProductIds([])}
                          >
                            Clear
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="seller-table-scroll">
                      <table className="seller-table">
                        <thead>
                          <tr>
                            <th className="seller-table-check-col">
                              <input
                                type="checkbox"
                                aria-label="Select all visible products"
                                checked={
                                  products.length > 0 &&
                                  products.every((p) => selectedProductIds.includes(String(p.id)))
                                }
                                onChange={() =>
                                  toggleSelectAllProducts(products.map((p) => String(p.id)))
                                }
                              />
                            </th>
                            <th>Product</th>
                            <th>Category</th>
                            <th className="sd-num">Price</th>
                            <th className="sd-num">Stock</th>
                            <th>Status</th>
                            <th>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {products.map((p) => {
                            const pid = String(p.id);
                            const isChecked = selectedProductIds.includes(pid);
                            const editingPrice =
                              quickEdit?.id === pid && quickEdit.field === "price";
                            const editingStock =
                              quickEdit?.id === pid && quickEdit.field === "stock";
                            const variantGroupsCount = Array.isArray(p.metadata?.variants)
                              ? p.metadata.variants.length
                              : Array.isArray(p.variants)
                              ? p.variants.length
                              : 0;
                            return (
                              <tr
                                key={pid}
                                className={
                                  "seller-clickable-row" + (isChecked ? " is-selected" : "")
                                }
                                role="button"
                                tabIndex={0}
                                onClick={() => openSellerDetail("product", p)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    openSellerDetail("product", p);
                                  }
                                }}
                              >
                                <td
                                  className="seller-table-check-col"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <input
                                    type="checkbox"
                                    aria-label={"Select " + p.name}
                                    checked={isChecked}
                                    onChange={() => toggleProductSelection(pid)}
                                  />
                                </td>
                                <td>
                                  <div className="seller-table-product-cell">
                                    <span className="seller-product-thumb">
                                      {(p.images || [])[0] || p.imageUrl ? (
                                        <img
                                          src={(p.images || [])[0] || p.imageUrl}
                                          alt=""
                                          loading="lazy"
                                        />
                                      ) : (
                                        <Package size={16} />
                                      )}
                                    </span>
                                    <div>
                                      <strong>{p.name}</strong>
                                      <small>
                                        {p.testProduct ? "Test listing" : p.sku || "No SKU"}
                                        {variantGroupsCount > 0
                                          ? ` · ${variantGroupsCount} ${
                                              variantGroupsCount === 1 ? "variant group" : "variant groups"
                                            }`
                                          : ""}
                                      </small>
                                    </div>
                                  </div>
                                </td>
                                <td>{p.category || "—"}</td>
                                <td className="sd-num" onClick={(e) => e.stopPropagation()}>
                                  {editingPrice ? (
                                    <div className="sd-inline-edit-wrap">
                                      <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        autoFocus
                                        aria-label={"Quick edit price for " + p.name}
                                        value={quickEdit.value}
                                        onChange={(e) =>
                                          setQuickEdit({
                                            id: pid,
                                            field: "price",
                                            value: e.target.value,
                                          })
                                        }
                                        onKeyDown={(e) => {
                                          if (e.key === "Enter") {
                                            e.preventDefault();
                                            void saveQuickEdit();
                                          } else if (e.key === "Escape") {
                                            setQuickEdit(null);
                                          }
                                        }}
                                      />
                                      <button
                                        type="button"
                                        aria-label="Save price"
                                        disabled={quickEditBusy}
                                        onClick={() => void saveQuickEdit()}
                                      >
                                        <Check size={13} />
                                      </button>
                                      <button
                                        type="button"
                                        aria-label="Cancel price edit"
                                        onClick={() => setQuickEdit(null)}
                                      >
                                        <X size={13} />
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      className="sd-inline-trigger"
                                      title="Click to quick-edit price"
                                      onClick={() =>
                                        setQuickEdit({
                                          id: pid,
                                          field: "price",
                                          value: String(p.price ?? 0),
                                        })
                                      }
                                    >
                                      <span>{money(p.price)}</span>
                                      <Pencil size={12} />
                                    </button>
                                  )}
                                </td>
                                <td className="sd-num" onClick={(e) => e.stopPropagation()}>
                                  {editingStock ? (
                                    <div className="sd-inline-edit-wrap">
                                      <input
                                        type="number"
                                        min="0"
                                        step="1"
                                        autoFocus
                                        placeholder="Untracked"
                                        aria-label={"Quick edit stock for " + p.name}
                                        value={quickEdit.value}
                                        onChange={(e) =>
                                          setQuickEdit({
                                            id: pid,
                                            field: "stock",
                                            value: e.target.value,
                                          })
                                        }
                                        onKeyDown={(e) => {
                                          if (e.key === "Enter") {
                                            e.preventDefault();
                                            void saveQuickEdit();
                                          } else if (e.key === "Escape") {
                                            setQuickEdit(null);
                                          }
                                        }}
                                      />
                                      <button
                                        type="button"
                                        aria-label="Save stock"
                                        disabled={quickEditBusy}
                                        onClick={() => void saveQuickEdit()}
                                      >
                                        <Check size={13} />
                                      </button>
                                      <button
                                        type="button"
                                        aria-label="Cancel stock edit"
                                        onClick={() => setQuickEdit(null)}
                                      >
                                        <X size={13} />
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      className={
                                        "sd-inline-trigger" +
                                        (p.stockQuantity !== null && Number(p.stockQuantity) === 0
                                          ? " is-danger"
                                          : p.stockQuantity !== null && Number(p.stockQuantity) <= 5
                                          ? " is-warn"
                                          : "")
                                      }
                                      title="Click to quick-edit stock"
                                      onClick={() =>
                                        setQuickEdit({
                                          id: pid,
                                          field: "stock",
                                          value:
                                            p.stockQuantity === null || p.stockQuantity === undefined
                                              ? ""
                                              : String(p.stockQuantity),
                                        })
                                      }
                                    >
                                      <span>
                                        {p.stockQuantity === null ? "Not tracked" : p.stockQuantity}
                                      </span>
                                      <Pencil size={12} />
                                    </button>
                                  )}
                                </td>
                                <td>
                                  <em
                                    className={
                                      "seller-status " + (p.active ? "published" : "hidden")
                                    }
                                  >
                                    {p.active ? "Published" : "Hidden"}
                                  </em>
                                </td>
                                <td>
                                  <div className="seller-table-actions">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openProductEditor(p);
                                      }}
                                    >
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setStatus(p.id, !p.active);
                                      }}
                                    >
                                      {p.active ? "Hide" : "Publish"}
                                    </button>
                                    <button
                                      type="button"
                                      className="danger"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        removeProduct(p.id);
                                      }}
                                    >
                                      Delete
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      {products.length === 0 && (
                        <div className="sd-empty-inline">
                          <p className="seller-empty">
                            {productStockFilter === "all" && !productSearch.trim()
                              ? "No products yet. Add your first listing."
                              : "No products match the current filter or search."}
                          </p>
                          {productStockFilter === "all" && !productSearch.trim() ? (
                            <button
                              type="button"
                              className="seller-primary-btn"
                              onClick={() => openProductEditor()}
                            >
                              <Plus size={15} /> Add first product
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="seller-secondary-btn"
                              onClick={() => {
                                setProductSearch("");
                                setProductStockFilter("all");
                              }}
                            >
                              Reset filters
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    {productsHasMore && (
                      <div className="seller-load-more-wrap">
                        <button
                          type="button"
                          className="seller-secondary-btn"
                          disabled={loadingMoreProducts}
                          onClick={() =>
                            fetchMerchantProductsPage(
                              productsOffset,
                              productSearch,
                              true,
                              productStockFilter
                            ).catch((e) => setError(e.message))
                          }
                        >
                          {loadingMoreProducts
                            ? "Loading more products…"
                            : `Load more products (${products.length} of ${(
                                productsTotal || totalProductsCount
                              ).toLocaleString("en-KE")})`}
                        </button>
                      </div>
                    )}
                  </div>
                </>
              )}

              {tab === "orders" && (
                <>
                  <div className="seller-page-heading">
                    <div>
                      <h2>Orders &amp; sales</h2>
                      <p>Review customer orders and update fulfilment status.</p>
                    </div>
                    <div className="seller-product-heading-actions">
                      <button
                        type="button"
                        className="seller-secondary-btn"
                        onClick={exportOrders}
                      >
                        <Download size={15} /> Export CSV
                      </button>
                      <button
                        type="button"
                        className="seller-secondary-btn"
                        onClick={() => {
                          load().catch((e) => setError(e.message));
                        }}
                      >
                        <RefreshCw size={14} /> Refresh
                      </button>
                    </div>
                  </div>

                  <div className="sd-orders-controls">
                    <div className="sd-segmented sd-filter-tabs" role="tablist" aria-label="Filter orders by status">
                      {[
                        { id: "all", label: "All" },
                        { id: "pending", label: "Pending" },
                        { id: "confirmed", label: "Confirmed" },
                        { id: "processing", label: "Processing" },
                        { id: "fulfilled", label: "Fulfilled" },
                        { id: "cancelled", label: "Cancelled" },
                      ].map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          role="tab"
                          aria-selected={orderFilter === f.id}
                          className={orderFilter === f.id ? "is-active" : ""}
                          onClick={() => setOrderFilter(f.id)}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                    <label className="seller-list-search sd-orders-search">
                      <Search size={15} />
                      <input
                        placeholder="Search order #, customer or phone"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                    </label>
                  </div>

                  <div className="seller-table-panel">
                    <div className="seller-table-scroll">
                      <table className="seller-table">
                        <thead>
                          <tr>
                            <th>Order</th>
                            <th>Customer</th>
                            <th>Date</th>
                            <th className="sd-num">Amount</th>
                            <th>Status</th>
                            <th>Update status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredOrders.map((o) => (
                            <tr
                              key={o.id}
                              className="seller-clickable-row"
                              role="button"
                              tabIndex={0}
                              onClick={() => openOrder(o)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  openOrder(o);
                                }
                              }}
                            >
                              <td>
                                <strong className="sd-mono">{o.order_number}</strong>
                                <small className="sd-num">{o.customer_phone}</small>
                              </td>
                              <td>{o.customer_name || "Customer"}</td>
                              <td className="sd-num">
                                {new Date(o.created_at).toLocaleDateString("en-KE")}
                              </td>
                              <td className="sd-num">{money(o.total)}</td>
                              <td>
                                <em className={"seller-status " + String(o.status).toLowerCase()}>
                                  {o.status}
                                </em>
                              </td>
                              <td>
                                <select
                                  aria-label={`Update status for ${o.order_number}`}
                                  value={o.status}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) => {
                                    e.stopPropagation();
                                    updateOrder(o.id, e.target.value);
                                  }}
                                >
                                  <option value="pending">Pending</option>
                                  <option value="confirmed">Confirmed</option>
                                  <option value="processing">Processing</option>
                                  <option value="fulfilled">Fulfilled</option>
                                  <option value="cancelled">Cancelled</option>
                                </select>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {filteredOrders.length === 0 && (
                        <p className="seller-empty">No orders match your filters.</p>
                      )}
                    </div>
                  </div>
                </>
              )}

              {tab === "transactions" && (
                <>
                  <div className="seller-page-heading">
                    <div>
                      <h2>Transactions</h2>
                      <p>Verified M-PESA and card payment records for this store.</p>
                    </div>
                    <button
                      type="button"
                      className="seller-secondary-btn"
                      onClick={() => load()}
                    >
                      <RefreshCw size={14} /> Refresh
                    </button>
                  </div>
                  <div className="seller-table-panel">
                    <label className="seller-list-search">
                      <Search size={16} />
                      <input
                        value={transactionSearch}
                        onChange={(e) => setTransactionSearch(e.target.value)}
                        placeholder="Search by order, phone, receipt or status"
                      />
                    </label>
                    <div className="seller-table-scroll">
                      <table className="seller-table">
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>Order</th>
                            <th>Phone</th>
                            <th className="sd-num">Amount</th>
                            <th>Receipt</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {transactions
                            .filter((t: any) =>
                              (
                                String(t.order_number || "") +
                                " " +
                                String(t.phone || "") +
                                " " +
                                String(t.provider_receipt || "") +
                                " " +
                                String(t.status || "")
                              )
                                .toLowerCase()
                                .includes(transactionSearch.toLowerCase())
                            )
                            .map((t: any) => (
                              <tr
                                key={t.id}
                                className="seller-clickable-row"
                                role="button"
                                tabIndex={0}
                                onClick={() => openSellerDetail("transaction", t)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    openSellerDetail("transaction", t);
                                  }
                                }}
                              >
                                <td className="sd-num">
                                  {new Date(t.created_at).toLocaleString("en-KE")}
                                </td>
                                <td className="sd-mono">{t.order_number || "—"}</td>
                                <td className="sd-num">{t.phone || "—"}</td>
                                <td className="sd-num">{money(t.amount)}</td>
                                <td className="sd-mono">{t.provider_receipt || "—"}</td>
                                <td>
                                  <em
                                    className={
                                      "seller-status " + String(t.status || "").toLowerCase()
                                    }
                                  >
                                    {t.status}
                                  </em>
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                      {!transactions.length && (
                        <p className="seller-empty">No payment transactions recorded yet.</p>
                      )}
                    </div>
                  </div>
                </>
              )}

              {tab === "payouts" && (
                <>
                  <div className="seller-page-heading">
                    <div>
                      <h2>Payout settings</h2>
                      <p>
                        Save both merchant collection destinations, then choose which one customers
                        use by default.
                      </p>
                    </div>
                  </div>

                  <div className="seller-feature-grid">
                    <article>
                      <Wallet />
                      <strong>Merchant collection destination</strong>
                      {payoutForm.tillPartyB || payoutForm.paybillPartyB ? (
                        <>
                          <span>
                            {payoutForm.tillPartyB
                              ? "Till / Buy Goods: " + payoutForm.tillPartyB
                              : ""}
                            {payoutForm.tillPartyB && payoutForm.paybillPartyB ? " · " : ""}
                            {payoutForm.paybillPartyB
                              ? "PayBill: " + payoutForm.paybillPartyB
                              : ""}
                          </span>
                          <span>
                            Default for new checkouts:{" "}
                            {payoutForm.defaultPayoutMethod === "paybill"
                              ? "PayBill"
                              : "Till / Buy Goods"}
                          </span>
                          <em className="seller-configured-label">Destination saved</em>
                        </>
                      ) : (
                        <>
                          <span>No merchant collection destination has been saved yet.</span>
                          <em>Setup required</em>
                        </>
                      )}
                    </article>
                    <article>
                      <Activity />
                      <strong>Settlement &amp; collections</strong>
                      <span>
                        Customer M-PESA payments settle directly into your saved Till or PayBill
                        business destination.
                      </span>
                      <em>Direct merchant settlement</em>
                    </article>
                  </div>

                  <form
                    className="seller-editor"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setSaving(true);
                      setError("");
                      try {
                        const r = await fetch("/api/merchant?action=payout-settings", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          credentials: "same-origin",
                          body: JSON.stringify(payoutForm),
                        });
                        const d = await readApiResponse(r);
                        if (!r.ok) throw Error(d.error || "Could not save payout destinations");
                        setNotice(
                          "Payout destinations saved. Default: " +
                            (d.defaultPayoutMethod === "paybill" ? "PayBill" : "Till") +
                            "."
                        );
                      } catch (err: any) {
                        setError(err.message);
                      } finally {
                        setSaving(false);
                      }
                    }}
                  >
                    <label>
                      Storefront business name
                      <input value={shop?.name || ""} readOnly />
                    </label>
                    <label>
                      Till Party B
                      <input
                        inputMode="numeric"
                        pattern="[0-9]{5,12}"
                        placeholder="Enter merchant Till number"
                        value={payoutForm.tillPartyB}
                        onChange={(e) =>
                          setPayoutForm({ ...payoutForm, tillPartyB: e.target.value })
                        }
                      />
                      <small>Buy Goods destination. You can save this alongside a PayBill.</small>
                    </label>
                    <label>
                      PayBill Party B
                      <input
                        inputMode="numeric"
                        pattern="[0-9]{5,12}"
                        placeholder="Enter merchant PayBill number"
                        value={payoutForm.paybillPartyB}
                        onChange={(e) =>
                          setPayoutForm({ ...payoutForm, paybillPartyB: e.target.value })
                        }
                      />
                      <small>PayBill destination. It does not overwrite the Till.</small>
                    </label>
                    <label>
                      PayBill account number / reference
                      <input
                        value={payoutForm.accountReference}
                        onChange={(e) =>
                          setPayoutForm({ ...payoutForm, accountReference: e.target.value })
                        }
                        placeholder="Account reference"
                      />
                      <small>Required when a PayBill is configured.</small>
                    </label>
                    <label>
                      Default customer payment method
                      <select
                        value={payoutForm.defaultPayoutMethod}
                        onChange={(e) =>
                          setPayoutForm({ ...payoutForm, defaultPayoutMethod: e.target.value })
                        }
                      >
                        <option value="till">Till / Buy Goods</option>
                        <option value="paybill">PayBill</option>
                      </select>
                      <small>
                        Determines the method used for new customer checkouts. Both destinations
                        remain saved.
                      </small>
                    </label>
                    <p className="seller-muted">
                      Saving payout details only configures the destination. It does not initiate a
                      payout or transfer.
                    </p>
                    <button className="seller-primary-btn" disabled={saving}>
                      {saving ? "Saving…" : "Save payout settings"}
                    </button>
                  </form>
                </>
              )}

              {tab === "api" && (
                <>
                  <section className="seller-table-panel seller-api-panel">
                    <div className="seller-page-heading">
                      <div>
                        <h2>Email delivery · Resend</h2>
                        <p>
                          Connect your own Resend account so order and delivery emails are sent using
                          your shop&apos;s verified sender address.
                        </p>
                      </div>
                      <span
                        className={
                          emailStatus.configured
                            ? "seller-status-pill status-active"
                            : "seller-status-pill status-pending"
                        }
                      >
                        {emailStatus.configured ? "Connected" : "Not connected"}
                      </span>
                    </div>

                    <form
                      className="seller-editor"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setSaving(true);
                        setError("");
                        setNotice("");
                        try {
                          const r = await fetch("/api/merchant?action=email-credentials", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            credentials: "same-origin",
                            body: JSON.stringify(emailConfig),
                          });
                          const d = await readApiResponse(r);
                          if (!r.ok) throw Error(d.error || "Could not save Resend settings");
                          setEmailStatus({
                            configured: true,
                            fromEmail: d.fromEmail,
                            replyToEmail: d.replyToEmail,
                            notificationEmail:
                              d.notificationEmail || emailConfig.notificationEmail,
                          });
                          setEmailConfig((v: any) => ({ ...v, apiKey: "" }));
                          setNotice(
                            "Your Resend API settings have been encrypted and saved. Send a test email to verify the sender."
                          );
                        } catch (err: any) {
                          setError(err.message);
                        } finally {
                          setSaving(false);
                        }
                      }}
                    >
                      <label>
                        Sender name
                        <input
                          value={emailConfig.fromName}
                          onChange={(e) =>
                            setEmailConfig({ ...emailConfig, fromName: e.target.value })
                          }
                          placeholder={shop?.name || "Your shop name"}
                          maxLength={100}
                        />
                        <small>Displayed as the sender name in customer inboxes.</small>
                      </label>
                      <label>
                        Sender email address
                        <input
                          type="email"
                          required
                          value={emailConfig.fromEmail}
                          onChange={(e) =>
                            setEmailConfig({ ...emailConfig, fromEmail: e.target.value })
                          }
                          placeholder="orders@yourdomain.co.ke"
                        />
                        <small>Must belong to a domain or address verified in Resend.</small>
                      </label>
                      <label>
                        Reply-to email address
                        <input
                          type="email"
                          required
                          value={emailConfig.replyToEmail}
                          onChange={(e) =>
                            setEmailConfig({ ...emailConfig, replyToEmail: e.target.value })
                          }
                          placeholder="support@yourdomain.co.ke"
                        />
                        <small>Customer replies will be directed here.</small>
                      </label>
                      <label>
                        Order notification email
                        <input
                          type="email"
                          required
                          value={emailConfig.notificationEmail || ""}
                          onChange={(e) =>
                            setEmailConfig({
                              ...emailConfig,
                              notificationEmail: e.target.value,
                            })
                          }
                          placeholder={profile.email || "orders@yourdomain.co.ke"}
                        />
                        <small>
                          New order alerts for the seller are sent to this inbox separately from
                          sender and reply-to addresses.
                        </small>
                      </label>
                      <label>
                        Resend API key
                        <input
                          type="password"
                          autoComplete="new-password"
                          value={emailConfig.apiKey}
                          onChange={(e) =>
                            setEmailConfig({ ...emailConfig, apiKey: e.target.value })
                          }
                          placeholder={
                            emailStatus.configured
                              ? "Saved securely — enter a new key only to replace it"
                              : "re_…"
                          }
                          required={!emailStatus.configured}
                        />
                        <small>
                          Encrypted on the server and never shown again. Leave blank to keep the
                          saved key.
                        </small>
                      </label>
                      <button className="seller-primary-btn" disabled={saving}>
                        {saving ? "Saving…" : "Save email settings"}
                      </button>
                    </form>

                    <div className="seller-email-test-row">
                      <label>
                        Send test email to
                        <input
                          type="email"
                          value={emailTestTo}
                          onChange={(e) => setEmailTestTo(e.target.value)}
                          placeholder={profile.email || "you@example.com"}
                        />
                      </label>
                      <button
                        type="button"
                        className="seller-secondary-btn"
                        disabled={!emailStatus.configured || emailTestSending || !emailTestTo.trim()}
                        onClick={async () => {
                          setEmailTestSending(true);
                          setError("");
                          setNotice("");
                          try {
                            const r = await fetch("/api/merchant?action=email-test", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              credentials: "same-origin",
                              body: JSON.stringify({ to: emailTestTo.trim() }),
                            });
                            const d = await readApiResponse(r);
                            if (!r.ok) throw Error(d.error || "Test email failed");
                            setNotice(d.message || "Test email accepted by Resend.");
                          } catch (err: any) {
                            setError(err.message);
                          } finally {
                            setEmailTestSending(false);
                          }
                        }}
                      >
                        {emailTestSending ? "Sending…" : "Send test email"}
                      </button>
                    </div>
                    <p className="seller-muted">
                      Before sending, add the DNS records Resend gives you and wait until the sender
                      domain is marked verified. DASMARKET platform billing and security emails
                      continue using the platform&apos;s own sender.
                    </p>
                  </section>

                  <div className="seller-page-heading">
                    <div>
                      <h2>M-PESA Daraja credentials</h2>
                      <p>Configure encrypted payment credentials used for this shop.</p>
                    </div>
                  </div>
                  <form
                    className="seller-editor"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setSaving(true);
                      try {
                        const r = await fetch("/api/merchant?action=api-credentials", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          credentials: "same-origin",
                          body: JSON.stringify(credentialForm),
                        });
                        const d = await readApiResponse(r);
                        if (!r.ok) throw Error(d.error || "Credential save failed");
                        setCredentialForm((v: any) => ({
                          ...v,
                          consumerKey: "",
                          consumerSecret: "",
                          passkey: "",
                        }));
                        const statusResponse = await fetch("/api/merchant?action=api-credentials", {
                          credentials: "same-origin",
                          cache: "no-store",
                        });
                        const statusData = await readApiResponse(statusResponse);
                        if (statusResponse.ok) {
                          setCredentialStatus(statusData.credentialsByType || {});
                        }
                        setNotice(
                          "Credentials for this transaction type encrypted and saved. The other type remains unchanged."
                        );
                      } catch (err: any) {
                        setError(err.message);
                      } finally {
                        setSaving(false);
                      }
                    }}
                  >
                    <label>
                      Daraja transaction type
                      <select
                        value={credentialForm.accountType}
                        onChange={(e) => {
                          const type = e.target.value;
                          const method = type === "CustomerPayBillOnline" ? "paybill" : "till";
                          setCredentialForm((v: any) => ({
                            ...v,
                            accountType: type,
                            shortcode: credentialStatus[method]?.shortcode || "",
                            environment: credentialStatus[method]?.environment || "production",
                            consumerKey: "",
                            consumerSecret: "",
                            passkey: "",
                          }));
                        }}
                      >
                        <option value="CustomerBuyGoodsOnline">
                          CustomerBuyGoodsOnline — Till / Buy Goods
                        </option>
                        <option value="CustomerPayBillOnline">
                          CustomerPayBillOnline — PayBill
                        </option>
                      </select>
                      <small>
                        {credentialStatus[
                          credentialForm.accountType === "CustomerPayBillOnline" ? "paybill" : "till"
                        ]?.configured
                          ? "Credentials saved for this transaction type."
                          : "No credentials saved for this transaction type yet."}
                      </small>
                    </label>
                    <label>
                      Environment
                      <select
                        value={credentialForm.environment}
                        onChange={(e) =>
                          setCredentialForm({ ...credentialForm, environment: e.target.value })
                        }
                      >
                        <option value="production">Production</option>
                        <option value="sandbox">Sandbox</option>
                      </select>
                    </label>
                    <label>
                      Shortcode
                      <input
                        required
                        value={credentialForm.shortcode}
                        onChange={(e) =>
                          setCredentialForm({ ...credentialForm, shortcode: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      Consumer key
                      <input
                        autoComplete="off"
                        value={credentialForm.consumerKey}
                        onChange={(e) =>
                          setCredentialForm({ ...credentialForm, consumerKey: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      Consumer secret
                      <input
                        type="password"
                        autoComplete="new-password"
                        value={credentialForm.consumerSecret}
                        onChange={(e) =>
                          setCredentialForm({
                            ...credentialForm,
                            consumerSecret: e.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      Passkey
                      <input
                        type="password"
                        autoComplete="new-password"
                        value={credentialForm.passkey}
                        onChange={(e) =>
                          setCredentialForm({ ...credentialForm, passkey: e.target.value })
                        }
                      />
                    </label>
                    <p className="seller-muted">
                      Secrets are encrypted at rest. Leave secret fields blank to retain the
                      previously saved values. Credentials are not displayed again.
                    </p>
                    <button className="seller-primary-btn" disabled={saving}>
                      {saving ? "Saving…" : "Save encrypted credentials"}
                    </button>
                  </form>
                </>
              )}

              {tab === "tickets" && (
                <>
                  <div className="seller-page-heading">
                    <div>
                      <h2>Support tickets</h2>
                      <p>Contact the DASMARKET support team or open a ticket.</p>
                    </div>
                  </div>
                  <form
                    className="seller-editor"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setSaving(true);
                      try {
                        const r = await fetch("/api/merchant?action=ticket", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          credentials: "same-origin",
                          body: JSON.stringify(ticketForm),
                        });
                        const d = await readApiResponse(r);
                        if (!r.ok) throw Error(d.error || "Ticket creation failed");
                        setTickets([d.ticket, ...tickets]);
                        setTicketForm({ subject: "", category: "general", message: "" });
                        setNotice("Support ticket created: " + d.ticket.ticket_number);
                      } catch (err: any) {
                        setError(err.message);
                      } finally {
                        setSaving(false);
                      }
                    }}
                  >
                    <label>
                      Subject
                      <input
                        required
                        minLength={4}
                        value={ticketForm.subject}
                        onChange={(e) =>
                          setTicketForm({ ...ticketForm, subject: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      Category
                      <select
                        value={ticketForm.category}
                        onChange={(e) =>
                          setTicketForm({ ...ticketForm, category: e.target.value })
                        }
                      >
                        <option value="general">General</option>
                        <option value="payments">Payments</option>
                        <option value="orders">Orders</option>
                        <option value="products">Products</option>
                        <option value="account">Account</option>
                      </select>
                    </label>
                    <label className="wide">
                      Message
                      <textarea
                        required
                        minLength={10}
                        rows={4}
                        value={ticketForm.message}
                        onChange={(e) =>
                          setTicketForm({ ...ticketForm, message: e.target.value })
                        }
                      />
                    </label>
                    <button className="seller-primary-btn" disabled={saving}>
                      {saving ? "Submitting…" : "Submit ticket"}
                    </button>
                  </form>
                  <div className="seller-table-panel">
                    {tickets.map((t: any) => (
                      <div className="seller-notice-row expanded" key={t.id}>
                        <div>
                          <strong>
                            {t.ticket_number} · {t.subject}
                          </strong>
                          <small>
                            {t.category} · {t.status}
                          </small>
                        </div>
                        <time>{new Date(t.created_at).toLocaleString("en-KE")}</time>
                      </div>
                    ))}
                    {!tickets.length && <p className="seller-empty">No tickets yet.</p>}
                  </div>
                  <p className="seller-muted">
                    Call <a href="tel:+254758884861">+254 758 884 861</a> or email{" "}
                    <a href="mailto:support@dasmarket.co.ke">support@dasmarket.co.ke</a>.
                  </p>
                </>
              )}

              {tab === "account" && (
                <>
                  <div className="seller-page-heading">
                    <div>
                      <h2>My account</h2>
                      <p>Your personal details, profile and sign-in security.</p>
                    </div>
                  </div>
                  <section className="seller-account-hero">
                    <div className="seller-account-avatar">
                      {profile.avatarUrl ? (
                        <img src={profile.avatarUrl} alt="Profile" />
                      ) : (
                        <span>
                          {(profile.displayName || user?.displayName || "S")
                            .slice(0, 1)
                            .toUpperCase()}
                        </span>
                      )}
                    </div>
                    <div className="seller-account-identity">
                      <span className="seller-account-eyebrow">Seller profile</span>
                      <h3>{profile.displayName || user?.displayName || "Seller"}</h3>
                      <p>
                        {profile.email || "No email address added"} ·{" "}
                        {profile.phone || user?.phone || "Phone not available"}
                      </p>
                      <span className="seller-account-status">
                        <ShieldCheck size={14} /> Active seller account
                      </span>
                    </div>
                  </section>

                  <div className="seller-account-grid">
                    <section className="seller-account-card">
                      <div className="seller-account-card-head">
                        <h3>Personal information</h3>
                        <p>Update the details shown on your account.</p>
                      </div>
                      <form
                        className="seller-account-form"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          setSaving(true);
                          setError("");
                          try {
                            const r = await fetch("/api/merchant?action=profile", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              credentials: "same-origin",
                              body: JSON.stringify(profile),
                            });
                            const d = await readApiResponse(r);
                            if (!r.ok) throw Error(d.error || "Profile update failed");
                            setUser((current: any) => ({
                              ...current,
                              displayName: profile.displayName,
                            }));
                            setNotice("Profile updated successfully.");
                          } catch (err: any) {
                            setError(err.message);
                          } finally {
                            setSaving(false);
                          }
                        }}
                      >
                        <label>
                          Full name
                          <input
                            required
                            maxLength={100}
                            name="seller-personal-display-name"
                            autoComplete="off"
                            autoCorrect="off"
                            spellCheck={false}
                            value={profile.displayName ?? user?.displayName ?? ""}
                            onChange={(e) =>
                              setProfile((current: any) => ({
                                ...current,
                                displayName: e.target.value,
                              }))
                            }
                          />
                        </label>
                        <label>
                          Email address
                          <input
                            type="email"
                            value={profile.email || ""}
                            onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                          />
                        </label>
                        <label>
                          Verified phone number
                          <input readOnly value={profile.phone || user?.phone || ""} />
                          <small>
                            For security, contact support to change your verified phone.
                          </small>
                        </label>
                        <label className="seller-account-upload">
                          Profile photo
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              if (file.size > 5242880) {
                                setError("Choose an image under 5 MB.");
                                return;
                              }
                              setError("");
                              try {
                                const media = await uploadSellerMedia(file, "avatars", 512);
                                setProfile((cur: any) => ({ ...cur, avatarUrl: media }));
                              } catch (err: any) {
                                setError(err.message);
                              }
                            }}
                          />
                          <small>PNG, JPEG or WebP · automatically optimized</small>
                        </label>
                        <button className="seller-primary-btn" disabled={saving}>
                          {saving ? "Saving…" : "Save profile changes"}
                        </button>
                      </form>
                    </section>

                    <section className="seller-account-card seller-security-card">
                      <div className="seller-account-card-head">
                        <h3>Sign-in security</h3>
                        <p>Keep your seller workspace protected.</p>
                      </div>
                      <form
                        className="seller-account-form"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const form = e.currentTarget;
                          const data = new FormData(form);
                          setSaving(true);
                          setError("");
                          try {
                            const r = await fetch("/api/auth?action=change-password", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              credentials: "same-origin",
                              body: JSON.stringify({
                                currentPassword: data.get("currentPassword"),
                                newPassword: data.get("newPassword"),
                                confirmPassword: data.get("confirmPassword"),
                              }),
                            });
                            const d = await readApiResponse(r);
                            if (!r.ok) throw Error(d.error || "Password change failed");
                            form.reset();
                            setNotice("Password changed successfully.");
                          } catch (err: any) {
                            setError(err.message);
                          } finally {
                            setSaving(false);
                          }
                        }}
                      >
                        <label>
                          Current password
                          <input
                            type="password"
                            name="currentPassword"
                            required
                            autoComplete="current-password"
                          />
                        </label>
                        <label>
                          New password
                          <input
                            type="password"
                            name="newPassword"
                            required
                            minLength={10}
                            autoComplete="new-password"
                          />
                          <small>Use at least 10 characters with letters and numbers.</small>
                        </label>
                        <label>
                          Confirm new password
                          <input
                            type="password"
                            name="confirmPassword"
                            required
                            minLength={10}
                            autoComplete="new-password"
                          />
                        </label>
                        <button className="seller-primary-btn" disabled={saving}>
                          {saving ? "Updating…" : "Update password"}
                        </button>
                      </form>
                      <a className="seller-recovery-link" href="/reset-password">
                        Forgot your current password? Use secure account recovery{" "}
                        <ArrowRight size={14} />
                      </a>
                    </section>
                  </div>

                  <section className="seller-account-support">
                    <HelpCircle size={18} />
                    <div>
                      <strong>Need to update your verified phone?</strong>
                      <span>
                        Contact DASMARKET support at{" "}
                        <a href="mailto:support@dasmarket.co.ke">support@dasmarket.co.ke</a> or{" "}
                        <a href="tel:+254758884861">+254 758 884 861</a>.
                      </span>
                    </div>
                  </section>
                </>
              )}

              {selectedDetail && selectedDetail.type !== "order" && (
                <div
                  className={
                    isSellerDetailRoute
                      ? "seller-detail-overlay seller-detail-route"
                      : "seller-detail-overlay"
                  }
                  onClick={() =>
                    isSellerDetailRoute ? closeSellerDetail() : setSelectedDetail(null)
                  }
                >
                  <section className="seller-detail-card" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="seller-secondary-btn"
                      onClick={closeSellerDetail}
                    >
                      <ArrowLeft size={15} /> Back
                    </button>
                    <h2>
                      {selectedDetail.type === "product"
                        ? "Product details"
                        : "Transaction details"}
                    </h2>
                    <p className="seller-detail-subtitle">
                      {selectedDetail.type === "product"
                        ? "Product and service information stored in your merchant workspace."
                        : "Payment transaction information and verification details."}
                    </p>

                    {selectedDetail.type === "product" ? (
                      <div className="seller-product-detail">
                        <div className="seller-product-detail-head">
                          <div className="seller-product-image">
                            {(selectedDetail.data.images || [])[0] ? (
                              <img
                                src={selectedDetail.data.images[0]}
                                alt={selectedDetail.data.name}
                              />
                            ) : shop?.logoUrl ? (
                              <img src={shop.logoUrl} alt="Shop logo" />
                            ) : (
                              <Package size={34} />
                            )}
                          </div>
                          <div className="seller-product-title">
                            <h3>{selectedDetail.data.name}</h3>
                            <div className="seller-product-meta">
                              <em
                                className={
                                  "seller-status " +
                                  (selectedDetail.data.active ? "active" : "inactive")
                                }
                              >
                                {selectedDetail.data.active ? "Published" : "Inactive"}
                              </em>
                              <span aria-hidden="true">·</span>
                              <span>SKU: {selectedDetail.data.sku || "—"}</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {selectedDetail.data.type === "physical"
                                  ? "Goods"
                                  : selectedDetail.data.type === "data_bundle"
                                  ? "Data bundle"
                                  : "Digital service"}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{selectedDetail.data.category || "Uncategorised"}</span>
                            </div>
                          </div>
                          <div className="seller-product-actions">
                            <button
                              type="button"
                              className="seller-secondary-btn"
                              onClick={() => openProductEditor(selectedDetail.data)}
                            >
                              Edit product
                            </button>
                            <button
                              type="button"
                              className="seller-primary-btn"
                              onClick={() =>
                                setStatus(selectedDetail.data.id, !selectedDetail.data.active)
                              }
                            >
                              {selectedDetail.data.active ? "Disable" : "Enable"}
                            </button>
                          </div>
                        </div>

                        <div className="seller-product-metrics">
                          <article>
                            <span>Selling price</span>
                            <strong className="sd-num">{money(selectedDetail.data.price)}</strong>
                            <small>Customer price per unit</small>
                          </article>
                          <article>
                            <span>Stock on hand</span>
                            <strong className="sd-num">
                              {selectedDetail.data.stockQuantity === null
                                ? "Not tracked"
                                : selectedDetail.data.stockQuantity}
                            </strong>
                            <small>
                              Reorder level: {selectedDetail.data.metadata?.reorderLevel ?? "—"}
                            </small>
                          </article>
                          <article>
                            <span>Purchase cost</span>
                            <strong className="sd-num">
                              {selectedDetail.data.metadata?.purchaseCost !== null &&
                              selectedDetail.data.metadata?.purchaseCost !== undefined
                                ? money(selectedDetail.data.metadata.purchaseCost)
                                : "Not recorded"}
                            </strong>
                            <small>Recorded unit cost</small>
                          </article>
                        </div>

                        <div className="seller-product-sections">
                          <section>
                            <header>
                              <h3>Product information</h3>
                            </header>
                            <dl>
                              <div>
                                <dt>Item type</dt>
                                <dd>
                                  {selectedDetail.data.type === "physical"
                                    ? "Goods"
                                    : selectedDetail.data.type === "data_bundle"
                                    ? "Data bundle"
                                    : "Digital service"}
                                </dd>
                              </div>
                              <div>
                                <dt>Category</dt>
                                <dd>{selectedDetail.data.category || "—"}</dd>
                              </div>
                              <div>
                                <dt>SKU</dt>
                                <dd>{selectedDetail.data.sku || "—"}</dd>
                              </div>
                              <div>
                                <dt>Unit of measure</dt>
                                <dd>{selectedDetail.data.metadata?.unitOfMeasure || "—"}</dd>
                              </div>
                              <div>
                                <dt>Product status</dt>
                                <dd>{selectedDetail.data.active ? "Published" : "Inactive"}</dd>
                              </div>
                              <div className="wide">
                                <dt>Tags</dt>
                                <dd>{selectedDetail.data.metadata?.tags || "—"}</dd>
                              </div>
                              <div className="wide">
                                <dt>Description</dt>
                                <dd>
                                  {selectedDetail.data.description || "No description recorded"}
                                </dd>
                              </div>
                              <div className="wide">
                                <dt>Additional images</dt>
                                <dd className="seller-product-gallery">
                                  {(selectedDetail.data.images || []).length
                                    ? (selectedDetail.data.images || []).map(
                                        (src: string, i: number) => (
                                          <img
                                            key={i}
                                            src={src}
                                            alt={selectedDetail.data.name + " " + (i + 1)}
                                          />
                                        )
                                      )
                                    : "No additional images"}
                                </dd>
                              </div>
                            </dl>
                          </section>
                          <section>
                            <header>
                              <h3>Pricing &amp; tax</h3>
                            </header>
                            <dl>
                              <div>
                                <dt>Selling price</dt>
                                <dd>{money(selectedDetail.data.price)}</dd>
                              </div>
                              <div>
                                <dt>Currency</dt>
                                <dd>{selectedDetail.data.currency || "KES"}</dd>
                              </div>
                              <div>
                                <dt>Purchase cost</dt>
                                <dd>
                                  {selectedDetail.data.metadata?.purchaseCost !== null &&
                                  selectedDetail.data.metadata?.purchaseCost !== undefined
                                    ? money(selectedDetail.data.metadata.purchaseCost)
                                    : "Not recorded"}
                                </dd>
                              </div>
                              <div>
                                <dt>Tax rate</dt>
                                <dd>
                                  {selectedDetail.data.metadata?.taxRate !== null &&
                                  selectedDetail.data.metadata?.taxRate !== undefined
                                    ? selectedDetail.data.metadata.taxRate + "%"
                                    : "Not configured"}
                                </dd>
                              </div>
                            </dl>
                          </section>
                          <section className="wide">
                            <header>
                              <h3>Inventory &amp; accounts</h3>
                            </header>
                            <dl>
                              <div>
                                <dt>Stock on hand</dt>
                                <dd>
                                  {selectedDetail.data.stockQuantity === null
                                    ? "Not tracked"
                                    : selectedDetail.data.stockQuantity}
                                </dd>
                              </div>
                              <div>
                                <dt>Reorder level</dt>
                                <dd>{selectedDetail.data.metadata?.reorderLevel ?? "—"}</dd>
                              </div>
                              <div>
                                <dt>Preferred vendor</dt>
                                <dd>{selectedDetail.data.metadata?.preferredVendor || "—"}</dd>
                              </div>
                              <div>
                                <dt>Sales account</dt>
                                <dd>{selectedDetail.data.metadata?.salesAccount || "—"}</dd>
                              </div>
                              <div>
                                <dt>Purchase account</dt>
                                <dd>{selectedDetail.data.metadata?.purchaseAccount || "—"}</dd>
                              </div>
                              <div>
                                <dt>Inventory account</dt>
                                <dd>{selectedDetail.data.metadata?.inventoryAccount || "—"}</dd>
                              </div>
                            </dl>
                          </section>
                        </div>
                      </div>
                    ) : (
                      <div className="seller-detail-fields">
                        <p>
                          <strong>Order</strong>
                          <span className="sd-mono">{selectedDetail.data.order_number || "—"}</span>
                        </p>
                        <p>
                          <strong>Phone</strong>
                          <span className="sd-num">{selectedDetail.data.phone || "—"}</span>
                        </p>
                        <p>
                          <strong>Amount</strong>
                          <span className="sd-num">{money(selectedDetail.data.amount)}</span>
                        </p>
                        <p>
                          <strong>Status</strong>
                          <span>{selectedDetail.data.status}</span>
                        </p>
                        <p>
                          <strong>M-PESA receipt</strong>
                          <span className="sd-mono">
                            {selectedDetail.data.provider_receipt || "Pending"}
                          </span>
                        </p>
                        <p>
                          <strong>Checkout reference</strong>
                          <span className="sd-mono">
                            {selectedDetail.data.provider_checkout_id || "—"}
                          </span>
                        </p>
                        <p>
                          <strong>Created</strong>
                          <span className="sd-num">
                            {new Date(selectedDetail.data.created_at).toLocaleString("en-KE")}
                          </span>
                        </p>
                        <p>
                          <strong>Verified at</strong>
                          <span className="sd-num">
                            {selectedDetail.data.verified_at
                              ? new Date(selectedDetail.data.verified_at).toLocaleString("en-KE")
                              : "Not verified"}
                          </span>
                        </p>
                      </div>
                    )}
                  </section>
                </div>
              )}

              {tab === "payments" && (
                <div className="seller-feature-grid">
                  <article>
                    <WalletCards />
                    <strong>M-PESA collections</strong>
                    <span>
                      M-PESA STK prompts are available directly inside any order record. Payment
                      status is verified through the Daraja callback and transaction record.
                    </span>
                    <em>Order-linked</em>
                  </article>
                </div>
              )}

              {tab === "paystack" && <SellerPaystackPanel />}

              {tab === "reports" && shop?.slug && (
                <Deferred>
                  <DisputesPanel
                    slug={shop.slug}
                    viewerRole="seller"
                    initialReportId={sellerInitialReportId === "new" ? "" : sellerInitialReportId}
                    onRouteChange={setSellerInitialReportId}
                    orders={orders.map((o) => ({ id: o.id, label: o.order_number }))}
                  />
                </Deferred>
              )}

              {tab === "notifications" && (
                <>
                  <div className="seller-page-heading">
                    <div>
                      <h2>Notifications</h2>
                      <p>Recent order activity, stock alerts and report verdicts.</p>
                    </div>
                    <button
                      type="button"
                      className="seller-icon-btn"
                      title="Refresh notifications"
                      onClick={() => load().catch((e) => setError(e.message))}
                    >
                      <RefreshCw size={17} />
                    </button>
                  </div>
                  {shop?.slug && (
                    <Deferred>
                      <DisputesPanel
                        slug={shop.slug}
                        viewerRole="seller"
                        embedded
                        compactNotifications
                        onOpenReport={(id) => {
                          setSellerInitialReportId(id);
                          navigateSellerTab("reports");
                        }}
                        orders={orders.map((o) => ({ id: o.id, label: o.order_number }))}
                      />
                    </Deferred>
                  )}
                  <div className="seller-table-panel">
                    {notifications.map((n, i) => (
                      <button
                        type="button"
                        className="seller-notice-row expanded seller-notice-button"
                        key={n.title + i}
                        onClick={() => {
                          if (n.kind === "order") {
                            setTab("orders");
                            openOrder(n.data);
                          } else {
                            openSellerDetail("product", n.data);
                          }
                        }}
                      >
                        <span className={n.kind === "stock" ? "stock" : "order"}>
                          {n.kind === "stock" ? (
                            <CircleAlert size={16} />
                          ) : (
                            <ShoppingBag size={16} />
                          )}
                        </span>
                        <span className="seller-notice-copy">
                          <strong>{n.title}</strong>
                          <small>{n.detail}</small>
                        </span>
                        <time>
                          {n.time ? new Date(n.time).toLocaleString("en-KE") : "Just now"}
                        </time>
                        <ArrowRight className="seller-notice-arrow" size={15} />
                      </button>
                    ))}
                    {notifications.length === 0 && (
                      <p className="seller-empty">You&apos;re all caught up.</p>
                    )}
                  </div>
                </>
              )}

              {(tab === "policies" || tab === "coupons") && (
                <Deferred>
                  <SellerShopControls
                    section={tab}
                    shopName={shop?.name || "Your shop"}
                    shopWhatsappNumber={shop?.contactPhone || shop?.whatsappNumber || ""}
                    shopContactEmail={shop?.contactEmail || ""}
                    onNotice={setNotice}
                  />
                </Deferred>
              )}

              {tab === "subscriptions" && (
                <SellerSubscriptionsPanel
                  data={subscriptionData}
                  phone={user?.phone}
                  checkoutPlanId={subscriptionCheckoutPlanId}
                  onCheckout={openSubscriptionCheckout}
                  onBack={closeSubscriptionCheckout}
                  onRefresh={() =>
                    fetch("/api/merchant?action=subscription", {
                      credentials: "same-origin",
                      cache: "no-store",
                    })
                      .then(readApiResponse)
                      .then((d) => setSubscriptionData(d))
                      .catch((e) => setError(e.message))
                  }
                />
              )}

              {tab === "domains" && (
                <>
                  <div className="seller-page-heading">
                    <div>
                      <h2>Custom domain</h2>
                      <p>Connect a domain you own to your storefront.</p>
                    </div>
                  </div>
                  <Deferred>
                    <SellerDomains />
                  </Deferred>
                </>
              )}

              {tab === "campaigns" && (
                <Deferred>
                  <WhatsAppCampaignStudio
                    shopName={shop?.name || "KINGSLEY COLLECTION"}
                    storeUrl={storeUrl || "https://blackhole.co.ke"}
                    whatsappNumber={shop?.contactPhone || shop?.whatsappNumber || ""}
                    logoUrl={shop?.logoUrl || "/kingsley-logo.jpg"}
                    products={products}
                    onNotice={setNotice}
                  />
                </Deferred>
              )}

              {tab === "settings" && (
                <>
                  <div className="seller-page-heading">
                    <div>
                      <h2>Shop settings</h2>
                      <p>Update your public shop identity and description.</p>
                    </div>
                  </div>
                  <form className="seller-editor seller-settings-form" onSubmit={saveSettings}>
                    <label>
                      Shop name
                      <input
                        required
                        maxLength={100}
                        value={shop?.name || ""}
                        onChange={(e) => setShop((s) => (s ? { ...s, name: e.target.value } : s))}
                      />
                    </label>
                    <label>
                      Shop description
                      <textarea
                        maxLength={1000}
                        rows={4}
                        value={shop?.description || ""}
                        onChange={(e) =>
                          setShop((s) => (s ? { ...s, description: e.target.value } : s))
                        }
                      />
                    </label>
                    <label>
                      WhatsApp number
                      <input
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        placeholder="0712 345 678 or +254712345678"
                        value={shop?.whatsappNumber || ""}
                        onChange={(e) =>
                          setShop((s) => (s ? { ...s, whatsappNumber: e.target.value } : s))
                        }
                      />
                      <small>
                        Customers use this number to contact your shop from the floating WhatsApp
                        button. Use a Kenyan mobile number.
                      </small>
                    </label>
                    <div className="seller-theme-picker">
                      <div className="seller-theme-picker-heading">
                        <strong>Store theme colour</strong>
                        <small>
                          Choose an accent colour for buttons, links and highlights. Your
                          storefront layout stays the same.
                        </small>
                      </div>
                      <div
                        className="seller-colour-options"
                        role="group"
                        aria-label="Store theme colour"
                      >
                        {storeAccentColors.map((color) => (
                          <button
                            type="button"
                            key={color.value}
                            title={color.name}
                            aria-label={color.name}
                            aria-pressed={(shop?.theme || "#e47a13") === color.value}
                            className={
                              "seller-colour-option " +
                              ((shop?.theme || "#e47a13") === color.value ? "selected" : "")
                            }
                            style={{ "--swatch": color.value } as any}
                            onClick={() =>
                              setShop((s) => (s ? { ...s, theme: color.value } : s))
                            }
                          >
                            <span />
                            <small>{color.name}</small>
                          </button>
                        ))}
                      </div>
                      <label className="seller-custom-colour">
                        Custom colour
                        <input
                          type="color"
                          value={
                            /^#[0-9a-f]{6}$/i.test(shop?.theme || "")
                              ? shop!.theme!
                              : "#e47a13"
                          }
                          onChange={(e) =>
                            setShop((s) => (s ? { ...s, theme: e.target.value } : s))
                          }
                        />
                        <code>{shop?.theme || "#e47a13"}</code>
                      </label>
                    </div>
                    <label>
                      Store logo
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          if (file.size > 5242880) {
                            setError("Choose a logo under 5 MB.");
                            return;
                          }
                          setError("");
                          try {
                            const media = await uploadSellerMedia(file, "branding", 512);
                            setShop((s) => (s ? { ...s, logoUrl: media } : s));
                          } catch (err: any) {
                            setError(err.message);
                          }
                        }}
                      />
                      <small>PNG, JPEG or WebP · automatically optimized</small>
                      {shop?.logoUrl && (
                        <img
                          className="seller-shop-logo-preview"
                          src={shop.logoUrl}
                          alt="Store logo preview"
                        />
                      )}
                    </label>
                    <label>
                      Shop slug
                      <input readOnly value={shop?.slug || ""} />
                      <small>
                        Your unique shop address. Contact support if you need to change the slug.
                      </small>
                    </label>
                    <label>
                      Public store link
                      <div className="seller-copy-field">
                        <input
                          readOnly
                          value={shop ? "https://" + shop.slug + ".dasmarket.co.ke" : ""}
                        />
                        <button type="button" onClick={copyStore}>
                          Copy
                        </button>
                      </div>
                    </label>
                    <button className="seller-primary-btn" disabled={saving}>
                      {saving ? "Saving…" : "Save settings"}
                    </button>
                  </form>
                </>
              )}
            </>
          )}
        </div>
      </section>

      <nav className="seller-mobile-bottom" aria-label="Seller shortcuts">
        {[
          { id: "overview" as SellerTabId, label: "Home", icon: LayoutDashboard },
          { id: "orders" as SellerTabId, label: "Orders", icon: ShoppingBag },
          { id: "products" as SellerTabId, label: "Products", icon: Package },
          { id: "reports" as SellerTabId, label: "Reports", icon: MessageCircle },
          { id: "account" as SellerTabId, label: "Account", icon: Store },
        ].map((x) => (
          <button
            type="button"
            key={x.id}
            className={tab === x.id ? "active" : ""}
            onClick={() => navigateSellerTab(x.id)}
          >
            <x.icon size={18} />
            <span>{x.label}</span>
          </button>
        ))}
      </nav>

      {shop?.whatsappNumber && (
        <a
          className="seller-whatsapp-float"
          href={`https://wa.me/${shop.whatsappNumber.replace(/\D/g, "")}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Chat with ${shop.name} on WhatsApp`}
        >
          <MessageCircle size={22} />
        </a>
      )}
    </main>
  );
}
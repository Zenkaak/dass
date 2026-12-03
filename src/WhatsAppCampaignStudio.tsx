import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  ImagePlus,
  MessageCircle,
  Sparkles,
  Tag,
} from "lucide-react";
import bfStatusMain from "./assets/images/bf_status_main_1796307850522.jpg";
import bfStatusTech from "./assets/images/bf_status_tech_1796307851419.jpg";
import bfStatusFashion from "./assets/images/bf_status_fashion_1796307851970.jpg";
import bfSquareDeals from "./assets/images/bf_square_deals_1796307852305.jpg";
import bfSquareHome from "./assets/images/bf_square_home_1796307852669.jpg";
import bfChannelBanner from "./assets/images/bf_channel_banner_1796307855799.jpg";
import waStatusLaunch from "./assets/images/wa_status_launch_1796307802110.jpg";
import waStatusFashion from "./assets/images/wa_status_fashion_1796307803568.jpg";
import waSquareDeals from "./assets/images/wa_square_deals_1796307804039.jpg";
import waChannelBanner from "./assets/images/wa_channel_banner_1796307806233.jpg";
import { storefrontCategories } from "./storefrontCatalog";
import "./styles.css";

export type CampaignProduct = {
  id: string;
  name: string;
  price: number;
  category?: string;
  parentCategory?: string;
  imageUrl?: string;
  images?: string[];
  sku?: string;
};

type PosterFormat = "all" | "black-friday" | "9:16" | "1:1" | "16:9";
type CanvasFormat = "9:16" | "1:1" | "16:9";
type CanvasThemeKey = "bf-obsidian-gold" | "bf-crimson-flash" | "royal-purple";

type ReadyPoster = {
  id: string;
  title: string;
  subtitle: string;
  format: "9:16" | "1:1" | "16:9";
  formatLabel: string;
  campaign: "black-friday" | "storefront";
  image: string;
  downloadName: string;
  targetPath: string;
  captionTemplate: (siteUrl: string, shopName: string, waPhone: string) => string;
};

function categorySlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function buildProductPath(product: CampaignProduct): string {
  const cat = String(product.category || "").trim();
  const pcat = String(product.parentCategory || "").trim();
  const parent = storefrontCategories.find(
    (c) =>
      c.name === cat ||
      c.subcategories.includes(cat) ||
      (pcat ? c.name === pcat || c.subcategories.includes(pcat) : false)
  );
  const first = parent
    ? categorySlug(parent.name)
    : pcat
      ? categorySlug(pcat)
      : cat && !/^\d/.test(cat)
        ? categorySlug(cat)
        : "products";
  const subLabel = cat && (!parent || cat !== parent.name) ? cat : "";
  const second =
    subLabel && !/^\d/.test(subLabel) ? categorySlug(subLabel).replace(/-/g, "") : "products";
  return `/${first}/${second}/${encodeURIComponent(String(product.sku || product.id))}`;
}

const READY_POSTERS: ReadyPoster[] = [
  {
    id: "bf-status-main",
    title: "Black Friday Mega Sale — WhatsApp Status",
    subtitle: "Full-screen 9:16 story flyer featuring phones, laptops, sneakers & watches.",
    format: "9:16",
    formatLabel: "9:16 WhatsApp Status",
    campaign: "black-friday",
    image: bfStatusMain,
    downloadName: "kingsley-black-friday-mega-sale-status.jpg",
    targetPath: "/",
    captionTemplate: (siteUrl, shopName, waPhone) =>
      `🔥 *BLACK FRIDAY IS LIVE AT ${shopName}!* 🔥\nUp to *50% OFF* Phones, Laptops, Fashion & Home Appliances.\n\n🛍️ Shop now: ${siteUrl}\n💳 Lipa na M-PESA | 🚚 Fast Delivery Across Kenya${waPhone ? `\n📲 WhatsApp Orders: ${waPhone}` : ""}`,
  },
  {
    id: "bf-status-tech",
    title: "Black Friday Tech & Phones — WhatsApp Status",
    subtitle: "High-contrast obsidian & gold showcase for smartphones, laptops & audio.",
    format: "9:16",
    formatLabel: "9:16 WhatsApp Status",
    campaign: "black-friday",
    image: bfStatusTech,
    downloadName: "kingsley-black-friday-tech-phones-status.jpg",
    targetPath: "/phones-and-tablets",
    captionTemplate: (siteUrl, shopName, waPhone) =>
      `📱 *BLACK FRIDAY TECH & PHONES DEALS — ${shopName}* 💻\nGrab smartphones, laptops, smartwatches & wireless audio at Black Friday prices before stock runs out!\n\n👉 Order here: ${siteUrl}/phones-and-tablets\n🚚 Countrywide delivery${waPhone ? ` | 💬 WhatsApp: ${waPhone}` : ""}`,
  },
  {
    id: "bf-status-fashion",
    title: "Black Friday Fashion & Style — WhatsApp Status",
    subtitle: "Editorial sneaker, watch, bag & eyewear drop for status updates.",
    format: "9:16",
    formatLabel: "9:16 WhatsApp Status",
    campaign: "black-friday",
    image: bfStatusFashion,
    downloadName: "kingsley-black-friday-fashion-status.jpg",
    targetPath: "/fashion",
    captionTemplate: (siteUrl, shopName) =>
      `👟⌚ *BLACK FRIDAY FASHION DROPS AT ${shopName}!*\nLuxury sneakers, watches, handbags & shades — limited Black Friday markdowns.\n\n🛒 Shop Fashion: ${siteUrl}/fashion\n✅ Pay safely online & track your delivery.`,
  },
  {
    id: "bf-square-deals",
    title: "Black Friday Flash Deals — Broadcast Card",
    subtitle: "Square 1:1 card built so WhatsApp groups & broadcasts never crop text.",
    format: "1:1",
    formatLabel: "1:1 Broadcast Square",
    campaign: "black-friday",
    image: bfSquareDeals,
    downloadName: "kingsley-black-friday-flash-deals-square.jpg",
    targetPath: "/collection/featured",
    captionTemplate: (siteUrl, shopName) =>
      `⚡ *BLACK FRIDAY FLASH DEALS LIVE!*\nSave up to 50% on verified electronics, accessories & footwear at *${shopName}*.\n\n🔗 Tap to view deals: ${siteUrl}/collection/featured\n💳 Lipa na M-PESA ready.`,
  },
  {
    id: "bf-square-home",
    title: "Black Friday Home & Appliances — Broadcast Card",
    subtitle: "Square 1:1 kitchen, 4K TV & home appliance promo for WhatsApp chats.",
    format: "1:1",
    formatLabel: "1:1 Broadcast Square",
    campaign: "black-friday",
    image: bfSquareHome,
    downloadName: "kingsley-black-friday-home-appliances-square.jpg",
    targetPath: "/home-appliances",
    captionTemplate: (siteUrl, shopName) =>
      `📺☕ *UPGRADE YOUR HOME THIS BLACK FRIDAY!*\n4K Smart TVs, air fryers, coffee makers & speakers at unbeatable prices on *${shopName}*.\n\n🛍️ Browse Home Deals: ${siteUrl}/home-appliances`,
  },
  {
    id: "bf-channel-banner",
    title: "Black Friday Channel & Profile Cover Banner",
    subtitle: "Widescreen 16:9 header for WhatsApp Business catalog, channels & link previews.",
    format: "16:9",
    formatLabel: "16:9 Channel Banner",
    campaign: "black-friday",
    image: bfChannelBanner,
    downloadName: "kingsley-black-friday-channel-banner.jpg",
    targetPath: "/",
    captionTemplate: (siteUrl, shopName) =>
      `🖤✨ *${shopName} — OFFICIAL BLACK FRIDAY SALE* ✨🖤\nElectronics • Phones • Fashion • Home Essentials\n\n👉 Visit our official store: ${siteUrl}`,
  },
  {
    id: "wa-status-launch",
    title: "Kingsley Signature Launch — WhatsApp Status",
    subtitle: "Royal purple & gold everyday store promo for WhatsApp Status.",
    format: "9:16",
    formatLabel: "9:16 WhatsApp Status",
    campaign: "storefront",
    image: waStatusLaunch,
    downloadName: "kingsley-signature-status.jpg",
    targetPath: "/",
    captionTemplate: (siteUrl, shopName) =>
      `👑 *Shop Smart with ${shopName}*\nQuality Phones, Electronics, Fashion & Home Essentials delivered across Kenya.\n\n🌐 Shop online: ${siteUrl}`,
  },
  {
    id: "wa-status-fashion",
    title: "Fresh Style Drops — WhatsApp Status",
    subtitle: "Bright luxury ivory & purple showcase for new fashion arrivals.",
    format: "9:16",
    formatLabel: "9:16 WhatsApp Status",
    campaign: "storefront",
    image: waStatusFashion,
    downloadName: "kingsley-style-drops-status.jpg",
    targetPath: "/fashion",
    captionTemplate: (siteUrl, shopName) =>
      `✨ *Fresh Style Drops at ${shopName}*\nSneakers, wristwatches, eyewear & bags ready for dispatch.\n\n🛍️ Explore Fashion: ${siteUrl}/fashion`,
  },
  {
    id: "wa-square-deals",
    title: "Flash Deals Live — Broadcast Card",
    subtitle: "Royal purple 1:1 broadcast flyer for everyday product offers.",
    format: "1:1",
    formatLabel: "1:1 Broadcast Square",
    campaign: "storefront",
    image: waSquareDeals,
    downloadName: "kingsley-flash-deals-square.jpg",
    targetPath: "/collection/featured",
    captionTemplate: (siteUrl, shopName) =>
      `⚡ *Flash Deals at ${shopName}*\nBest prices online in Kenya with Lipa na M-PESA.\n\n👉 Shop now: ${siteUrl}/collection/featured`,
  },
  {
    id: "wa-channel-banner",
    title: "Kingsley Official Store Cover Banner",
    subtitle: "Widescreen 16:9 brand banner for WhatsApp Business & social headers.",
    format: "16:9",
    formatLabel: "16:9 Channel Banner",
    campaign: "storefront",
    image: waChannelBanner,
    downloadName: "kingsley-official-cover-banner.jpg",
    targetPath: "/",
    captionTemplate: (siteUrl, shopName) =>
      `👑 *${shopName}* — Electronics, Phones, Fashion & Home Essentials.\n\n🛒 Shop online anytime at ${siteUrl}`,
  },
];

const CANVAS_DIMENSIONS: Record<CanvasFormat, { w: number; h: number; label: string }> = {
  "9:16": { w: 1080, h: 1920, label: "9:16 WhatsApp Status (1080×1920)" },
  "1:1": { w: 1080, h: 1080, label: "1:1 Broadcast Square (1080×1080)" },
  "16:9": { w: 1600, h: 900, label: "16:9 Channel Cover (1600×900)" },
};

const CANVAS_THEMES: Record<
  CanvasThemeKey,
  {
    label: string;
    bgTop: string;
    bgMid: string;
    bgBottom: string;
    accent: string;
    accentDark: string;
    badgeBg: string;
    badgeText: string;
    pillBg: string;
    pillText: string;
  }
> = {
  "bf-obsidian-gold": {
    label: "Black Friday Obsidian & Gold",
    bgTop: "#090714",
    bgMid: "#220c46",
    bgBottom: "#090714",
    accent: "#e5c158",
    accentDark: "#a67c1e",
    badgeBg: "#e5c158",
    badgeText: "#140b24",
    pillBg: "#ffffff",
    pillText: "#140b24",
  },
  "bf-crimson-flash": {
    label: "Black Friday Crimson Flash",
    bgTop: "#13060a",
    bgMid: "#5b0f22",
    bgBottom: "#0c0508",
    accent: "#fbbf24",
    accentDark: "#b45309",
    badgeBg: "#ef4444",
    badgeText: "#ffffff",
    pillBg: "#fbbf24",
    pillText: "#1c0905",
  },
  "royal-purple": {
    label: "Kingsley Royal Purple",
    bgTop: "#1e0b3d",
    bgMid: "#4c1d95",
    bgBottom: "#17092f",
    accent: "#f3cf6b",
    accentDark: "#b78823",
    badgeBg: "#f3cf6b",
    badgeText: "#1e0b3d",
    pillBg: "#ffffff",
    pillText: "#2e1065",
  },
};

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines && words.join(" ").length > lines.join(" ").length) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = last.length > 3 ? `${last.slice(0, -1)}…` : last;
  }
  return lines;
}

function loadCanvasImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    if (!src.startsWith("data:") && !src.startsWith("blob:") && !src.startsWith("/")) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export function WhatsAppCampaignStudio({
  shopName = "KINGSLEY COLLECTION",
  storeUrl = "https://blackhole.co.ke",
  whatsappNumber = "",
  logoUrl = "/kingsley-logo.jpg",
  products = [],
  standalone = false,
  onNotice,
}: {
  shopName?: string;
  storeUrl?: string;
  whatsappNumber?: string;
  logoUrl?: string;
  products?: CampaignProduct[];
  standalone?: boolean;
  onNotice?: (msg: string) => void;
}) {
  const cleanStoreUrl = (storeUrl || "https://blackhole.co.ke").replace(/\/+$/, "");
  const displayDomain = cleanStoreUrl.replace(/^https?:\/\//i, "");
  const displayShopName = (shopName || "KINGSLEY COLLECTION").trim();

  const [filter, setFilter] = useState<PosterFormat>("black-friday");
  const [copiedId, setCopiedId] = useState("");
  const [standaloneProducts, setStandaloneProducts] = useState<CampaignProduct[]>([]);

  const availableProducts = products.length > 0 ? products : standaloneProducts;

  useEffect(() => {
    if (products.length > 0) return;
    let alive = true;
    fetch("/api/storefront?slug=kingsley&limit=24", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!alive || !Array.isArray(data?.products)) return;
        setStandaloneProducts(data.products);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [products.length]);

  // Custom Black Friday poster maker state
  const [selectedProductId, setSelectedProductId] = useState<string>("");
  const [canvasFormat, setCanvasFormat] = useState<CanvasFormat>("9:16");
  const [themeKey, setThemeKey] = useState<CanvasThemeKey>("bf-obsidian-gold");
  const [badgeText, setBadgeText] = useState("BLACK FRIDAY");
  const [headline, setHeadline] = useState("BLACK FRIDAY MEGA DEAL");
  const [subtitle, setSubtitle] = useState("Phones • Electronics • Fashion • Home");
  const [salePrice, setSalePrice] = useState("14999");
  const [originalPrice, setOriginalPrice] = useState("24999");
  const [ctaUrl, setCtaUrl] = useState(cleanStoreUrl);
  const [uploadedPhotoUrl, setUploadedPhotoUrl] = useState("");
  const [remoteBlocked, setRemoteBlocked] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const selectedProduct = useMemo(
    () => availableProducts.find((p) => String(p.id) === selectedProductId) || null,
    [availableProducts, selectedProductId]
  );

  useEffect(() => {
    if (!selectedProduct) return;
    setHeadline(selectedProduct.name);
    setSubtitle(selectedProduct.category || "Black Friday Special • Limited Stock");
    const sale = Math.max(0, Math.round(Number(selectedProduct.price || 0)));
    setSalePrice(sale > 0 ? String(sale) : "9999");
    setOriginalPrice(sale > 0 ? String(Math.round((sale * 1.35) / 100) * 100) : "14900");
    setCtaUrl(`${cleanStoreUrl}${buildProductPath(selectedProduct)}`);
    setUploadedPhotoUrl("");
  }, [selectedProduct, cleanStoreUrl]);

  const discountPct = useMemo(() => {
    const sale = Number(salePrice) || 0;
    const orig = Number(originalPrice) || 0;
    if (sale <= 0 || orig <= sale) return 0;
    return Math.min(90, Math.round(((orig - sale) / orig) * 100));
  }, [salePrice, originalPrice]);

  const activePhotoSrc =
    uploadedPhotoUrl ||
    selectedProduct?.imageUrl ||
    (Array.isArray(selectedProduct?.images) ? selectedProduct.images[0] : "") ||
    "";

  // Draw live custom campaign poster on canvas
  useEffect(() => {
    let active = true;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dim = CANVAS_DIMENSIONS[canvasFormat];
    canvas.width = dim.w;
    canvas.height = dim.h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const theme = CANVAS_THEMES[themeKey];

    (async () => {
      const safeLogo = logoUrl && (logoUrl.startsWith("/") || logoUrl.startsWith("data:")) ? logoUrl : "/kingsley-logo.jpg";
      const [brandImg, prodImg] = await Promise.all([
        loadCanvasImage(safeLogo),
        activePhotoSrc ? loadCanvasImage(activePhotoSrc) : Promise.resolve(null),
      ]);
      if (!active) return;
      setRemoteBlocked(Boolean(activePhotoSrc && !prodImg));

      const W = dim.w;
      const H = dim.h;

      // Background gradient
      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, theme.bgTop);
      bg.addColorStop(0.52, theme.bgMid);
      bg.addColorStop(1, theme.bgBottom);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Subtle glow spotlight behind focal center
      const spot = ctx.createRadialGradient(W * 0.5, H * 0.54, 40, W * 0.5, H * 0.54, W * 0.55);
      spot.addColorStop(0, "rgba(229, 193, 88, 0.24)");
      spot.addColorStop(0.6, "rgba(124, 58, 237, 0.14)");
      spot.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = spot;
      ctx.fillRect(0, 0, W, H);

      // Gold outer border frame
      ctx.strokeStyle = "rgba(229, 193, 88, 0.42)";
      ctx.lineWidth = Math.max(3, Math.round(W * 0.004));
      const pad = Math.round(W * 0.04);
      drawRoundRect(ctx, pad, pad, W - pad * 2, H - pad * 2, 28);
      ctx.stroke();

      const saleNum = Number(salePrice) || 0;
      const origNum = Number(originalPrice) || 0;
      const safeHeadline = headline.trim() || "BLACK FRIDAY DEALS";
      const safeSubtitle = subtitle.trim() || "Fast Delivery Across Kenya";
      const safeCta = (ctaUrl.trim() || cleanStoreUrl).replace(/^https?:\/\//i, "");

      if (canvasFormat === "16:9") {
        // Left column brand & typography, Right column product showcase
        const leftX = 95;
        const leftMaxW = 760;
        let curY = 110;

        if (brandImg) {
          drawRoundRect(ctx, leftX, curY, 96, 96, 20);
          ctx.save();
          ctx.clip();
          ctx.drawImage(brandImg, leftX, curY, 96, 96);
          ctx.restore();
        }
        ctx.fillStyle = "#ffffff";
        ctx.font = "800 32px 'Plus Jakarta Sans', system-ui, sans-serif";
        ctx.fillText(displayShopName, leftX + (brandImg ? 118 : 0), curY + 58);

        curY += 140;
        // Badge
        const fullBadge = discountPct > 0 ? `${badgeText.toUpperCase()} • ${discountPct}% OFF` : badgeText.toUpperCase();
        ctx.font = "800 24px 'Plus Jakarta Sans', system-ui, sans-serif";
        const bw = Math.min(leftMaxW, ctx.measureText(fullBadge).width + 52);
        ctx.fillStyle = theme.badgeBg;
        drawRoundRect(ctx, leftX, curY, bw, 52, 26);
        ctx.fill();
        ctx.fillStyle = theme.badgeText;
        ctx.fillText(fullBadge, leftX + 26, curY + 35);

        curY += 90;
        ctx.fillStyle = "#ffffff";
        ctx.font = "800 56px 'Plus Jakarta Sans', system-ui, sans-serif";
        const hLines = wrapCanvasLines(ctx, safeHeadline, leftMaxW, 2);
        for (const line of hLines) {
          ctx.fillText(line, leftX, curY);
          curY += 68;
        }

        ctx.fillStyle = "rgba(255,255,255,0.82)";
        ctx.font = "600 26px 'Plus Jakarta Sans', system-ui, sans-serif";
        ctx.fillText(wrapCanvasLines(ctx, safeSubtitle, leftMaxW, 1)[0] || "", leftX, curY + 12);

        curY += 68;
        if (saleNum > 0) {
          ctx.fillStyle = theme.accent;
          ctx.font = "800 54px 'Plus Jakarta Sans', system-ui, sans-serif";
          const priceStr = `KES ${saleNum.toLocaleString("en-KE")}`;
          ctx.fillText(priceStr, leftX, curY);
          if (origNum > saleNum) {
            const pw = ctx.measureText(priceStr).width;
            ctx.fillStyle = "rgba(255,255,255,0.58)";
            ctx.font = "600 30px 'Plus Jakarta Sans', system-ui, sans-serif";
            const oldStr = `KES ${origNum.toLocaleString("en-KE")}`;
            ctx.fillText(oldStr, leftX + pw + 26, curY - 4);
            const ow = ctx.measureText(oldStr).width;
            ctx.strokeStyle = "rgba(255,255,255,0.7)";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(leftX + pw + 24, curY - 14);
            ctx.lineTo(leftX + pw + 28 + ow, curY - 14);
            ctx.stroke();
          }
        }

        // Bottom CTA pill
        const ctaY = H - 145;
        ctx.font = "800 28px 'Plus Jakarta Sans', system-ui, sans-serif";
        const ctaLabel = `Shop: ${safeCta}`;
        const ctaW = Math.min(leftMaxW, ctx.measureText(ctaLabel).width + 64);
        ctx.fillStyle = theme.pillBg;
        drawRoundRect(ctx, leftX, ctaY, ctaW, 66, 33);
        ctx.fill();
        ctx.fillStyle = theme.pillText;
        ctx.fillText(wrapCanvasLines(ctx, ctaLabel, ctaW - 44, 1)[0] || ctaLabel, leftX + 32, ctaY + 43);

        // Right showcase card
        const cardX = 940;
        const cardY = 120;
        const cardW = 550;
        const cardH = 660;
        ctx.fillStyle = "#ffffff";
        drawRoundRect(ctx, cardX, cardY, cardW, cardH, 32);
        ctx.fill();
        if (prodImg) {
          ctx.save();
          drawRoundRect(ctx, cardX + 20, cardY + 20, cardW - 40, cardH - 40, 22);
          ctx.clip();
          const scale = Math.min((cardW - 40) / prodImg.width, (cardH - 40) / prodImg.height);
          const dw = prodImg.width * scale;
          const dh = prodImg.height * scale;
          ctx.drawImage(prodImg, cardX + (cardW - dw) / 2, cardY + (cardH - dh) / 2, dw, dh);
          ctx.restore();
        } else {
          ctx.fillStyle = "#1e0b3d";
          ctx.font = "800 54px 'Plus Jakarta Sans', system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.fillText(discountPct > 0 ? `-${discountPct}%` : "DEAL", cardX + cardW / 2, cardY + cardH / 2 - 10);
          ctx.font = "700 28px 'Plus Jakarta Sans', system-ui, sans-serif";
          ctx.fillStyle = "#6d28d9";
          ctx.fillText("Lipa na M-PESA Ready", cardX + cardW / 2, cardY + cardH / 2 + 48);
          ctx.textAlign = "left";
        }
      } else {
        // Vertical 9:16 or Square 1:1 centered layout
        const isStatus = canvasFormat === "9:16";
        ctx.textAlign = "center";

        // Brand Logo + Name
        const logoSize = isStatus ? 136 : 96;
        const logoY = isStatus ? 105 : 70;
        if (brandImg) {
          drawRoundRect(ctx, W / 2 - logoSize / 2, logoY, logoSize, logoSize, 24);
          ctx.save();
          ctx.clip();
          ctx.drawImage(brandImg, W / 2 - logoSize / 2, logoY, logoSize, logoSize);
          ctx.restore();
        }
        ctx.fillStyle = "#ffffff";
        ctx.font = `800 ${isStatus ? 36 : 28}px 'Plus Jakarta Sans', system-ui, sans-serif`;
        ctx.fillText(displayShopName, W / 2, logoY + logoSize + (isStatus ? 52 : 38));

        // Campaign Badge
        const badgeY = logoY + logoSize + (isStatus ? 88 : 64);
        const fullBadge = discountPct > 0 ? `${badgeText.toUpperCase()} • ${discountPct}% OFF` : badgeText.toUpperCase();
        ctx.font = `800 ${isStatus ? 30 : 24}px 'Plus Jakarta Sans', system-ui, sans-serif`;
        const bw = Math.min(W - 140, ctx.measureText(fullBadge).width + 68);
        ctx.fillStyle = theme.badgeBg;
        drawRoundRect(ctx, W / 2 - bw / 2, badgeY, bw, isStatus ? 62 : 50, 32);
        ctx.fill();
        ctx.fillStyle = theme.badgeText;
        ctx.fillText(fullBadge, W / 2, badgeY + (isStatus ? 42 : 34));

        // Product Showcase Box
        const boxW = isStatus ? 760 : 540;
        const boxH = isStatus ? 720 : 410;
        const boxX = (W - boxW) / 2;
        const boxY = badgeY + (isStatus ? 102 : 76);

        ctx.fillStyle = prodImg ? "#ffffff" : "rgba(255, 255, 255, 0.08)";
        drawRoundRect(ctx, boxX, boxY, boxW, boxH, 34);
        ctx.fill();
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = 4;
        ctx.stroke();

        if (prodImg) {
          ctx.save();
          drawRoundRect(ctx, boxX + 20, boxY + 20, boxW - 40, boxH - 40, 24);
          ctx.clip();
          const scale = Math.min((boxW - 40) / prodImg.width, (boxH - 40) / prodImg.height);
          const dw = prodImg.width * scale;
          const dh = prodImg.height * scale;
          ctx.drawImage(prodImg, W / 2 - dw / 2, boxY + (boxH - dh) / 2, dw, dh);
          ctx.restore();
        } else {
          ctx.fillStyle = theme.accent;
          ctx.font = `900 ${isStatus ? 110 : 84}px 'Plus Jakarta Sans', system-ui, sans-serif`;
          ctx.fillText(discountPct > 0 ? `${discountPct}% OFF` : "BLACK FRIDAY", W / 2, boxY + boxH / 2 + 12);
          ctx.fillStyle = "rgba(255,255,255,0.88)";
          ctx.font = `700 ${isStatus ? 34 : 26}px 'Plus Jakarta Sans', system-ui, sans-serif`;
          ctx.fillText("Lipa na M-PESA • Fast Delivery Kenya", W / 2, boxY + boxH / 2 + 76);
        }

        // Headline & Price
        let textY = boxY + boxH + (isStatus ? 82 : 58);
        ctx.fillStyle = "#ffffff";
        ctx.font = `800 ${isStatus ? 50 : 38}px 'Plus Jakarta Sans', system-ui, sans-serif`;
        const lines = wrapCanvasLines(ctx, safeHeadline, W - 130, 2);
        for (const l of lines) {
          ctx.fillText(l, W / 2, textY);
          textY += isStatus ? 62 : 46;
        }

        ctx.fillStyle = "rgba(255,255,255,0.8)";
        ctx.font = `600 ${isStatus ? 30 : 22}px 'Plus Jakarta Sans', system-ui, sans-serif`;
        ctx.fillText(wrapCanvasLines(ctx, safeSubtitle, W - 150, 1)[0] || "", W / 2, textY + 6);
        textY += isStatus ? 68 : 48;

        if (saleNum > 0) {
          ctx.fillStyle = theme.accent;
          ctx.font = `900 ${isStatus ? 70 : 52}px 'Plus Jakarta Sans', system-ui, sans-serif`;
          ctx.fillText(`KES ${saleNum.toLocaleString("en-KE")}`, W / 2, textY);
          textY += isStatus ? 48 : 34;
          if (origNum > saleNum) {
            ctx.fillStyle = "rgba(255,255,255,0.58)";
            ctx.font = `600 ${isStatus ? 34 : 24}px 'Plus Jakarta Sans', system-ui, sans-serif`;
            const oldStr = `Was KES ${origNum.toLocaleString("en-KE")}`;
            ctx.fillText(oldStr, W / 2, textY);
            const ow = ctx.measureText(oldStr).width;
            ctx.strokeStyle = "rgba(255,255,255,0.68)";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(W / 2 - ow / 2, textY - 10);
            ctx.lineTo(W / 2 + ow / 2, textY - 10);
            ctx.stroke();
          }
        }

        // Bottom CTA pill linking to blackhole.co.ke
        const pillH = isStatus ? 92 : 66;
        const pillY = H - (isStatus ? 168 : 112);
        ctx.font = `800 ${isStatus ? 32 : 24}px 'Plus Jakarta Sans', system-ui, sans-serif`;
        const ctaText = `Shop Online: ${safeCta}`;
        const pillW = Math.min(W - 120, Math.max(isStatus ? 640 : 480, ctx.measureText(ctaText).width + 78));
        ctx.fillStyle = theme.pillBg;
        drawRoundRect(ctx, W / 2 - pillW / 2, pillY, pillW, pillH, pillH / 2);
        ctx.fill();
        ctx.fillStyle = theme.pillText;
        ctx.fillText(
          wrapCanvasLines(ctx, ctaText, pillW - 56, 1)[0] || ctaText,
          W / 2,
          pillY + (isStatus ? 58 : 42)
        );
        ctx.textAlign = "left";
      }
    })();

    return () => {
      active = false;
    };
  }, [
    canvasFormat,
    themeKey,
    badgeText,
    headline,
    subtitle,
    salePrice,
    originalPrice,
    discountPct,
    ctaUrl,
    activePhotoSrc,
    logoUrl,
    displayShopName,
    cleanStoreUrl,
  ]);

  const filteredPosters = READY_POSTERS.filter((item) => {
    if (filter === "all") return true;
    if (filter === "black-friday") return item.campaign === "black-friday";
    return item.format === filter;
  });

  function notify(msg: string) {
    if (onNotice) onNotice(msg);
  }

  async function copyText(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      notify("WhatsApp caption and blackhole.co.ke link copied.");
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? "" : prev)), 2200);
    } catch {
      notify("Copy ready: select and copy the caption text.");
    }
  }

  async function downloadReadyPoster(poster: ReadyPoster) {
    try {
      const resp = await fetch(poster.image);
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = poster.downloadName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
      notify(`Downloaded ${poster.downloadName}`);
    } catch {
      const a = document.createElement("a");
      a.href = poster.image;
      a.download = poster.downloadName;
      a.click();
    }
  }

  function downloadCustomCanvas() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const dataUrl = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      const slugName = (headline || "black-friday-deal")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 42);
      a.href = dataUrl;
      a.download = `kingsley-${slugName || "whatsapp-campaign"}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      notify("Custom Black Friday PNG downloaded.");
    } catch {
      notify("Upload a local product photo or clear the remote photo before downloading.");
    }
  }

  function handleLocalUpload(file: File | null) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setUploadedPhotoUrl(reader.result);
    };
    reader.readAsDataURL(file);
  }

  const customWhatsappMessage = useMemo(() => {
    const saleNum = Number(salePrice) || 0;
    const origNum = Number(originalPrice) || 0;
    const priceLine =
      saleNum > 0
        ? `💰 *Now KES ${saleNum.toLocaleString("en-KE")}*${origNum > saleNum ? ` ~(Was KES ${origNum.toLocaleString("en-KE")})~` : ""}${discountPct > 0 ? ` — *${discountPct}% OFF!*` : ""}`
        : "";
    return `🔥 *${badgeText.toUpperCase()} — ${displayShopName}* 🔥\n*${headline.trim() || "Black Friday Special"}*\n${priceLine ? priceLine + "\n" : ""}\n🛒 Order direct here: ${ctaUrl.trim() || cleanStoreUrl}\n💳 Lipa na M-PESA | 🚚 Fast Delivery Kenya`;
  }, [badgeText, displayShopName, headline, salePrice, originalPrice, discountPct, ctaUrl, cleanStoreUrl]);

  return (
    <div className={standalone ? "wa-studio-standalone" : "wa-studio-embedded"}>
      <div className="seller-page-heading">
        <div>
          <h2>WhatsApp Campaign Studio</h2>
          <p>
            Download ready-to-share Black Friday posters and custom product cards linking directly to{" "}
            <strong>{displayDomain}</strong>.
          </p>
        </div>
        <div className="wa-studio-head-actions">
          <a
            className="seller-secondary-btn"
            href={cleanStoreUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <ExternalLink size={14} /> Open {displayDomain}
          </a>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="wa-studio-filters" role="tablist" aria-label="Filter WhatsApp poster formats">
        {[
          { id: "black-friday", label: "Black Friday Pack (6)" },
          { id: "9:16", label: "9:16 WhatsApp Status" },
          { id: "1:1", label: "1:1 Broadcast Square" },
          { id: "16:9", label: "16:9 Cover Banner" },
          { id: "all", label: `All Posters (${READY_POSTERS.length})` },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={filter === item.id}
            className={filter === item.id ? "wa-filter-btn active" : "wa-filter-btn"}
            onClick={() => setFilter(item.id as PosterFormat)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Ready-made Black Friday & Storefront Campaign Grid */}
      <section className="wa-poster-grid" aria-label="Ready-made WhatsApp campaign images">
        {filteredPosters.map((poster) => {
          const targetFullUrl = `${cleanStoreUrl}${poster.targetPath === "/" ? "" : poster.targetPath}`;
          const waCaption = poster.captionTemplate(cleanStoreUrl, displayShopName, whatsappNumber);
          const waShareHref = `https://wa.me/?text=${encodeURIComponent(waCaption)}`;
          const isCopied = copiedId === poster.id;
          return (
            <article className="wa-poster-card" key={poster.id}>
              <div className={`wa-poster-media ratio-${poster.format.replace(":", "-")}`}>
                <img
                  src={poster.image}
                  alt={poster.title}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                />
                <span className="wa-poster-badge">{poster.formatLabel}</span>
              </div>
              <div className="wa-poster-body">
                <h3>{poster.title}</h3>
                <p>{poster.subtitle}</p>
                <div className="wa-poster-link-row">
                  <span>Links to:</span>
                  <a href={targetFullUrl} target="_blank" rel="noopener noreferrer">
                    {targetFullUrl.replace(/^https?:\/\//i, "")}
                  </a>
                </div>
                <div className="wa-poster-caption-box">{waCaption}</div>
                <div className="wa-poster-actions">
                  <button
                    type="button"
                    className="seller-primary-btn"
                    onClick={() => downloadReadyPoster(poster)}
                  >
                    <Download size={14} /> Download JPG
                  </button>
                  <button
                    type="button"
                    className="seller-secondary-btn"
                    onClick={() => copyText(poster.id, waCaption)}
                  >
                    {isCopied ? <Check size={14} /> : <Copy size={14} />}
                    {isCopied ? "Copied" : "Copy Caption"}
                  </button>
                  <a
                    className="wa-whatsapp-share-btn"
                    href={waShareHref}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <MessageCircle size={14} /> WhatsApp
                  </a>
                </div>
              </div>
            </article>
          );
        })}
      </section>

      {/* Custom Product & Black Friday Poster Generator */}
      <section className="wa-custom-builder" aria-label="Custom Black Friday product poster maker">
        <div className="wa-custom-header">
          <div>
            <h3>
              <Sparkles size={16} /> Custom Black Friday Product Poster Maker
            </h3>
            <p>
              Pick any product from your store or upload a photo to export a high-resolution PNG with
              pricing, discount badge, and a direct link to {displayDomain}.
            </p>
          </div>
        </div>

        <div className="wa-custom-grid">
          <div className="wa-custom-controls">
            {availableProducts.length > 0 && (
              <label>
                Load product from your store
                <select
                  value={selectedProductId}
                  onChange={(e) => setSelectedProductId(e.target.value)}
                >
                  <option value="">Custom Black Friday headline (no product selected)</option>
                  {availableProducts.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.name} — KES {Number(p.price || 0).toLocaleString("en-KE")}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="wa-control-row-2">
              <label>
                Poster size
                <select
                  value={canvasFormat}
                  onChange={(e) => setCanvasFormat(e.target.value as CanvasFormat)}
                >
                  {Object.entries(CANVAS_DIMENSIONS).map(([key, info]) => (
                    <option key={key} value={key}>
                      {info.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Color theme
                <select
                  value={themeKey}
                  onChange={(e) => setThemeKey(e.target.value as CanvasThemeKey)}
                >
                  {Object.entries(CANVAS_THEMES).map(([key, info]) => (
                    <option key={key} value={key}>
                      {info.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="wa-control-row-2">
              <label>
                Top badge
                <input
                  value={badgeText}
                  maxLength={32}
                  onChange={(e) => setBadgeText(e.target.value)}
                  placeholder="BLACK FRIDAY"
                />
              </label>
              <label>
                Category / Sub-line
                <input
                  value={subtitle}
                  maxLength={70}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder="Phones • Fashion • Home"
                />
              </label>
            </div>

            <label>
              Headline / Product Title
              <input
                value={headline}
                maxLength={85}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder="Samsung Galaxy / Black Friday Deal"
              />
            </label>

            <div className="wa-control-row-2">
              <label>
                Offer Price (KES)
                <input
                  type="number"
                  min={0}
                  value={salePrice}
                  onChange={(e) => setSalePrice(e.target.value)}
                />
              </label>
              <label>
                Original Price (KES)
                <input
                  type="number"
                  min={0}
                  value={originalPrice}
                  onChange={(e) => setOriginalPrice(e.target.value)}
                />
              </label>
            </div>

            <label>
              Destination Link on Poster &amp; Caption
              <input
                value={ctaUrl}
                onChange={(e) => setCtaUrl(e.target.value)}
                placeholder="https://blackhole.co.ke"
              />
            </label>

            <div className="wa-upload-row">
              <label className="wa-upload-btn">
                <ImagePlus size={15} /> Upload product photo
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => handleLocalUpload(e.target.files?.[0] || null)}
                />
              </label>
              {uploadedPhotoUrl && (
                <button
                  type="button"
                  className="seller-secondary-btn"
                  onClick={() => setUploadedPhotoUrl("")}
                >
                  Clear photo
                </button>
              )}
              {discountPct > 0 && (
                <span className="wa-discount-note">
                  <Tag size={13} /> Auto-calculated: {discountPct}% OFF
                </span>
              )}
            </div>

            {remoteBlocked && (
              <p className="wa-cors-note">
                External product image blocked browser canvas export — upload a local photo above or
                download this clean typographic discount card directly.
              </p>
            )}

            <div className="wa-poster-caption-box">{customWhatsappMessage}</div>

            <div className="wa-poster-actions">
              <button
                type="button"
                className="seller-primary-btn"
                onClick={downloadCustomCanvas}
              >
                <Download size={15} /> Download PNG Poster
              </button>
              <button
                type="button"
                className="seller-secondary-btn"
                onClick={() => copyText("custom-poster", customWhatsappMessage)}
              >
                {copiedId === "custom-poster" ? <Check size={14} /> : <Copy size={14} />}
                {copiedId === "custom-poster" ? "Copied" : "Copy Message + Link"}
              </button>
              <a
                className="wa-whatsapp-share-btn"
                href={`https://wa.me/?text=${encodeURIComponent(customWhatsappMessage)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle size={14} /> Open WhatsApp
              </a>
            </div>
          </div>

          <div className="wa-custom-preview-pane">
            <canvas
              ref={canvasRef}
              className={`wa-preview-canvas format-${canvasFormat.replace(":", "-")}`}
            />
          </div>
        </div>
      </section>
    </div>
  );
}

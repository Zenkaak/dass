import { useEffect, useMemo, useRef, useState } from "react";
import { strToU8, zipSync } from "fflate";
import {
  Archive,
  Check,
  Copy,
  Download,
  ExternalLink,
  ImagePlus,
  Layers,
  MessageCircle,
  RefreshCw,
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
  description?: string;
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

type FivePackSlot = {
  productId: string;
  title: string;
  priceText: string;
  description: string;
  link: string;
  imageSrc: string;
};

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

function cleanShortDesc(raw?: string): string {
  const cleaned = String(raw || "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/•/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "Verified quality with Lipa na M-PESA checkout and fast countrywide delivery.";
  if (cleaned.length <= 115) return cleaned;
  const cut = cleaned.slice(0, 115);
  const space = cut.lastIndexOf(" ");
  return (space > 60 ? cut.slice(0, space) : cut) + "...";
}

function defaultFiveBlackFridaySlots(siteUrl: string): FivePackSlot[] {
  return [
    {
      productId: "",
      title: "Black Friday Mega Deals (Up to 50% Off)",
      priceText: "Up to 50% OFF",
      description:
        "Save big sitewide on verified electronics, phones, fashion & home essentials across Kenya.",
      link: siteUrl,
      imageSrc: bfStatusMain,
    },
    {
      productId: "",
      title: "Smartphones, Laptops & Audio Deals",
      priceText: "Black Friday Tech",
      description:
        "Flagship smartphones, sleek ultrabooks, smartwatches & wireless headphones at markdown prices.",
      link: `${siteUrl}/phones-and-tablets`,
      imageSrc: bfStatusTech,
    },
    {
      productId: "",
      title: "Fashion, Sneakers & Luxury Watches",
      priceText: "Fresh Drops",
      description:
        "Trendy leather sneakers, gold chronograph watches, designer shades & crossbody bags.",
      link: `${siteUrl}/fashion`,
      imageSrc: bfStatusFashion,
    },
    {
      productId: "",
      title: "Featured Black Friday Flash Picks",
      priceText: "Limited Stock",
      description:
        "Curated top-rated bestsellers ready for instant M-PESA checkout before stock runs out.",
      link: `${siteUrl}/collection/featured`,
      imageSrc: bfSquareDeals,
    },
    {
      productId: "",
      title: "Home Appliances & 4K Smart TVs",
      priceText: "Home Upgrades",
      description:
        "Upgrade your space with 4K Smart TVs, air fryers, espresso makers & home audio systems.",
      link: `${siteUrl}/home-appliances`,
      imageSrc: bfSquareHome,
    },
  ];
}

const NUMBER_BADGES = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣"];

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

async function renderNumberedSlotCardPng(
  slot: FivePackSlot,
  slotNumber: number,
  shopName: string,
  logoUrl: string,
  siteUrl: string
): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1080;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new Uint8Array();

  const safeLogo = logoUrl && (logoUrl.startsWith("/") || logoUrl.startsWith("data:")) ? logoUrl : "/kingsley-logo.jpg";
  const [brandImg, slotImg] = await Promise.all([
    loadCanvasImage(safeLogo),
    loadCanvasImage(slot.imageSrc),
  ]);

  const bg = ctx.createLinearGradient(0, 0, 1080, 1080);
  bg.addColorStop(0, "#090714");
  bg.addColorStop(0.55, "#220c46");
  bg.addColorStop(1, "#090714");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1080, 1080);

  ctx.strokeStyle = "rgba(229, 193, 88, 0.45)";
  ctx.lineWidth = 4;
  drawRoundRect(ctx, 36, 36, 1008, 1008, 28);
  ctx.stroke();

  // Top Header: Number Badge + Logo + Shop Name
  ctx.fillStyle = "#e5c158";
  drawRoundRect(ctx, 72, 68, 92, 64, 16);
  ctx.fill();
  ctx.fillStyle = "#140b24";
  ctx.font = "900 34px 'Plus Jakarta Sans', system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(`#${slotNumber}`, 118, 112);

  if (brandImg) {
    drawRoundRect(ctx, 184, 68, 64, 64, 14);
    ctx.save();
    ctx.clip();
    ctx.drawImage(brandImg, 184, 68, 64, 64);
    ctx.restore();
  }

  ctx.textAlign = "left";
  ctx.fillStyle = "#ffffff";
  ctx.font = "800 26px 'Plus Jakarta Sans', system-ui, sans-serif";
  ctx.fillText(shopName, brandImg ? 266 : 186, 109);

  // Center Image Frame
  ctx.fillStyle = slotImg ? "#ffffff" : "rgba(255,255,255,0.08)";
  drawRoundRect(ctx, 120, 160, 840, 520, 26);
  ctx.fill();
  ctx.strokeStyle = "#e5c158";
  ctx.lineWidth = 3;
  ctx.stroke();

  if (slotImg) {
    ctx.save();
    drawRoundRect(ctx, 134, 174, 812, 492, 18);
    ctx.clip();
    const scale = Math.min(812 / slotImg.width, 492 / slotImg.height);
    const dw = slotImg.width * scale;
    const dh = slotImg.height * scale;
    ctx.drawImage(slotImg, 134 + (812 - dw) / 2, 174 + (492 - dh) / 2, dw, dh);
    ctx.restore();
  } else {
    ctx.textAlign = "center";
    ctx.fillStyle = "#e5c158";
    ctx.font = "900 62px 'Plus Jakarta Sans', system-ui, sans-serif";
    ctx.fillText(`DEAL #${slotNumber}`, 540, 405);
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    ctx.font = "600 28px 'Plus Jakarta Sans', system-ui, sans-serif";
    ctx.fillText("BLACK FRIDAY SPECIAL", 540, 460);
  }

  // Title, Price & Link Footer
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = "800 36px 'Plus Jakarta Sans', system-ui, sans-serif";
  const tLines = wrapCanvasLines(ctx, slot.title || `Black Friday Pick #${slotNumber}`, 920, 2);
  let y = 740;
  for (const l of tLines) {
    ctx.fillText(l, 540, y);
    y += 44;
  }

  if (slot.priceText.trim()) {
    ctx.fillStyle = "#e5c158";
    ctx.font = "900 42px 'Plus Jakarta Sans', system-ui, sans-serif";
    ctx.fillText(slot.priceText.trim(), 540, y + 18);
  }

  const cleanLink = (slot.link || siteUrl).replace(/^https?:\/\//i, "");
  ctx.fillStyle = "#ffffff";
  drawRoundRect(ctx, 150, 926, 780, 66, 33);
  ctx.fill();
  ctx.fillStyle = "#140b24";
  ctx.font = "800 24px 'Plus Jakarta Sans', system-ui, sans-serif";
  ctx.fillText(
    wrapCanvasLines(ctx, `Order #${slotNumber}: ${cleanLink}`, 730, 1)[0] || cleanLink,
    540,
    968
  );
  ctx.textAlign = "left";

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return new Uint8Array();
  return new Uint8Array(await blob.arrayBuffer());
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

  // -------------------------------------------------------
  // SECTION A: 5-Image Pack + 1 Combined Message Template
  // -------------------------------------------------------
  const [fiveSlots, setFiveSlots] = useState<FivePackSlot[]>(() =>
    defaultFiveBlackFridaySlots(cleanStoreUrl)
  );
  const [fivePackHeading, setFivePackHeading] = useState(
    `🖤🔥 *${displayShopName} — BLACK FRIDAY TOP 5 DEALS* 🔥🖤`
  );
  const [fivePackCustomMessage, setFivePackCustomMessage] = useState("");
  const [zippingPack, setZippingPack] = useState(false);
  const collageCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const generatedFiveMessage = useMemo(() => {
    const itemsBlock = fiveSlots
      .map((slot, idx) => {
        const numBadge = NUMBER_BADGES[idx] || `${idx + 1}.`;
        const pricePart = slot.priceText.trim() ? ` — ${slot.priceText.trim()}` : "";
        const descPart = slot.description.trim() ? `\n${slot.description.trim()}` : "";
        const linkPart = slot.link.trim() || cleanStoreUrl;
        return `*${numBadge} ${slot.title.trim() || `Deal #${idx + 1}`}${pricePart}*${descPart}\n👉 Order now: ${linkPart}`;
      })
      .join("\n\n");

    const waLine = whatsappNumber.trim() ? `\n📲 WhatsApp Orders: ${whatsappNumber.trim()}` : "";
    return `${fivePackHeading}\n\n${itemsBlock}\n\n💳 *Lipa na M-PESA* | 🚚 *Fast Delivery Kenya*\n🛍️ All Deals: ${cleanStoreUrl}${waLine}`;
  }, [fiveSlots, fivePackHeading, cleanStoreUrl, whatsappNumber]);

  const activeFiveMessage = fivePackCustomMessage || generatedFiveMessage;

  function updateFiveSlot(index: number, patch: Partial<FivePackSlot>) {
    setFivePackCustomMessage("");
    setFiveSlots((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    );
  }

  function applyFiveSlotProduct(index: number, productId: string) {
    if (!productId) {
      const defaults = defaultFiveBlackFridaySlots(cleanStoreUrl);
      updateFiveSlot(index, defaults[index] || defaults[0]);
      return;
    }
    const found = availableProducts.find((p) => String(p.id) === productId);
    if (!found) return;
    const img = found.imageUrl || (Array.isArray(found.images) ? found.images[0] : "") || "";
    updateFiveSlot(index, {
      productId: String(found.id),
      title: found.name,
      priceText: Number(found.price) > 0 ? `KES ${Number(found.price).toLocaleString("en-KE")}` : "Black Friday Deal",
      description: cleanShortDesc(found.description),
      link: `${cleanStoreUrl}${buildProductPath(found)}`,
      imageSrc: img,
    });
  }

  function autoPickFiveProducts() {
    if (availableProducts.length === 0) {
      notify("No store products loaded yet — showing Black Friday category presets.");
      return;
    }
    const picked = availableProducts.slice(0, 5);
    setFivePackCustomMessage("");
    setFiveSlots((prev) =>
      prev.map((slot, idx) => {
        const found = picked[idx];
        if (!found) return slot;
        const img = found.imageUrl || (Array.isArray(found.images) ? found.images[0] : "") || slot.imageSrc;
        return {
          productId: String(found.id),
          title: found.name,
          priceText: Number(found.price) > 0 ? `KES ${Number(found.price).toLocaleString("en-KE")}` : "Black Friday Deal",
          description: cleanShortDesc(found.description),
          link: `${cleanStoreUrl}${buildProductPath(found)}`,
          imageSrc: img,
        };
      })
    );
    notify("Loaded 5 store products with descriptions & blackhole.co.ke links.");
  }

  function resetBlackFridayPresets() {
    setFivePackCustomMessage("");
    setFiveSlots(defaultFiveBlackFridaySlots(cleanStoreUrl));
    notify("Loaded 5 Black Friday category images + links.");
  }

  function handleSlotUpload(index: number, file: File | null) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        updateFiveSlot(index, { imageSrc: reader.result });
      }
    };
    reader.readAsDataURL(file);
  }

  // Render Combined 5-in-1 Showcase Collage on Canvas (1080x1350)
  useEffect(() => {
    let alive = true;
    const canvas = collageCanvasRef.current;
    if (!canvas) return;
    canvas.width = 1080;
    canvas.height = 1350;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    (async () => {
      const safeLogo = logoUrl && (logoUrl.startsWith("/") || logoUrl.startsWith("data:")) ? logoUrl : "/kingsley-logo.jpg";
      const [brandImg, ...slotImgs] = await Promise.all([
        loadCanvasImage(safeLogo),
        ...fiveSlots.map((s) => loadCanvasImage(s.imageSrc)),
      ]);
      if (!alive) return;

      const W = 1080;
      const H = 1350;

      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, "#090714");
      bg.addColorStop(0.5, "#230d48");
      bg.addColorStop(1, "#090714");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      ctx.strokeStyle = "rgba(229, 193, 88, 0.4)";
      ctx.lineWidth = 4;
      drawRoundRect(ctx, 26, 26, W - 52, H - 52, 26);
      ctx.stroke();

      // Header
      if (brandImg) {
        drawRoundRect(ctx, 56, 52, 74, 74, 16);
        ctx.save();
        ctx.clip();
        ctx.drawImage(brandImg, 56, 52, 74, 74);
        ctx.restore();
      }
      ctx.fillStyle = "#e5c158";
      ctx.font = "900 38px 'Plus Jakarta Sans', system-ui, sans-serif";
      ctx.fillText("BLACK FRIDAY TOP 5", brandImg ? 148 : 56, 92);
      ctx.fillStyle = "#ffffff";
      ctx.font = "700 22px 'Plus Jakarta Sans', system-ui, sans-serif";
      ctx.fillText(`${displayShopName} • Pick #1–#5 below`, brandImg ? 148 : 56, 124);

      // Draw 5 tiles: #1 wide hero (y=152..530), then #2,#3,#4,#5 in 2x2 grid below
      const tiles = [
        { x: 56, y: 156, w: 968, h: 374 },
        { x: 56, y: 550, w: 474, h: 320 },
        { x: 550, y: 550, w: 474, h: 320 },
        { x: 56, y: 890, w: 474, h: 320 },
        { x: 550, y: 890, w: 474, h: 320 },
      ];

      tiles.forEach((tile, i) => {
        const slot = fiveSlots[i];
        const img = slotImgs[i];
        const isHero = i === 0;

        ctx.fillStyle = "#140b26";
        drawRoundRect(ctx, tile.x, tile.y, tile.w, tile.h, 20);
        ctx.fill();
        ctx.strokeStyle = "rgba(229, 193, 88, 0.55)";
        ctx.lineWidth = 2.5;
        ctx.stroke();

        // Image area
        const imgPad = 10;
        const capH = isHero ? 88 : 82;
        const imgW = tile.w - imgPad * 2;
        const imgH = tile.h - capH - imgPad;

        if (img) {
          ctx.save();
          drawRoundRect(ctx, tile.x + imgPad, tile.y + imgPad, imgW, imgH, 14);
          ctx.clip();
          const scale = Math.max(imgW / img.width, imgH / img.height);
          const dw = img.width * scale;
          const dh = img.height * scale;
          ctx.drawImage(
            img,
            tile.x + imgPad + (imgW - dw) / 2,
            tile.y + imgPad + (imgH - dh) / 2,
            dw,
            dh
          );
          ctx.restore();
        } else {
          ctx.fillStyle = "rgba(255,255,255,0.08)";
          drawRoundRect(ctx, tile.x + imgPad, tile.y + imgPad, imgW, imgH, 14);
          ctx.fill();
          ctx.fillStyle = "#e5c158";
          ctx.font = "900 44px 'Plus Jakarta Sans', system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.fillText(`#${i + 1}`, tile.x + tile.w / 2, tile.y + imgH / 2 + 16);
          ctx.textAlign = "left";
        }

        // Number badge (#1..#5)
        ctx.fillStyle = "#e5c158";
        drawRoundRect(ctx, tile.x + 20, tile.y + 20, 56, 40, 12);
        ctx.fill();
        ctx.fillStyle = "#140b24";
        ctx.font = "900 24px 'Plus Jakarta Sans', system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(`#${i + 1}`, tile.x + 48, tile.y + 49);
        ctx.textAlign = "left";

        // Tile Footer Title + Price
        const textBaseY = tile.y + tile.h - capH + 30;
        ctx.fillStyle = "#ffffff";
        ctx.font = `700 ${isHero ? 24 : 20}px 'Plus Jakarta Sans', system-ui, sans-serif`;
        ctx.fillText(
          wrapCanvasLines(ctx, slot.title || `Item #${i + 1}`, tile.w - 36, 1)[0] || "",
          tile.x + 18,
          textBaseY
        );
        ctx.fillStyle = "#e5c158";
        ctx.font = `800 ${isHero ? 22 : 19}px 'Plus Jakarta Sans', system-ui, sans-serif`;
        ctx.fillText(
          wrapCanvasLines(ctx, slot.priceText || "Black Friday Deal", tile.w - 36, 1)[0] || "",
          tile.x + 18,
          textBaseY + 32
        );
      });

      // Bottom Store CTA Bar
      ctx.fillStyle = "#ffffff";
      drawRoundRect(ctx, 56, 1236, 968, 64, 32);
      ctx.fill();
      ctx.fillStyle = "#140b24";
      ctx.font = "800 25px 'Plus Jakarta Sans', system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(
        `See links #1–#5 below in message • Shop all at ${displayDomain}`,
        W / 2,
        1277
      );
      ctx.textAlign = "left";
    })();

    return () => {
      alive = false;
    };
  }, [fiveSlots, logoUrl, displayShopName, displayDomain]);

  function downloadFiveCollage() {
    const canvas = collageCanvasRef.current;
    if (!canvas) return;
    try {
      const url = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = url;
      a.download = "kingsley-black-friday-5-in-1-collage.png";
      document.body.appendChild(a);
      a.click();
      a.remove();
      notify("Downloaded 5-in-1 Black Friday collage PNG.");
    } catch {
      notify("Replace remote blocked photos with local uploads or preset posters before exporting.");
    }
  }

  async function downloadSingleSlotImage(index: number) {
    const slot = fiveSlots[index];
    if (!slot) return;
    const isSameOrigin = slot.imageSrc.startsWith("/") || slot.imageSrc.startsWith("data:") || slot.imageSrc.startsWith("blob:");
    if (isSameOrigin && !slot.productId) {
      try {
        const resp = await fetch(slot.imageSrc);
        const blob = await resp.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `kingsley-deal-${index + 1}.jpg`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        notify(`Downloaded image #${index + 1}.`);
        return;
      } catch {
        // fallback to numbered PNG render
      }
    }
    const bytes = await renderNumberedSlotCardPng(slot, index + 1, displayShopName, logoUrl, cleanStoreUrl);
    if (!bytes.length) return;
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: "image/png" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kingsley-deal-${index + 1}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    notify(`Downloaded image #${index + 1}.`);
  }

  async function downloadAllFivePackZip() {
    setZippingPack(true);
    try {
      const entries: Record<string, Uint8Array> = {
        "whatsapp-message.txt": strToU8(activeFiveMessage),
      };
      for (let i = 0; i < fiveSlots.length; i++) {
        const slot = fiveSlots[i];
        const safeSlug = (slot.title || `deal-${i + 1}`)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
          .slice(0, 28);
        const isSameOrigin =
          slot.imageSrc.startsWith("/") ||
          slot.imageSrc.startsWith("data:") ||
          slot.imageSrc.startsWith("blob:");
        if (isSameOrigin && !slot.productId) {
          const resp = await fetch(slot.imageSrc);
          entries[`${i + 1}-${safeSlug || `deal-${i + 1}`}.jpg`] = new Uint8Array(
            await resp.arrayBuffer()
          );
        } else {
          entries[`${i + 1}-${safeSlug || `deal-${i + 1}`}.png`] = await renderNumberedSlotCardPng(
            slot,
            i + 1,
            displayShopName,
            logoUrl,
            cleanStoreUrl
          );
        }
      }
      const zipped = zipSync(entries, { level: 0 });
      const blob = new Blob([zipped.buffer as ArrayBuffer], { type: "application/zip" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "kingsley-whatsapp-5-image-pack.zip";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify("Downloaded ZIP with all 5 images + WhatsApp message text.");
    } catch {
      notify("Could not build ZIP — download individual images or the 5-in-1 collage.");
    } finally {
      setZippingPack(false);
    }
  }

  // -------------------------------------------------------
  // SECTION C: Custom Single Product Black Friday Poster Maker
  // -------------------------------------------------------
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

      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, theme.bgTop);
      bg.addColorStop(0.52, theme.bgMid);
      bg.addColorStop(1, theme.bgBottom);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      const spot = ctx.createRadialGradient(W * 0.5, H * 0.54, 40, W * 0.5, H * 0.54, W * 0.55);
      spot.addColorStop(0, "rgba(229, 193, 88, 0.24)");
      spot.addColorStop(0.6, "rgba(124, 58, 237, 0.14)");
      spot.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = spot;
      ctx.fillRect(0, 0, W, H);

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

        const ctaY = H - 145;
        ctx.font = "800 28px 'Plus Jakarta Sans', system-ui, sans-serif";
        const ctaLabel = `Shop: ${safeCta}`;
        const ctaW = Math.min(leftMaxW, ctx.measureText(ctaLabel).width + 64);
        ctx.fillStyle = theme.pillBg;
        drawRoundRect(ctx, leftX, ctaY, ctaW, 66, 33);
        ctx.fill();
        ctx.fillStyle = theme.pillText;
        ctx.fillText(wrapCanvasLines(ctx, ctaLabel, ctaW - 44, 1)[0] || ctaLabel, leftX + 32, ctaY + 43);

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
        const isStatus = canvasFormat === "9:16";
        ctx.textAlign = "center";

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

        const badgeY = logoY + logoSize + (isStatus ? 88 : 64);
        const fullBadge = discountPct > 0 ? `${badgeText.toUpperCase()} • ${discountPct}% OFF` : badgeText.toUpperCase();
        ctx.font = `800 ${isStatus ? 30 : 24}px 'Plus Jakarta Sans', system-ui, sans-serif`;
        const bw = Math.min(W - 140, ctx.measureText(fullBadge).width + 68);
        ctx.fillStyle = theme.badgeBg;
        drawRoundRect(ctx, W / 2 - bw / 2, badgeY, bw, isStatus ? 62 : 50, 32);
        ctx.fill();
        ctx.fillStyle = theme.badgeText;
        ctx.fillText(fullBadge, W / 2, badgeY + (isStatus ? 42 : 34));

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
            Send 5-image multi-product broadcasts in one WhatsApp message, or download single Black
            Friday posters linking directly to <strong>{displayDomain}</strong>.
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

      {/* SECTION 1: 5-IMAGE + 1-MESSAGE TEMPLATE */}
      <section className="wa-fivepack-card" aria-label="5-Image multi-product WhatsApp campaign template">
        <div className="wa-fivepack-head">
          <div>
            <h3>
              <Layers size={17} /> 5-Image + 1-Message Campaign Template
            </h3>
            <p>
              Pair 5 numbered deal images (or one 5-in-1 collage image) with one unified WhatsApp
              message containing every description and clickable <strong>{displayDomain}</strong>{" "}
              link.
            </p>
          </div>
          <div className="wa-fivepack-presets">
            <button type="button" className="seller-secondary-btn" onClick={resetBlackFridayPresets}>
              <RefreshCw size={14} /> 5 Black Friday Posters
            </button>
            {availableProducts.length > 0 && (
              <button type="button" className="seller-primary-btn" onClick={autoPickFiveProducts}>
                <Sparkles size={14} /> Auto-Load 5 Store Products
              </button>
            )}
          </div>
        </div>

        <div className="wa-fivepack-layout">
          <div className="wa-fivepack-slots">
            {fiveSlots.map((slot, idx) => (
              <div className="wa-slot-row" key={idx}>
                <div className="wa-slot-thumb">
                  <img
                    src={slot.imageSrc || "/kingsley-logo.jpg"}
                    alt={`Deal #${idx + 1}`}
                    referrerPolicy="no-referrer"
                  />
                  <span>#{idx + 1}</span>
                </div>
                <div className="wa-slot-fields">
                  <div className="wa-slot-top-row">
                    {availableProducts.length > 0 && (
                      <select
                        aria-label={`Select store product for slot ${idx + 1}`}
                        value={slot.productId}
                        onChange={(e) => applyFiveSlotProduct(idx, e.target.value)}
                      >
                        <option value="">Preset Black Friday Poster #{idx + 1}</option>
                        {availableProducts.map((p) => (
                          <option key={p.id} value={String(p.id)}>
                            {p.name} — KES {Number(p.price || 0).toLocaleString("en-KE")}
                          </option>
                        ))}
                      </select>
                    )}
                    <label className="wa-slot-mini-upload">
                      <ImagePlus size={13} /> Photo
                      <input
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={(e) => handleSlotUpload(idx, e.target.files?.[0] || null)}
                      />
                    </label>
                    <button
                      type="button"
                      className="wa-slot-dl-btn"
                      onClick={() => downloadSingleSlotImage(idx)}
                      title={`Download image #${idx + 1}`}
                    >
                      <Download size={13} /> #{idx + 1}
                    </button>
                  </div>
                  <div className="wa-control-row-2">
                    <input
                      value={slot.title}
                      onChange={(e) => updateFiveSlot(idx, { title: e.target.value })}
                      placeholder={`Item #${idx + 1} title`}
                    />
                    <input
                      value={slot.priceText}
                      onChange={(e) => updateFiveSlot(idx, { priceText: e.target.value })}
                      placeholder="Price or offer (e.g. KES 4,500)"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={slot.description}
                    onChange={(e) => updateFiveSlot(idx, { description: e.target.value })}
                    placeholder={`Short description for item #${idx + 1}`}
                  />
                  <input
                    value={slot.link}
                    onChange={(e) => updateFiveSlot(idx, { link: e.target.value })}
                    placeholder={`${cleanStoreUrl}/...`}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="wa-fivepack-output">
            <div className="wa-collage-wrap">
              <canvas ref={collageCanvasRef} className="wa-collage-canvas" />
            </div>

            <div className="wa-fivepack-msg-box">
              <label>
                Combined WhatsApp Message (All 5 Descriptions + 5 Links)
                <input
                  value={fivePackHeading}
                  onChange={(e) => {
                    setFivePackCustomMessage("");
                    setFivePackHeading(e.target.value);
                  }}
                  placeholder="Campaign header line"
                />
              </label>
              <textarea
                rows={12}
                value={activeFiveMessage}
                onChange={(e) => setFivePackCustomMessage(e.target.value)}
              />
            </div>

            <div className="wa-poster-actions">
              <button
                type="button"
                className="seller-primary-btn"
                disabled={zippingPack}
                onClick={downloadAllFivePackZip}
              >
                <Archive size={14} /> {zippingPack ? "Packaging…" : "Download 5 Images + Message (.ZIP)"}
              </button>
              <button type="button" className="seller-secondary-btn" onClick={downloadFiveCollage}>
                <Download size={14} /> 5-in-1 Collage PNG
              </button>
              <button
                type="button"
                className="seller-secondary-btn"
                onClick={() => copyText("five-pack-msg", activeFiveMessage)}
              >
                {copiedId === "five-pack-msg" ? <Check size={14} /> : <Copy size={14} />}
                {copiedId === "five-pack-msg" ? "Copied" : "Copy 1-Message Text"}
              </button>
              <a
                className="wa-whatsapp-share-btn"
                href={`https://wa.me/?text=${encodeURIComponent(activeFiveMessage)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle size={14} /> Send on WhatsApp
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 2: SINGLE READY-MADE POSTERS */}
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

      {/* SECTION 3: CUSTOM SINGLE PRODUCT BLACK FRIDAY POSTER MAKER */}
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

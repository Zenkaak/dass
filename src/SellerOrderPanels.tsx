import { useState } from "react";
import {
  ArrowLeft,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  CreditCard,
  Download,
  Info,
  MapPin,
  MessageCircle,
  Package,
  Paperclip,
  Phone,
  Plus,
  Printer,
  Send,
  ShoppingBag,
  Truck,
  UserRound,
  Zap,
} from "lucide-react";

const money = (n: number) =>
  "KES " + Number(n || 0).toLocaleString("en-KE", { maximumFractionDigits: 0 });

export function SellerOrderPage({
  order,
  orderNumber,
  shop,
  payoutForm,
  paymentPromptPhone,
  paymentPrompting,
  paymentPromptMessage,
  orderChatMessages,
  paymentPromptMethod,
  onPaymentMethodChange,
  onBack,
  onOpenMessages,
  onPhoneChange,
  onPrompt,
  onStatusChange,
  onDeliveryStatusChange,
}: {
  order: any;
  orderNumber: string;
  shop: any;
  payoutForm: any;
  paymentPromptPhone: string;
  paymentPromptMethod: string;
  onPaymentMethodChange: (v: string) => void;
  paymentPrompting: boolean;
  paymentPromptMessage: string;
  orderChatMessages: any[];
  onBack: () => void;
  onOpenMessages: () => void;
  onPhoneChange: (v: string) => void;
  onPrompt: () => void;
  onStatusChange: (v: string) => void;
  onDeliveryStatusChange: (v: string) => void;
}) {
  const [printMode, setPrintMode] = useState<"receipt" | "packing">("receipt");

  if (!order) {
    return (
      <div className="seller-order-route">
        <div className="seller-order-route-top">
          <button type="button" className="seller-secondary-btn" onClick={onBack}>
            <ArrowLeft size={15} /> Back to orders
          </button>
          <span>Seller orders</span>
        </div>
        <section className="seller-order-not-found">
          <span>Order not found</span>
          <h2>We couldn&apos;t find this order</h2>
          <p>
            The order number <strong>{orderNumber}</strong> may be incorrect, or the order may no longer
            be available in this store.
          </p>
          <button type="button" className="seller-primary-btn" onClick={onBack}>
            Return to orders
          </button>
        </section>
      </div>
    );
  }

  const paymentState = String(order.payment_status || "unknown").toLowerCase();
  const orderState = String(order.status || "pending").toLowerCase();
  const deliveryState = String(order.delivery_status || "pending_delivery").toLowerCase();
  const paid = ["succeeded", "success", "paid"].includes(paymentState);
  const deliveryLabel =
    deliveryState === "in_transit"
      ? "In transit"
      : deliveryState === "delivered"
      ? "Delivered"
      : "Pending delivery";
  const paymentMethod = paymentPromptMethod === "paybill" ? "PayBill" : "Till / Buy Goods";
  const canUseTill = !!(
    payoutForm.tillPartyB ||
    (payoutForm.defaultPayoutMethod === "till" && payoutForm.partyB)
  );
  const canUsePaybill = !!(payoutForm.paybillPartyB && payoutForm.accountReference);
  const placedAt = new Date(order.created_at);
  const updatedAt = order.updated_at ? new Date(order.updated_at) : null;

  const triggerPrint = (mode: "receipt" | "packing") => {
    setPrintMode(mode);
    window.requestAnimationFrame(() => {
      window.setTimeout(() => window.print(), 40);
    });
  };

  return (
    <div className="seller-order-route">
      <div className="seller-order-route-top">
        <button type="button" className="seller-secondary-btn" onClick={onBack}>
          <ArrowLeft size={15} /> Back to orders
        </button>
        <div className="seller-order-print-actions">
          <button
            type="button"
            className="seller-secondary-btn seller-order-print"
            onClick={() => triggerPrint("packing")}
          >
            <Package size={15} /> <span>Packing slip</span>
          </button>
          <button
            type="button"
            className="seller-primary-btn seller-order-print"
            onClick={() => triggerPrint("receipt")}
          >
            <Printer size={15} /> <span>Print receipt</span>
          </button>
        </div>
      </div>

      <article className="seller-order-approved" data-print-mode={printMode}>
        <header className="seller-print-header">
          <div className="seller-print-brand">
            {shop?.logoUrl && <img src={shop.logoUrl} alt="" />}
            <div>
              <strong>{shop?.name || "DASMARKET Store"}</strong>
              <span>
                {[shop?.contactPhone || shop?.whatsappNumber, shop?.contactEmail]
                  .filter(Boolean)
                  .join(" · ") || "DASMARKET Verified Merchant"}
              </span>
            </div>
          </div>
          <div className="seller-print-doc">
            <strong>{printMode === "packing" ? "PACKING SLIP" : "ORDER RECEIPT"}</strong>
            <span>Order #{order.order_number}</span>
            <small>
              {placedAt.toLocaleDateString("en-KE", {
                day: "2-digit",
                month: "short",
                year: "numeric",
              })}
            </small>
          </div>
        </header>

        <section className="seller-order-hero">
          <div className="seller-order-hero-left">
            <div className="seller-order-hero-icon">
              {paid ? <Check size={20} /> : <ShoppingBag size={20} />}
            </div>
            <div className="seller-order-hero-main">
              <h2>Order #{order.order_number}</h2>
              <p>
                <Calendar size={14} />{" "}
                {placedAt.toLocaleDateString("en-KE", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                })}{" "}
                ·{" "}
                {placedAt.toLocaleTimeString("en-KE", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </p>
            </div>
          </div>
          <div className="seller-order-hero-right">
            <span className={"seller-order-payment-pill " + (paid ? "is-paid" : "is-unpaid")}>
              {paid ? (
                <>
                  <Check size={14} /> Payment: Successful
                </>
              ) : paymentState === "cancelled" ? (
                "Payment: Cancelled"
              ) : paymentState === "failed" ? (
                "Payment: Failed"
              ) : (
                "Payment: Awaiting"
              )}
            </span>
            <div className="seller-order-amount">
              <strong className="sd-num">{money(order.total)}</strong>
              <span>Total amount</span>
            </div>
          </div>
        </section>

        <section className="seller-order-customer-payment">
          <div className="seller-order-customer">
            <span className="seller-order-round-icon">
              <UserRound size={17} />
            </span>
            <div>
              <small>Customer</small>
              <strong>{order.customer_name || "Customer"}</strong>
              <a href={"tel:" + String(order.customer_phone || "").replace(/[^+0-9]/g, "")}>
                <Phone size={13} /> {order.customer_phone || "Phone not provided"}
              </a>
            </div>
          </div>
          <div className="seller-order-mpesa">
            <span className="seller-order-round-icon">
              <CreditCard size={17} />
            </span>
            <div>
              <small>Payment Method</small>
              <strong>M-PESA</strong>
              <small>Transaction:</small>
              <b className="seller-order-receipt">
                {order.provider_receipt || "Awaiting M-PESA receipt"}
              </b>
            </div>
          </div>
        </section>

        <section className="seller-order-state-row">
          <div className="seller-order-fulfilment-pill">
            <Truck size={15} /> <span>Fulfilment: {deliveryLabel}</span>
          </div>
          <label className="seller-order-status-pill">
            <Check size={15} /> <span>Order Status:</span>
            <select
              aria-label="Order status"
              value={order.status || "pending"}
              onChange={(e) => onStatusChange(e.target.value)}
            >
              <option value="pending">Pending</option>
              <option value="confirmed">Confirmed</option>
              <option value="processing">Processing</option>
              <option value="fulfilled">Fulfilled</option>
              <option value="cancelled">Cancelled</option>
            </select>
            <ChevronDown size={15} />
          </label>
        </section>

        <section className="seller-order-items seller-order-approved-items">
          <div className="seller-order-approved-section-head">
            <span>
              <Package size={16} />
            </span>
            <h3>Order Items</h3>
          </div>
          <div className="seller-order-approved-items-body">
            <div className="seller-order-approved-table-head">
              <span>Product</span>
              <span>Qty</span>
              <span className="seller-print-price-col">Unit Price</span>
              <span className="seller-print-price-col">Total</span>
            </div>
            {(order.items || []).map((item: any, i: number) => (
              <div className="seller-order-approved-item" key={i}>
                <div className="seller-order-item-name">
                  {item.imageUrl || item.image_url ? (
                    <img src={item.imageUrl || item.image_url} alt="" />
                  ) : (
                    <span className="seller-order-product-placeholder">
                      <Package size={18} />
                    </span>
                  )}
                  <div>
                    <strong>{item.name}</strong>
                    <small>{item.sku ? "SKU: " + item.sku : "Product / Service"}</small>
                  </div>
                </div>
                <strong className="sd-num">{item.quantity}</strong>
                <strong className="sd-num seller-print-price-col">
                  {money(Number(item.unitPrice || 0) / 100)}
                </strong>
                <strong className="sd-num seller-print-price-col">
                  {money(Number(item.lineTotal || 0) / 100)}
                </strong>
              </div>
            ))}
            <div className="seller-order-approved-total seller-print-price-col">
              <strong>Order Total:</strong>
              <strong className="sd-num">{money(order.total)}</strong>
            </div>
          </div>
        </section>

        <section className="seller-delivery-card seller-order-approved-delivery">
          <div className="seller-order-approved-section-head seller-order-delivery-head">
            <span>
              <MapPin size={16} />
            </span>
            <div>
              <h3>Delivery Information</h3>
              <p>Original delivery instructions submitted by the buyer at checkout.</p>
            </div>
          </div>
          <div className="seller-order-delivery-destination">
            <div>
              <small>Delivery method</small>
              <strong>
                {order.delivery_method === "pickup" ? "Pickup / collection" : "Home delivery"}
              </strong>
            </div>
            {order.delivery_method === "pickup" ? (
              <div>
                <small>Preferred pickup station / area</small>
                <strong>{order.pickup_station || "Not provided"}</strong>
              </div>
            ) : (
              <>
                <div>
                  <small>County</small>
                  <strong>{order.delivery_county || "Not provided"}</strong>
                </div>
                <div>
                  <small>Sub-county</small>
                  <strong>{order.delivery_sub_county || "Not provided"}</strong>
                </div>
                <div>
                  <small>Estate / area</small>
                  <strong>{order.delivery_estate || "Not provided"}</strong>
                </div>
                <div className="wide">
                  <small>Physical delivery address</small>
                  <strong>{order.delivery_address || "Not provided"}</strong>
                </div>
                <div className="wide">
                  <small>Directions / landmarks</small>
                  <strong>{order.delivery_directions || "No extra directions provided"}</strong>
                </div>
              </>
            )}
          </div>
        </section>

        <section className="seller-delivery-card seller-order-approved-delivery">
          <div className="seller-order-approved-section-head seller-order-delivery-head">
            <span>
              <Truck size={16} />
            </span>
            <div>
              <h3>Delivery Status</h3>
              <p>Update delivery status to keep the buyer informed.</p>
            </div>
          </div>
          <div className="seller-delivery-progress">
            <span className="active">
              <Clock size={14} />
              <b>Pending Delivery</b>
            </span>
            <i className={["in_transit", "delivered"].includes(deliveryState) ? "active" : ""} />
            <span className={["in_transit", "delivered"].includes(deliveryState) ? "active" : ""}>
              <Truck size={14} />
              <b>In Transit</b>
            </span>
            <i className={deliveryState === "delivered" ? "active" : ""} />
            <span className={deliveryState === "delivered" ? "active" : ""}>
              <Check size={14} />
              <b>Delivered</b>
            </span>
          </div>
          <label>
            Update delivery status
            <select
              aria-label="Update delivery status"
              value={deliveryState}
              onChange={(e) => onDeliveryStatusChange(e.target.value)}
            >
              <option value="pending_delivery">Pending delivery</option>
              <option value="in_transit">In transit</option>
              <option value="delivered">Delivered</option>
            </select>
          </label>
        </section>

        <section className="seller-order-prompt seller-order-approved-prompt">
          <div className="seller-order-approved-section-head">
            <span>
              <Zap size={16} />
            </span>
            <div>
              <h3>Request Customer Payment</h3>
              <p>Send an STK Push to the customer for {money(order.total)}.</p>
            </div>
          </div>
          <div className="seller-order-phone-field">
            <span className="seller-order-phone-icon">
              <Phone size={15} />
            </span>
            <div className="seller-order-phone-copy">
              <small>Customer M-PESA number</small>
              <div className="seller-order-phone-input">
                <span className="seller-order-country-code">+254</span>
                <input
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel-national"
                  value={paymentPromptPhone.replace(/^\+?254/, "").replace(/^0/, "")}
                  onChange={(e) =>
                    onPhoneChange("+254" + e.target.value.replace(/\D/g, "").slice(0, 9))
                  }
                  placeholder="7XX XXX XXX"
                  aria-label="Customer M-PESA phone number"
                />
              </div>
            </div>
          </div>
          <div
            className="seller-order-method-picker"
            role="group"
            aria-label="Choose M-PESA payment method"
          >
            <button
              type="button"
              className={paymentPromptMethod === "till" ? "selected" : ""}
              disabled={!canUseTill}
              onClick={() => onPaymentMethodChange("till")}
            >
              <span className="seller-order-method-radio" />
              <span>
                <strong>Till / Buy Goods</strong>
                <small>{canUseTill ? "CustomerBuyGoodsOnline" : "Till not configured"}</small>
              </span>
            </button>
            <button
              type="button"
              className={paymentPromptMethod === "paybill" ? "selected" : ""}
              disabled={!canUsePaybill}
              onClick={() => onPaymentMethodChange("paybill")}
            >
              <span className="seller-order-method-radio" />
              <span>
                <strong>PayBill</strong>
                <small>
                  {canUsePaybill ? "CustomerPayBillOnline" : "PayBill not configured"}
                </small>
              </span>
            </button>
          </div>
          <p className="seller-order-daraja-note">
            <Info size={14} /> {paymentMethod} uses its matching saved Daraja credentials and payout
            destination.
          </p>
          <button
            className="seller-order-send-prompt"
            type="button"
            disabled={paymentPrompting || paid}
            onClick={onPrompt}
          >
            {paymentPrompting ? (
              "Sending payment prompt…"
            ) : paid ? (
              "Payment received"
            ) : (
              <>
                <Send size={15} /> Send Payment Prompt
              </>
            )}
          </button>
          {paymentPromptMessage && (
            <p className="seller-order-prompt-message" role="status">
              {paymentPromptMessage}
            </p>
          )}
          {order.payment_message && ["failed", "cancelled"].includes(paymentState) && (
            <p className="seller-order-prompt-message">{order.payment_message}</p>
          )}
        </section>

        <button type="button" className="seller-order-messages-link" onClick={onOpenMessages}>
          <span className="seller-order-messages-icon">
            <MessageCircle size={21} />
          </span>
          <span className="seller-order-messages-copy">
            <strong>Order Messages</strong>
            <small>Private conversation with your customer</small>
          </span>
          <span
            className="seller-order-message-count sd-num"
            aria-label={orderChatMessages.length + " messages"}
          >
            {orderChatMessages.length}
          </span>
          <ChevronRight size={19} />
        </button>

        <section className="seller-order-timeline">
          <div className="seller-order-approved-section-head">
            <span>
              <Clock size={16} />
            </span>
            <h3>Order Timeline</h3>
          </div>
          <ol>
            <li className="done">
              <i>
                <Check size={12} />
              </i>
              <div>
                <small>{placedAt.toLocaleString("en-KE")}</small>
                <strong>Order placed · {money(order.total)}</strong>
              </div>
            </li>
            {paid && (
              <li className="done">
                <i>
                  <Check size={12} />
                </i>
                <div>
                  <small>{updatedAt?.toLocaleString("en-KE") || "Payment verified"}</small>
                  <strong>
                    Payment received
                    {order.provider_receipt ? " · " + order.provider_receipt : ""}
                  </strong>
                </div>
              </li>
            )}
            <li
              className={["confirmed", "processing", "fulfilled"].includes(orderState) ? "done" : ""}
            >
              <i>
                {["confirmed", "processing", "fulfilled"].includes(orderState) ? (
                  <Check size={12} />
                ) : (
                  <Clock size={12} />
                )}
              </i>
              <div>
                <small>{updatedAt?.toLocaleString("en-KE") || "Awaiting update"}</small>
                <strong>
                  {orderState === "confirmed"
                    ? "Order confirmed"
                    : orderState === "processing"
                    ? "Order processing"
                    : orderState === "fulfilled"
                    ? "Order fulfilled"
                    : orderState === "cancelled"
                    ? "Order cancelled"
                    : "Awaiting fulfilment"}
                </strong>
              </div>
            </li>
            {deliveryState !== "pending_delivery" && (
              <li className="done">
                <i>
                  <Check size={12} />
                </i>
                <div>
                  <small>
                    {order.delivery_updated_at
                      ? new Date(order.delivery_updated_at).toLocaleString("en-KE")
                      : "Updated"}
                  </small>
                  <strong>
                    Delivery {deliveryState === "in_transit" ? "in transit" : "completed"}
                  </strong>
                </div>
              </li>
            )}
          </ol>
        </section>

        <section className="seller-print-signoff" aria-hidden="true">
          <div>
            <span>Packed by</span>
            <i />
          </div>
          <div>
            <span>Dispatched date</span>
            <i />
          </div>
          <div>
            <span>Customer signature</span>
            <i />
          </div>
        </section>
      </article>

      <footer className="seller-order-route-footer">
        <span>{shop?.name || "Your store"} · DASMARKET Seller Workspace</span>
        <span>Order information is private to your merchant account.</span>
      </footer>
    </div>
  );
}

export function SellerOrderMessages({
  order,
  orderNumber,
  shop,
  messages,
  attachments,
  draft,
  sending,
  error,
  onBack,
  onDraftChange,
  onSubmit,
  onUpload,
  onDownload,
}: {
  order: any;
  orderNumber: string;
  shop: any;
  messages: any[];
  attachments: any[];
  draft: string;
  sending: boolean;
  error: string;
  onBack: () => void;
  onDraftChange: (v: string) => void;
  onSubmit: (e: any) => void;
  onUpload: (file?: File) => void;
  onDownload: (id: string) => void;
}) {
  return (
    <div className="seller-order-messages-page">
      <div className="seller-order-messages-top">
        <button type="button" className="seller-secondary-btn" onClick={onBack}>
          <ArrowLeft size={15} /> Back to order
        </button>
        <span>Order messages</span>
      </div>
      <section className="seller-order-messages-panel">
        <header>
          <span className="seller-order-messages-icon">
            <MessageCircle size={22} />
          </span>
          <div>
            <span>Private order conversation</span>
            <h2>{order?.customer_name || "Customer"}</h2>
            <p>
              Order #{orderNumber} · {shop?.name || "Your store"}
            </p>
          </div>
          <b>Live</b>
        </header>
        <div className="seller-order-messages-feed">
          {messages.map((m: any) => (
            <article
              key={m.id}
              className={"seller-chat-message " + (m.sender_type === "merchant" ? "mine" : "theirs")}
            >
              <span>{m.sender_type === "merchant" ? "Your store" : "Customer"}</span>
              <p>{m.message}</p>
              <small>
                {new Date(m.created_at).toLocaleString("en-KE", {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </small>
            </article>
          ))}
          {!messages.length && !error && (
            <div className="seller-order-messages-empty">
              <MessageCircle size={30} />
              <strong>No messages yet</strong>
              <p>Send a message to start the conversation with your customer.</p>
            </div>
          )}
        </div>
        {attachments?.length > 0 && (
          <div className="chat-attachments">
            <strong>Shared files</strong>
            {attachments.map((a: any) => (
              <button type="button" key={a.id} onClick={() => onDownload(a.id)}>
                <Paperclip size={14} /> {a.file_name} ·{" "}
                {(Number(a.size_bytes) / 1024 / 1024).toFixed(2)} MB <Download size={14} />
              </button>
            ))}
          </div>
        )}
        {error && <p className="seller-order-prompt-message">{error}</p>}
        <form className="seller-order-messages-compose" onSubmit={onSubmit}>
          <input
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            maxLength={2000}
            placeholder="Write a message to your customer…"
            aria-label="Message"
          />
          <button type="submit" disabled={sending || !draft.trim()}>
            {sending ? (
              "Sending…"
            ) : (
              <>
                <Send size={17} /> Send
              </>
            )}
          </button>
        </form>
        <label className="chat-file-upload">
          <Plus size={15} /> Attach file{" "}
          <input
            type="file"
            accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.jpg,.jpeg,.png,.webp"
            onChange={(e) => {
              onUpload(e.target.files?.[0]);
              e.currentTarget.value = "";
            }}
          />
          <small>PDF, Office, TXT or image · max 10 MB</small>
        </label>
      </section>
    </div>
  );
}

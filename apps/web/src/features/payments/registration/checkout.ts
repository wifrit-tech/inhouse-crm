const SCRIPT = "https://checkout.razorpay.com/v1/checkout.js";

interface CheckoutWindow { open: () => void; close: () => void; on: (event: string, listener: () => void) => void }
type CheckoutConstructor = new (options: Record<string, unknown>) => CheckoutWindow;
const loaded = () => (window as unknown as { Razorpay?: CheckoutConstructor }).Razorpay;

let loading: Promise<CheckoutConstructor> | null = null;
/** Loaded only when a student pays, so no other page contacts Razorpay. */
const loadCheckout = () => {
  loading ??= new Promise<CheckoutConstructor>((resolve, reject) => {
    const existing = loaded();
    if (existing) return resolve(existing);
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.onload = () => {
      const checkout = loaded();
      if (checkout) resolve(checkout);
      else reject(new Error("The payment window could not be opened."));
    };
    script.onerror = () => reject(new Error("The payment window could not be opened. Check your internet connection and try again."));
    document.body.appendChild(script);
  }).catch((error: unknown) => {
    // The next click may try again.
    loading = null;
    throw error;
  });
  return loading;
};

/**
 * Opens Razorpay's window and waits until it is over. Whatever it reports only tells the screen to ask our server,
 * which reads the real result from Razorpay.
 */
export const openCheckout = async (checkout: { key: string; orderId: string; amount: number; timeout: number }, name: string) => {
  const Razorpay = await loadCheckout();
  return new Promise<"done" | "failed" | "closed">((resolve) => {
    const payment = new Razorpay({
      key: checkout.key,
      order_id: checkout.orderId,
      amount: checkout.amount,
      currency: "INR",
      name,
      description: "Registration fee",
      timeout: checkout.timeout,
      // Our own buttons offer the next try, so that every try is on record.
      retry: { enabled: false },
      handler: () => resolve("done"),
      modal: { ondismiss: () => resolve("closed") },
    });
    payment.on("payment.failed", () => {
      resolve("failed");
      payment.close();
    });
    payment.open();
  });
};

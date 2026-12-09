# KKEOPI Order Status Notifications

Enter your chosen passcode on the browser you ordered from, open the receipt’s **Track live** link, or scan its QR. On another browser (or after clearing cookies), use the passcode with the full checkout mobile number, or the checkout email if no valid Philippine mobile was supplied. If you provided neither, use the private link or QR. Older 32-character receipt codes still work. The tracker never shows your name, address, phone number, or order items.

## Updates And Alerts

- A manual lookup exchanges the passcode for an opaque link token. Only that token is sent on subsequent five-second polls. The tracker pauses in the background, resumes when visible, honors `Retry-After`, and stops once the order is completed or cancelled.
- The first successful lookup sets the current status without an alert. A status change shows a dismissible in-page alert. Repeated results don't duplicate alerts, and switching codes clears the previous order's alerts.
- Audio and browser notifications are optional. Denying browser permission does not disable the page's alerts. Background push when the page is closed is not supported.
- Ready for pickup and out for delivery updates ring a two-strike counter bell. Progress updates chime, completion plays a rising chime, and cancellation sounds a low double buzz. Interact with the tracker to enable browser audio; turning sound on previews the bell.
- Updates vibrate phones whose browser supports vibration. A separate vibration toggle appears on supported devices. Every update also briefly shakes its alert card; reduced-motion settings disable the shake while keeping the emphasized border and message. Vibration and audio may be restricted by the device or browser.
- Status progresses from **Received** to **Preparing** to **Ready for pickup** or **Out for delivery**, then **Completed**. Staff can also cancel an active order.

## Privacy And Testing

The API stores keyed digests scoped to a first-party HttpOnly device cookie and, when available, checkout contact. Short codes are never looked up globally or put in links. Manual guesses have a separate, lower rate limit than private-link polling. Keep the link and QR private: either shows the order’s progress. Only authenticated staff can list and update orders through the staff API.

To test locally without sending real orders, run `node scripts/test-order-ui.mjs` for update and notification behavior and `node scripts/test-private-orders.mjs` for checkout and lookup permissions. See [Deployment Notes](./README.md#08--deployment-notes) for the required migration, Vercel environment variables, and staff setup.

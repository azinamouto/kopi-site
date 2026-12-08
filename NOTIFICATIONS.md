# KKEOPI Order Status Notifications

Open the receipt's **Track live** link, scan its QR, or enter the receipt code on the tracker. Keep the code and QR private: either grants access to that order's status. The tracker never shows the customer's name, address, phone number, or order items.

## Updates And Alerts

- The tracker sends the selected code to the same-origin tracking API about every five seconds while visible. It pauses in the background, resumes when visible, honors `Retry-After`, and stops once the order is completed or cancelled.
- The first successful lookup sets the current status without an alert. A status change shows a dismissible in-page alert. Repeated results don't duplicate alerts, and switching codes clears the previous order's alerts.
- Audio and browser notifications are optional. Denying browser permission does not disable the page's alerts. Background push when the page is closed is not supported.
- Status progresses from **Received** to **Preparing** to **Ready for pickup** or **Out for delivery**, then **Completed**. Staff can also cancel an active order.

## Privacy And Testing

The API hashes the random receipt code and fetches only the matching order's status, fulfillment method, and order time. Public order database access and order WebSocket broadcasts are disabled by design. Only authenticated staff can list and update orders through the staff API.

To test locally without sending real orders, run `node scripts/test-order-ui.mjs` for update and notification behavior and `node scripts/test-private-orders.mjs` for checkout and lookup permissions. See [Deployment Notes](./README.md#08--deployment-notes) for the required migration, Vercel environment variables, and staff setup.

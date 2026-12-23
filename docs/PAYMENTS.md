# Payments Setup

`PAYMENT_PROVIDER` in `apps/api/.env` decides how customers pay.

| Value      | What happens                                                                          |
| ---------- | ------------------------------------------------------------------------------------- |
| `none`     | Default. Customers can browse and fill a cart, but not order.                         |
| `test`     | A pretend payment page. No money moves and no keys are needed. Refused in production. |
| `razorpay` | Razorpay's payment window.                                                            |

Restart the API after changing any of these settings.

## Use Razorpay test mode

1. Create an account at [razorpay.com](https://razorpay.com/) and switch the dashboard to **Test Mode**.
2. Create an API key in the dashboard's settings. The secret is shown only once.
3. Put both values in `apps/api/.env`:

   ```sh
   PAYMENT_PROVIDER=razorpay
   RAZORPAY_KEY_ID=rzp_test_your-key
   RAZORPAY_KEY_SECRET=your-secret
   ```

4. Place an order and pay with the [test details Razorpay publishes](https://razorpay.com/docs/payments/payments/test-card-details/). Then cancel it and check the refund in the dashboard.
5. For a partial refund, place another order, open it in the admin app and choose **Ask for a refund**. An Owner/Admin approves it under **Tickets**, **Refund requests**.

Outside production the API refuses live keys, because they move real money. Never put a secret in `.env.example`, code, an issue or a chat.

## Payment messages (webhooks)

Razorpay cannot reach a computer running locally. There, the browser result and a check every few minutes confirm payments instead, so this part is needed only on a server.

1. In the Razorpay dashboard, add a webhook with the address `https://your-api-address/api/v1/webhooks/razorpay`.
2. Choose a long random secret and set the same value as `RAZORPAY_WEBHOOK_SECRET`. Production requires it.
3. Select these events: `payment.captured`, `payment.failed`, `order.paid`, `refund.processed` and `refund.failed`.

## How a payment is confirmed

The browser result, the webhook and the background check all call `PaymentsService.settle`. It asks Razorpay which payments it really received and compares the amount. Running it again changes nothing, so repeated messages are harmless.

If money arrives after an order expired, the order is confirmed when its place is still free. Otherwise the money is returned automatically.

## When something looks wrong

| What you see                         | What to do                                                                                        |
| ------------------------------------ | ------------------------------------------------------------------------------------------------- |
| "Refund delayed" on an order         | Read the reason on the same page. Too little balance at Razorpay is common. It retries by itself. |
| Paid, but still "Awaiting payment"   | Wait a few minutes, then check that background jobs started in the API log.                       |
| "Payment is not available right now" | Check the keys. The API log names the reason without showing them.                                |
| "Ordering is not open yet"           | `PAYMENT_PROVIDER` is `none` or missing.                                                          |

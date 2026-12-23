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

6. Add money under **Account**, **Balance**, then ask for part of it back. An Owner/Admin approves it under **Tickets**, **Balance returns**.

Outside production the API refuses live keys, because they move real money. Never put a secret in `.env.example`, code, an issue or a chat.

## Plans and prepaid balance

`PREPAID_BALANCE` turns starting plans and adding money `on` or `off`. Left out, it is on locally and off in production. Before turning it on in production, get professional advice on the rules for prepaid money, tax and returns. Turning it off later stops new plans and top-ups. Existing balances, plans and returns keep working.

Razorpay refunds a payment for about six months. An older part of a balance return must be sent by bank transfer, and the approval asks for its reference.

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
| "Plans are not open yet"             | `PREPAID_BALANCE` is `off`, or missing in production.                                             |
| "Ordering is not open yet"           | `PAYMENT_PROVIDER` is `none` or missing.                                                          |

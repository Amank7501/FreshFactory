# Google Login Setup

Customers can sign in with Google or an email code. The Google button stays hidden until both keys below are set, and email codes work without it. Staff never sign in with Google.

Creating the keys is free. Google sometimes renames its menus, so labels may differ slightly.

## 1. Prepare the Google project

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create a project, for example `FreshFactory`.
2. Go to **APIs & Services**, then **OAuth consent screen**. Newer versions call this **Google Auth Platform**.
3. Enter the app name and support email, and choose **External** as the audience.
4. While the app is in **Testing**, add the Google accounts you will test with under **Test users**.

Only the basic `openid`, `email` and `profile` permissions are used. No Google API needs to be enabled.

## 2. Create the keys

1. Go to **Credentials** (or **Clients**) and create an **OAuth client ID**.
2. Choose **Web application** as the type.
3. Under **Authorized redirect URIs**, add this address exactly:

   ```text
   http://localhost:5180/api/v1/auth/customer/callback/google
   ```

4. Copy the client ID and client secret. Google may show the secret only once.

## 3. Add them locally

Put both values in `apps/api/.env`:

```sh
GOOGLE_CLIENT_ID=your-client-id
GOOGLE_CLIENT_SECRET=your-client-secret
```

Stop `pnpm dev` and start it again. **Continue with Google** now appears at http://localhost:5180/login.

`.env` is ignored by Git. Never put the secret in `.env.example`, code, an issue or a chat. If it leaks, create a new secret in Google Cloud and delete the old one.

## 4. Check it

- [ ] A new Google account can sign in and is asked for a name and phone number.
- [ ] An email that already signed in with a code opens the **same** account with Google.
- [ ] Cancelling on Google's page returns to the login page with a message.
- [ ] Signing out and in again works.

## On a real server

1. Create a separate OAuth client, so local and live keys are never shared.
2. Add the live redirect address: `https://<customer-app-domain>/api/v1/auth/customer/callback/google`
3. Set `CUSTOMER_APP_URL` to that same domain with `https`, and store the keys in the server's settings.
4. Change the consent screen from **Testing** to **In production**, so everyone can sign in. Google may ask for a privacy policy link and proof that you own the domain.

## Problems

| What you see                                         | Likely cause                                                                                       |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| No Google button                                     | A key is missing, or the API was not restarted                                                     |
| The API stops and names `GOOGLE_CLIENT_SECRET`       | Only one of the two keys is set                                                                    |
| `redirect_uri_mismatch`                              | The redirect address differs from the one above, even by `http`/`https`, port or a final `/`       |
| "Access blocked"                                     | The app is in Testing and this account is not a test user                                          |
| Google works but the app says sign-in did not finish | The secret is wrong, the attempt timed out, or it was cancelled. Try again, then check the API log |

The code is in `apps/api/src/auth/customer-auth.ts`.

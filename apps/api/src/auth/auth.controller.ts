import {
  All,
  Controller,
  HttpException,
  Inject,
  NotFoundException,
  Req,
  Res,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { fromNodeHeaders } from 'better-auth/node';
import type { Request, Response } from 'express';
import { Public } from './access.js';
import { CLIENT_IP_HEADER } from './client-ip.js';
import { CUSTOMER_AUTH, customerAuthRoutes, type CustomerAuth } from './customer-auth.js';
import { STAFF_AUTH, staffAuthRoutes, type StaffAuth } from './staff-auth.js';

const messagesByCode: Record<string, string> = {
  EMAIL_NOT_SENT: 'We could not send the email. Please try again in a few minutes.',
  INVALID_OTP: 'That code is not correct.',
  OTP_EXPIRED: 'That code has expired. Ask for a new one.',
  TOO_MANY_ATTEMPTS: 'Too many wrong codes. Ask for a new one.',
  INVALID_EMAIL: 'Enter a valid email address.',
  INVALID_EMAIL_OR_PASSWORD: 'The email or password is not correct.',
  INVALID_PASSWORD: 'The password is not correct.',
  INVALID_CODE: 'That code is not correct.',
  INVALID_BACKUP_CODE: 'That backup code is not correct or was already used.',
  INVALID_TWO_FACTOR_COOKIE: 'Your sign-in timed out. Start again.',
  INVALID_TOKEN: 'This link has expired or was already used.',
  PASSWORD_TOO_SHORT: 'Use at least 12 characters.',
  ACCOUNT_TEMPORARILY_LOCKED: 'Too many wrong codes. Wait a while, then try again.',
};

@ApiExcludeController()
@Public()
@Controller('auth')
export class AuthController {
  constructor(
    @Inject(CUSTOMER_AUTH) private readonly customerAuth: CustomerAuth,
    @Inject(STAFF_AUTH) private readonly staffAuth: StaffAuth,
  ) {}

  @All('customer/*path')
  customer(@Req() request: Request, @Res() response: Response): Promise<void> {
    return forward(this.customerAuth, 'customer', customerAuthRoutes, request, response);
  }

  @All('staff/*path')
  staff(@Req() request: Request, @Res() response: Response): Promise<void> {
    return forward(this.staffAuth, 'staff', staffAuthRoutes, request, response);
  }
}

async function forward(
  auth: Pick<CustomerAuth | StaffAuth, 'handler' | 'options'>,
  area: 'customer' | 'staff',
  allowedRoutes: ReadonlySet<string>,
  request: Request,
  response: Response,
): Promise<void> {
  const path = request.path.slice(`/api/v1/auth/${area}`.length);
  if (!allowedRoutes.has(`${request.method} ${path}`)) throw new NotFoundException();

  const headers = fromNodeHeaders(request.headers);
  headers.delete('content-length');
  headers.set(CLIENT_IP_HEADER, request.ip ?? '');

  const result = await auth.handler(
    new globalThis.Request(new URL(request.originalUrl, auth.options.baseURL as string), {
      method: request.method,
      headers,
      body: request.method === 'GET' ? undefined : JSON.stringify(request.body ?? {}),
    }),
  );

  for (const cookie of result.headers.getSetCookie()) response.append('set-cookie', cookie);
  const location = result.headers.get('location');
  if (location && result.status >= 300 && result.status < 400) {
    response.redirect(result.status, location);
    return;
  }

  const body = (await result.json().catch(() => null)) as {
    code?: string;
    message?: string;
  } | null;
  if (result.ok) {
    response.status(result.status).json(pickSafe(body));
    return;
  }
  throw new HttpException(describe(result.status, body), result.status);
}

/** Drops everything else, such as the session token, which belongs only in the protected cookie. */
const responseFields = ['url', 'twoFactorRedirect', 'totpURI', 'backupCodes'];

function pickSafe(body: object | null): object {
  return Object.fromEntries(
    Object.entries(body ?? {}).filter(([key]) => responseFields.includes(key)),
  );
}

function describe(status: number, body: { code?: string; message?: string } | null): string {
  if (status === 429) return 'Too many attempts. Wait a while, then try again.';
  const known = body?.code ? messagesByCode[body.code] : undefined;
  if (known) return known;
  if (status === 403 && body?.message) return body.message;
  return 'That did not work. Please try again.';
}

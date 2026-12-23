import {
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { hasPermission, type StaffRole } from '@freshfactory/contracts';
import { fromNodeHeaders } from 'better-auth/node';
import type { Request, Response } from 'express';
import { ENV, type Env } from '../config/env.js';
import { ACCESS_KEY, type Access } from './access.js';
import { CUSTOMER_AUTH, type CustomerAuth } from './customer-auth.js';
import { STAFF_AUTH, type StaffAuth } from './staff-auth.js';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(ENV) private readonly env: Env,
    @Inject(CUSTOMER_AUTH) private readonly customerAuth: CustomerAuth,
    @Inject(STAFF_AUTH) private readonly staffAuth: StaffAuth,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const access = this.reflector.getAllAndOverride<Access | undefined>(ACCESS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!access) throw new ForbiddenException('This action is not available.');
    if (access.kind === 'public') return true;

    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const headers = fromNodeHeaders(request.headers);

    if (access.kind === 'customer') {
      this.checkOrigin(request, this.env.CUSTOMER_APP_URL);
      const { headers: responseHeaders, response: session } =
        await this.customerAuth.api.getSession({ headers, returnHeaders: true });
      if (!session) throw new UnauthorizedException('Sign in to continue.');
      // Active customers get a longer session, so the cookie must be renewed with it.
      for (const cookie of responseHeaders.getSetCookie()) {
        http.getResponse<Response>().append('set-cookie', cookie);
      }
      request.customer = { id: session.user.id };
      return true;
    }

    this.checkOrigin(request, this.env.ADMIN_APP_URL);
    const session = await this.staffAuth.api.getSession({ headers });
    if (!session?.user.active) throw new UnauthorizedException('Sign in to continue.');

    const { id, name, email, active } = session.user;
    const role = session.user.role as StaffRole;
    const twoFactorEnabled = session.user.twoFactorEnabled === true;
    if (!twoFactorEnabled && !access.allowWithoutTwoFactor) {
      throw new ForbiddenException('Set up two-step verification first.');
    }
    if (access.permission && !hasPermission(role, access.permission)) {
      throw new ForbiddenException('Your role does not allow this.');
    }
    request.staff = { id, name, email, role, active, twoFactorEnabled };
    return true;
  }

  /** Browsers send Origin with every change, so another website cannot act for a signed-in user. */
  private checkOrigin(request: Request, expected: string): void {
    if (request.method === 'GET' || request.method === 'HEAD') return;
    const { origin } = request.headers;
    if (origin && origin !== expected) throw new ForbiddenException('Request not allowed.');
  }
}

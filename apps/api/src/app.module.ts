import { Module, type DynamicModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuditController } from './audit/audit.controller.js';
import { AuditService } from './audit/audit.service.js';
import { AuthController } from './auth/auth.controller.js';
import { AuthGuard } from './auth/auth.guard.js';
import { createCustomerAuth, CUSTOMER_AUTH } from './auth/customer-auth.js';
import { createStaffAuth, STAFF_AUTH } from './auth/staff-auth.js';
import { AdminCatalogueController } from './catalogue/admin-catalogue.controller.js';
import { AdminCatalogueService } from './catalogue/admin-catalogue.service.js';
import { CatalogueController } from './catalogue/catalogue.controller.js';
import { CatalogueService } from './catalogue/catalogue.service.js';
import { Clock } from './common/clock.js';
import { ConfigController } from './config/config.controller.js';
import { ENV, type Env } from './config/env.js';
import { AddressesController } from './customers/addresses.controller.js';
import { AddressesService } from './customers/addresses.service.js';
import { CustomersService } from './customers/customers.service.js';
import { MeController } from './customers/me.controller.js';
import { PrismaService } from './database/prisma.service.js';
import { AdminDeliveryController } from './delivery/admin-delivery.controller.js';
import { AdminDeliveryService } from './delivery/admin-delivery.service.js';
import { DeliveryController } from './delivery/delivery.controller.js';
import { DeliveryService } from './delivery/delivery.service.js';
import { createSmtpSender, EMAIL_SENDER, type EmailSender } from './email/email-sender.js';
import { createLocalStorage, FILE_STORAGE } from './files/file-storage.js';
import { MediaController } from './files/media.controller.js';
import { HealthController } from './health/health.controller.js';
import { SettingsService } from './settings/settings.service.js';
import { InvitationsController } from './staff/invitations.controller.js';
import { InvitationsService } from './staff/invitations.service.js';
import { StaffController } from './staff/staff.controller.js';
import { StaffService } from './staff/staff.service.js';

@Module({})
export class AppModule {
  static register(env: Env, email: EmailSender = createSmtpSender(env)): DynamicModule {
    const authDependencies = [ENV, PrismaService, EMAIL_SENDER];
    return {
      module: AppModule,
      controllers: [
        HealthController,
        ConfigController,
        AuthController,
        MeController,
        AddressesController,
        StaffController,
        InvitationsController,
        AuditController,
        CatalogueController,
        AdminCatalogueController,
        DeliveryController,
        AdminDeliveryController,
        MediaController,
      ],
      providers: [
        { provide: ENV, useValue: env },
        { provide: EMAIL_SENDER, useValue: email },
        PrismaService,
        { provide: CUSTOMER_AUTH, useFactory: createCustomerAuth, inject: authDependencies },
        { provide: STAFF_AUTH, useFactory: createStaffAuth, inject: authDependencies },
        { provide: APP_GUARD, useClass: AuthGuard },
        AuditService,
        CustomersService,
        AddressesService,
        StaffService,
        InvitationsService,
        Clock,
        { provide: FILE_STORAGE, useValue: createLocalStorage(env.MEDIA_DIR) },
        SettingsService,
        CatalogueService,
        AdminCatalogueService,
        DeliveryService,
        AdminDeliveryService,
      ],
    };
  }
}

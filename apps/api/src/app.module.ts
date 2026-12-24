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
import { AdminBalanceController } from './balance/admin-balance.controller.js';
import { BalanceController } from './balance/balance.controller.js';
import { BalanceService } from './balance/balance.service.js';
import { CatalogueController } from './catalogue/catalogue.controller.js';
import { CatalogueService } from './catalogue/catalogue.service.js';
import { Clock } from './common/clock.js';
import { ConfigController } from './config/config.controller.js';
import { ENV, type Env } from './config/env.js';
import { AdminCustomersController } from './customers/admin-customers.controller.js';
import { AddressesController } from './customers/addresses.controller.js';
import { AddressesService } from './customers/addresses.service.js';
import { CustomersService } from './customers/customers.service.js';
import { MeController } from './customers/me.controller.js';
import { DashboardController } from './dashboard/dashboard.controller.js';
import { DashboardService } from './dashboard/dashboard.service.js';
import { PrismaService } from './database/prisma.service.js';
import { AdminDeliveryController } from './delivery/admin-delivery.controller.js';
import { AdminDeliveryService } from './delivery/admin-delivery.service.js';
import { DeliveryController } from './delivery/delivery.controller.js';
import { DeliveryService } from './delivery/delivery.service.js';
import { createSmtpSender, EMAIL_SENDER, type EmailSender } from './email/email-sender.js';
import { CollectionsController } from './farmers/collections.controller.js';
import { CollectionsService } from './farmers/collections.service.js';
import { FarmerDocumentsService } from './farmers/farmer-documents.service.js';
import { FarmersController } from './farmers/farmers.controller.js';
import { FarmersService } from './farmers/farmers.service.js';
import { SettlementsController } from './farmers/settlements.controller.js';
import { SettlementsService } from './farmers/settlements.service.js';
import { createLocalStorage, FILE_STORAGE } from './files/file-storage.js';
import { MediaController } from './files/media.controller.js';
import { HealthController } from './health/health.controller.js';
import { JobsService } from './jobs/jobs.service.js';
import { MaintenanceService } from './jobs/maintenance.service.js';
import { NotificationsController } from './notifications/notifications.controller.js';
import { NotificationsService } from './notifications/notifications.service.js';
import { AdminOrdersController } from './orders/admin-orders.controller.js';
import { AdminOrdersService } from './orders/admin-orders.service.js';
import { OrdersController } from './orders/orders.controller.js';
import { OrdersService } from './orders/orders.service.js';
import { RefundRequestsService } from './orders/refund-requests.service.js';
import { ReplacementsService } from './orders/replacements.service.js';
import { PAYMENT_GATEWAY, type PaymentGateway } from './payments/gateway.js';
import { PaymentsService } from './payments/payments.service.js';
import { createRazorpayGateway } from './payments/razorpay.js';
import { createTestGateway } from './payments/test-gateway.js';
import { WebhookController } from './payments/webhook.controller.js';
import { BatchesController } from './quality/batches.controller.js';
import { BatchesService } from './quality/batches.service.js';
import { PackLinksService } from './quality/pack-links.service.js';
import { QualitySettingsController } from './quality/quality-settings.controller.js';
import { QualitySettingsService } from './quality/quality-settings.service.js';
import { RecallsController } from './quality/recalls.controller.js';
import { RecallsService } from './quality/recalls.service.js';
import { ResultsService } from './quality/results.service.js';
import { TraceService } from './quality/trace.service.js';
import { SettingsService } from './settings/settings.service.js';
import { InvitationsController } from './staff/invitations.controller.js';
import { InvitationsService } from './staff/invitations.service.js';
import { StaffController } from './staff/staff.controller.js';
import { StaffService } from './staff/staff.service.js';
import { AdminSubscriptionsController } from './subscriptions/admin-subscriptions.controller.js';
import { PlanWorkService } from './subscriptions/plan-work.service.js';
import { MaterialsService } from './stock/materials.service.js';
import { ProductionService } from './stock/production.service.js';
import { StockController } from './stock/stock.controller.js';
import { StockService } from './stock/stock.service.js';
import { SubscriptionsController } from './subscriptions/subscriptions.controller.js';
import { SubscriptionsService } from './subscriptions/subscriptions.service.js';
import { SupplyController } from './supply/supply.controller.js';
import { SupplyService } from './supply/supply.service.js';
import { AdminTicketsController } from './support/admin-tickets.controller.js';
import { AdminTicketsService } from './support/admin-tickets.service.js';
import { TicketPhotosService } from './support/ticket-photos.service.js';
import { TicketsController } from './support/tickets.controller.js';
import { TicketsService } from './support/tickets.service.js';

function createGateway(env: Env): PaymentGateway | null {
  if (env.PAYMENT_PROVIDER === 'test') return createTestGateway();
  if (env.PAYMENT_PROVIDER === 'none') return null;
  return createRazorpayGateway(env.RAZORPAY_KEY_ID!, env.RAZORPAY_KEY_SECRET!);
}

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
        OrdersController,
        AdminOrdersController,
        AdminCustomersController,
        DashboardController,
        TicketsController,
        AdminTicketsController,
        SubscriptionsController,
        AdminSubscriptionsController,
        BalanceController,
        AdminBalanceController,
        SupplyController,
        FarmersController,
        CollectionsController,
        SettlementsController,
        QualitySettingsController,
        BatchesController,
        RecallsController,
        StockController,
        NotificationsController,
        WebhookController,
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
        { provide: PAYMENT_GATEWAY, useValue: createGateway(env) },
        JobsService,
        OrdersService,
        AdminOrdersService,
        RefundRequestsService,
        ReplacementsService,
        PaymentsService,
        DashboardService,
        TicketPhotosService,
        TicketsService,
        AdminTicketsService,
        SubscriptionsService,
        PlanWorkService,
        BalanceService,
        SupplyService,
        FarmersService,
        FarmerDocumentsService,
        CollectionsService,
        SettlementsService,
        QualitySettingsService,
        ResultsService,
        BatchesService,
        PackLinksService,
        TraceService,
        RecallsService,
        StockService,
        MaterialsService,
        ProductionService,
        NotificationsService,
        MaintenanceService,
      ],
    };
  }
}

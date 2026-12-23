import { Module, type DynamicModule } from '@nestjs/common';
import { ENV, type Env } from './config/env.js';
import { PrismaService } from './database/prisma.service.js';
import { HealthController } from './health/health.controller.js';

@Module({})
export class AppModule {
  static register(env: Env): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController],
      providers: [{ provide: ENV, useValue: env }, PrismaService],
    };
  }
}

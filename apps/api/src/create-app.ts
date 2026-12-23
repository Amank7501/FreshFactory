import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';
import { AllExceptionsFilter } from './common/all-exceptions.filter.js';
import { createLogger, createNestLogger, createRequestLogger } from './common/logging.js';
import type { Env } from './config/env.js';
import type { EmailSender } from './email/email-sender.js';

export async function createApp(env: Env, email?: EmailSender): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(env, email), {
    logger: createNestLogger(env),
    // Payment messages are signed over their exact bytes.
    rawBody: true,
  });
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY_HOPS);
  app.use(createRequestLogger(createLogger(env.LOG_LEVEL)));
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();

  if (env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder().setTitle('FreshFactory API').setVersion('1').build();
    SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, config));
  }
  return app;
}

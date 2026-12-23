import { NestFactory } from '@nestjs/core';
import { emailSchema } from '@freshfactory/contracts';
import { AppModule } from './app.module.js';
import { loadEnv } from './config/load-env.js';
import { PrismaService } from './database/prisma.service.js';
import { InvitationsService } from './staff/invitations.service.js';
import { StaffService } from './staff/staff.service.js';

// Commands for whoever runs the server, for when nobody can use the admin app.
const [command, emailArgument] = process.argv.slice(2);
const email = emailSchema.safeParse(emailArgument);
if (!email.success || !['invite-owner', 'reset-2fa'].includes(command ?? '')) {
  console.error('Usage: invite-owner <email>  or  reset-2fa <email>');
  process.exit(1);
}

const app = await NestFactory.createApplicationContext(AppModule.register(loadEnv()), {
  logger: ['error'],
});
try {
  const prisma = app.get(PrismaService);
  if (command === 'invite-owner') {
    const owners = await prisma.staff.count({ where: { role: 'OWNER_ADMIN', active: true } });
    if (owners > 0) throw new Error('An Owner/Admin exists. Invite people from the admin app.');
    const { link } = await app
      .get(InvitationsService)
      .create({ id: null }, { email: email.data, role: 'OWNER_ADMIN' });
    console.log(`Invitation emailed. Keep this link private:\n${link}`);
  } else {
    const staff = await prisma.staff.findUnique({ where: { email: email.data } });
    if (!staff) throw new Error('No staff member has this email.');
    await app
      .get(StaffService)
      .resetTwoFactor({ id: null }, staff.id, 'Reset with the server recovery command');
    console.log('Done. They will set up two-step verification at the next sign-in.');
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await app.close();
}
